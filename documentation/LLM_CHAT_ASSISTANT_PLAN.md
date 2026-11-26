# Plan: Chat/LLM Assistant for Scenario & Settings Configuration

Status: **draft / not started** — written 2026-11-19 to capture a planning discussion. No implementation exists yet.

## Use case

A chat panel where a planner describes what they want in plain language (German or
English) and the app configures itself accordingly, instead of clicking through
sidebar/map/report controls manually. The chatbot is a **configuration layer over
existing state**, not a new data source — it never invents data, it drives the same
services a user would drive by clicking.

Concrete scenarios:

1. **Exploration setup** — "Show inhabitants per district for 2024, classified into
   5 quantile classes" → selects indicator/spatial unit/date, applies classification.
2. **Reachability scenario** — "What's reachable within 15 minutes on foot from the
   main station?" → configures and runs an isochrone scenario.
3. **Report generation** — "Build a report for district X comparing population and
   green space" → drives the reporting workflow/template selection.
4. **Filtering/search** — "Only show demographic indicators" → applies a
   keyword/topic filter.
5. **Save & share** — "Save this as 'Scenario A'" / "send me a link" → persists or
   shares the resulting configuration.

## Grounding in current architecture

No chat/LLM code exists anywhere in the repo today (confirmed by a full-tree grep for
chat/llm/gpt/anthropic/openai/assistant — all hits were unrelated false positives).
But the app already has the pieces a chatbot would need to target:

- [`selection-state.service.ts`](../app/services/selection-state-service/selection-state.service.ts)
  — current indicator/spatial unit/date; highest fan-in service in the app (38 consumers).
  Plain mutable fields (not an observable state machine) plus some derived signals.
- [`map.service.ts`](../app/services/map-service/map.service.ts) — typed `MapCommand`
  bus (`changeClassifyMethod`, `changeSpatialUnit`, `addPoi/Loi/Aoi`,
  `replaceReachabilityScenario`, …). Already a clean "intent → action" API, dispatched
  by `KommonitorMapComponent` to layer-manager services.
- [`reachability-state.service.ts`](../app/services/reachability-state-service/reachability-state.service.ts)
  — **already has a scenario snapshot concept**: `getSnapshot()` / `restoreSnapshot()`
  round-tripping `{reachabilitySettings, scenarioName, indicatorStatistics,
isochrones_dissolved, isochrones_perPoint, poiDataset}`. This is the best existing
  precedent for a "named, saveable scenario" and the template to generalize.
- [`share-helper.service.ts`](../app/services/share-helper-service/share-helper.service.ts)
  — already serializes indicator/spatialUnit/hierarchy/viewport into shareable URL
  query params (`ind`, `spu`, `hierarchy`, `lat`, `lon`, `zoom`). A template for
  scenario persistence/sharing.
- [`metadata-filter.service.ts`](../app/services/metadata-filter-service/metadata-filter.service.ts)
  (indicator keyword filter) and `GlobalFilterHelperService` (app-level spatial/keyword
  filter) — filtering today is admin-config-driven (`EnvConfigService.filterConfig`),
  not a user-saveable preset.
- [`reporting.service.ts`](../app/services/reporting-service/reporting.service.ts)
  (~3400 lines) — `WorkflowState` enum + `ReportingData`/`ConfigData` bundle
  (template id, sections, section/content config booleans). Closest existing analog
  for a report "scenario", though currently build-time/static template data
  (`report-templates.data.ts`), not runtime-saveable.
- **Classification params** live in `KommonitorClassificationComponent`
  (`classifyMethod`, `numClasses`, `colorScheme`), dispatched as `MapCommand`s.
- **UI pattern to reuse**: `SidebarComponent` + `SidebarStateService`
  (`activeElement()` signal, `setActive()`/`clearActive()`) — a chat panel would plug
  in exactly like `kommonitorReachability`/`kommonitorFilter` do today, registered
  under a `sidebarChatCollapse` key per the existing `sidebar<Name>Collapse` naming
  convention (see `UserInterfaceComponent.openFilterSidebar()` etc.).
- **No client-side secret pattern exists** beyond Keycloak — every `window.__env`
  field is plain runtime JSON fetched by `StartupService`. An LLM API key must not be
  shipped this way; it needs a server-side proxy (see Architecture).

## Proposed architecture

