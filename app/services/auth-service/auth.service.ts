import { Injectable, inject } from '@angular/core';
import Keycloak, { KeycloakConfig, KeycloakLoginOptions, KeycloakTokenParsed } from 'keycloak-js';
import { BehaviorSubject, Observable } from 'rxjs';
import { NotificationService } from '../../components/ngComponents/common/notification/notification.service';
import { EnvConfigService } from 'services/env-config-service/env-config.service';

const ADMIN_ROLE_SUFFIXES = ['-creator', '-publisher', '-editor'] as const;
@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private notificationSrvc = inject(NotificationService);
  private envConfigService = inject(EnvConfigService);

  private auth: Keycloak | undefined;
  private contextBlocked = false;
  private contextFingerprint: string | undefined;
  private readonly contextSubject = new BehaviorSubject<number>(0);
  readonly authorizationContext$ = this.contextSubject.asObservable();

  /** In-memory generation only. Neither tokens nor personal cache keys are persisted. */
  getAuthorizationContext(): number {
    const parsed = this.isAuthenticated() ? this.getTokenParsed() : undefined;
    const fingerprint = JSON.stringify(
      parsed
        ? {
            issuer: parsed.iss,
            subject: parsed.sub,
            client: parsed.azp,
            audience: parsed.aud,
            roles: [...(parsed.realm_access?.roles ?? [])].sort(),
            resources: parsed.resource_access,
            groups: parsed['groups'],
          }
        : null
    );
    if (fingerprint !== this.contextFingerprint) {
      this.contextFingerprint = fingerprint;
      this.contextSubject.next(this.contextSubject.value + 1);
    }
    return this.contextSubject.value;
  }

  private discardAuthorizationContext(): void {
    this.contextBlocked = true;
    this.getAuthorizationContext();
  }

  private readonly _tokenExpirationMs$ = new BehaviorSubject<number>(30 * 60 * 1000);
  readonly tokenExpirationMs$: Observable<number> = this._tokenExpirationMs$.asObservable();

  async initKeycloak(): Promise<void> {
    if (this.envConfigService.enableKeycloakSecurity) {
      const keycloakAdapter = this.createKeycloakAdapter();
      const synchronize = () => {
        this.auth = keycloakAdapter;
        this.contextBlocked = false;
        this.getAuthorizationContext();
      };
      keycloakAdapter.onAuthSuccess = synchronize;
      keycloakAdapter.onAuthRefreshSuccess = () => {
        if (!this.contextBlocked) this.getAuthorizationContext();
      };
      keycloakAdapter.onAuthLogout = () => this.discardAuthorizationContext();
      keycloakAdapter.onAuthRefreshError = () => this.discardAuthorizationContext();

      // https://www.keycloak.org/docs/latest/securing_apps/#session-status-iframe
      // https://www.keycloak.org/docs/latest/securing_apps/#_modern_browsers
      return await keycloakAdapter
        .init({
          onLoad: 'check-sso',
          checkLoginIframe: false,
          silentCheckSsoFallback: false,
        })
        .then((authenticated) => {
          console.log(authenticated ? 'User is authenticated!' : 'User is not authenticated!');
          this.auth = keycloakAdapter;
          this.getAuthorizationContext();
          // an anonymous visitor has no refresh token, so the interval would
          // immediately read an expired session and show a bogus "please log
          // in again" warning
          if (authenticated) {
            this.startCheckSessionExpiration();
          }
        })
        .catch(() => {
          this.auth = undefined;
          this.discardAuthorizationContext();
          console.log(
            'Failed to initialize authentication adapter. Will try to bootstrap application without keycloak security'
          );
          this.notificationSrvc.showError(
            'Die Keycloak-Authentifizierung konnte nicht initialisiert werden. Die Anwendung wird ohne Keycloak-Sicherheit gestartet.',
            { autohide: false }
          );
        });
    }
  }

  /**
   * Builds the Keycloak adapter. StartupService has usually already fetched the
   * keycloak.json into window.__env.keycloakConfig, so reuse it (mapping the
   * installation-format keys to a KeycloakConfig) instead of letting keycloak-js
   * re-fetch the same URL. Falls back to the URL form when it was not loaded.
   */
  private createKeycloakAdapter(): Keycloak {
    const keycloakConfig = this.envConfigService.keycloakConfig;
    if (keycloakConfig?.['auth-server-url']) {
      const config: KeycloakConfig = {
        url: keycloakConfig['auth-server-url'],
        realm: keycloakConfig['realm'],
        clientId: keycloakConfig['resource'],
      };
      return new Keycloak(config);
    }

    return new Keycloak(
      this.envConfigService.configStorageServerConfig.targetUrlToConfigStorageServer_keycloakConfig
    );
  }

  hasAdminRights(): boolean {
    if (!this.isAuthenticated()) {
      return false;
    }
    const tokenParsed = this.getTokenParsed();
    return !!(
      tokenParsed &&
      tokenParsed.realm_access &&
      tokenParsed.realm_access.roles &&
      tokenParsed.realm_access.roles.some((role) =>
        ADMIN_ROLE_SUFFIXES.some((suffix) => role.endsWith(suffix))
      )
    );
  }

  public isAuthenticated(): boolean {
    return !this.contextBlocked && (this.auth?.authenticated ?? false);
  }

  public getToken(): string | undefined {
    return this.contextBlocked ? undefined : this.auth?.token;
  }

  /**
   * Refreshes the access token if it is expired or about to expire within
   * minValidity seconds, then returns the (possibly refreshed) token.
   * updateToken() is a no-op network-wise if the current token is still
   * valid long enough, so this is safe to call before every request.
   */
  public async ensureValidToken(minValidity = 30): Promise<string | undefined> {
    // No token means there is no session to refresh. KomMonitor runs anonymously
    // until someone logs in, and `check-sso` leaves the adapter in place but
    // unauthenticated, so `this.auth` alone is not enough of a check: calling
    // updateToken() without a refresh token rejects and would bounce an
    // anonymous visitor to the login screen on the very first request.
    if (this.contextBlocked || !this.auth?.token) {
      return undefined;
    }
    try {
      await this.auth.updateToken(minValidity);
    } catch {
      this.discardAuthorizationContext();
      console.error('Failed to refresh Keycloak token. Redirecting to login.');
      this.auth.login();
      return undefined;
    }
    this.getAuthorizationContext();
    return this.contextBlocked ? undefined : this.auth.token;
  }

  public getTokenParsed(): KeycloakTokenParsed | undefined {
    return this.contextBlocked ? undefined : this.auth?.tokenParsed;
  }

  public login(options?: KeycloakLoginOptions) {
    this.auth?.login(options);
  }

  public logout() {
    this.discardAuthorizationContext();
    this.auth?.logout();
  }

  public loadUserProfile() {
    return this.auth?.loadUserProfile();
  }

  private startCheckSessionExpiration() {
    const intervalId = setInterval(() => {
      if (!this.auth) {
        return;
      }
      // milliseconds until current browser session invalidates
      // use refresh token as this is used when calling "updateToken" keycloak method. Only if that is invalid the whole session is invalid
      const expSeconds =
        (this.auth.refreshTokenParsed?.exp ?? 0) +
        (this.auth.timeSkew ?? 0) -
        new Date().getTime() / 1000;
      let ms = Math.round(expSeconds * 1000);
      if (!ms) {
        ms = 30 * 60 * 1000;
      }

      // if session is expired then show warning to User!
      if (ms < 0) {
        this.discardAuthorizationContext();
        ms = 0;
        clearInterval(intervalId);
        this.notificationSrvc.showError(
          'Ihre aktuelle Login-Session ist abgelaufen. Sie müssen sich neu einloggen. Nutzen Sie dazu das User-Menü oben rechts.',
          {
            autohide: false,
          }
        );
      }
      this._tokenExpirationMs$.next(ms);
    }, 1000 * 60);
  }
}
