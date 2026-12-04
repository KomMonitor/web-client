import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import * as L from 'leaflet';
import { SpatialAccessGrantMapArea } from 'services/spatial-access-grant-service/spatial-access-grant-api.service';
import { useGrantMapText } from './grant-map-labels';

@Component({
  selector: 'app-spatial-access-grant-map',
  standalone: true,
  templateUrl: './spatial-access-grant-map.component.html',
  styleUrl: './spatial-access-grant-map.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SpatialAccessGrantMapComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() areas: readonly SpatialAccessGrantMapArea[] = [];
  @Input() selection: readonly string[] = [];
  @Input() highlight: readonly string[] = [];
  @Input() reference: SpatialAccessGrantMapArea | null = null;
  @Input() readonly = false;
  @Input() readonlyHint?: string;
  @Output() areaClick = new EventEmitter<string>();
  @ViewChild('canvas', { static: true }) canvas!: ElementRef<HTMLDivElement>;
  readonly text = useGrantMapText();
  private map?: L.Map;
  private layer?: L.GeoJSON;
  private referenceLayer?: L.GeoJSON;
  private resize?: ResizeObserver;
  private selected = new Set<string>();

  ngAfterViewInit(): void {
    this.map = L.map(this.canvas.nativeElement, { attributionControl: false, preferCanvas: true });
    if (typeof ResizeObserver !== 'undefined') {
      this.resize = new ResizeObserver(() => this.map?.invalidateSize());
      this.resize.observe(this.canvas.nativeElement);
    }
    this.draw();
  }

  ngOnChanges(changes: SimpleChanges): void {
    this.selected = new Set([...this.selection, ...this.highlight]);
    if (changes['areas'] || changes['reference']) this.draw();
    else this.layer?.setStyle((feature) => this.style(String(feature?.id)));
  }

  private style(id: string): L.PathOptions {
    const selected = this.selected.has(id);
    return {
      color: selected ? '#005a9c' : '#59636e',
      weight: selected ? 3 : 1,
      fillColor: selected ? '#0072b2' : '#b5bdc5',
      fillOpacity: selected ? 0.6 : 0.2,
    };
  }

  private draw(): void {
    if (!this.map) return;
    this.layer?.remove();
    this.referenceLayer?.remove();
    this.referenceLayer = undefined;
    const names = new Map(this.areas.map((area) => [area.id, area.name]));
    this.layer = L.geoJSON(
      this.areas.map((area) => area.feature),
      {
        style: (feature) => this.style(String(feature?.id)),
        onEachFeature: (feature, layer) => {
          // Text nodes keep names safe even if a feature label contains markup.
          const label = document.createElement('span');
          label.textContent = names.get(String(feature.id)) ?? String(feature.id);
          layer.bindTooltip(label);
          layer.on('click', () => {
            if (!this.readonly) this.areaClick.emit(String(feature.id));
          });
        },
      }
    ).addTo(this.map);
    if (this.reference) {
      this.referenceLayer = L.geoJSON(this.reference.feature, {
        interactive: false,
        style: { color: '#a45100', weight: 4, dashArray: '8 5', fillOpacity: 0 },
      }).addTo(this.map);
    }
    const bounds = this.layer.getBounds();
    if (this.referenceLayer) bounds.extend(this.referenceLayer.getBounds());
    if (bounds.isValid()) this.map.fitBounds(bounds, { padding: [12, 12], maxZoom: 14 });
    this.map.invalidateSize();
  }

  ngOnDestroy(): void {
    this.resize?.disconnect();
    this.map?.remove();
    this.map = undefined;
  }
}