1. **`ChatAssistantService`** (new, `app/services/chat-assistant-service/`) — owns
   conversation state, calls the LLM, and maps the LLM's structured output onto a
   **fixed set of tool calls** (never arbitrary code/state mutation):
   - `setIndicatorAndSpatialUnit`, `setClassification`, `applyFilter`,
     `setReachabilityScenario`, `configureReport`, `saveScenario`, `loadScenario`.
   - Each tool call is validated against real metadata before being applied (reuse
     `isAllowedSpatialUnitForCurrentIndicator()` etc.) — bounds hallucination risk,
     since the LLM never touches state directly.
2. **`ChatPanelComponent`** (new, under
   `app/components/ngComponents/userInterface/sidebar/kommonitorChat/`) — standalone
   component registered as a new sidebar entry, following the existing sidebar widget
   pattern. Shows a message log plus **"apply this configuration?" confirmation
   chips** before mutating app state, to avoid silent/incorrect changes.
3. **Scenario persistence** — generalize `ReachabilityStateService`'s snapshot
   pattern into a cross-cutting `ScenarioSnapshot` (selection + reachability + report
   config + map viewport). Start with localStorage; consider server-side storage
   later if user accounts become relevant.
4. **Inference backend** — this repo has no backend and no precedent for client-side
   secrets, so the LLM cannot be called directly from the browser with a plaintext
   API key. Needs a small proxy/inference service deployed alongside the other
   KomMonitor backend services (same tier as the Client Config Service), exposing an
   OpenAI-compatible chat/tool-calling API that `ChatAssistantService` talks to.

## Local LLM option (to avoid GDPR / third-party data transfer issues)

Self-hosting an open-weight model behind the same proxy service resolves the core
GDPR concern structurally: queried municipal data never leaves infrastructure the
operator already controls, so there's no third-party processor relationship to
manage. `ChatAssistantService`'s tool-call mapping logic is unaffected by this choice
— both Ollama and vLLM expose OpenAI-compatible tool-calling APIs.

Requires a GPU (~24GB VRAM class) for acceptable latency at the model sizes below.

Model candidates (researched 2026-11-19; see caveat):

- **Qwen3 family (~27–32B, Q4 quantized)** — most consistently recommended
  open-weight model specifically for tool-calling; reported to dominate the Berkeley
  Function-Calling Leaderboard (BFCL), with solid secondary German performance.
  Best tooling support today (Ollama, vLLM). Suggested default.
- **Aleph Alpha "Kolibri 1"** — German/EU-vendor model (Apache 2.0, native tool
  calling, large context), explicitly benchmarked on German-language tasks, EU
  sovereignty angle fits a German public-sector tool. Some comparisons put its
  tool-calling benchmark behind Qwen3, so needs evaluation.
- **Mistral Small** — also cited for reliable native tool use, smaller footprint;
  reasonable fallback if GPU budget is constrained.

**Caveat**: the evidence behind these model names came from SEO-style blog
aggregators with inconsistent version numbers between sources — not verified against
primary sources. Before committing, run an own eval of 2–3 candidates against the
actual tool schema above, in German, and check the BFCL leaderboard directly rather
than trusting blog rankings. The EU-vendor angle (Kolibri) is a procurement
nice-to-have, not a technical requirement — self-hosting any of these resolves the
GDPR concern.

## Key risks

- **Data privacy**: resolved by the local-LLM option above; if an external provider
  is used instead, GDPR/data-processing-agreement review is required before
  production rollout.
- **Hallucination**: mitigated by tool-calling-only output, a confirmation step
  before applying changes, and grounding the LLM with the real indicator/spatial-unit
  /topic catalog rather than letting it free-text state mutations.
- **Cost/latency**: per-message LLM calls have a cost (external API) or GPU hosting
  cost (local); consider debouncing/rate limiting either way.

## Suggested phasing

1. Read-only Q&A about indicators/data (no state writes) — lowest risk, validates UX.
2. Single-intent writes: indicator/spatial-unit/date + classification, with
   confirm-before-apply.
3. Reachability scenario setup via chat.
4. Report configuration via chat.
5. Scenario save/load/share, built on the generalized snapshot +
   `ShareHelperService`-style persistence.

## Open questions for next session

- External LLM API vs. local model — decided provider/model?
- Where does the inference/proxy service live operationally (own docker-compose
  service? shared infra with Client Config Service)?
- Does `ScenarioSnapshot` need server-side storage (multi-device, sharing between
  users) or is localStorage sufficient for v1?
- Should Phase 1 (read-only Q&A) ship before any write-capable tool calls are built?
