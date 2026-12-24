---
name: filet-crochet-angular
description: How the Filet Crochet Grid Angular 22 app is built and the conventions every change must follow. Use whenever writing, changing, reviewing or testing code in this repo — patterns, the grid editor/canvas, progress tracking, row counters, API services, guards, routes or specs — or when a change might belong in the Spring Boot API instead.
---

# Filet Crochet Grid — Angular 22 working guide

Read this before touching code here. CLAUDE.md (and the README and `.github/copilot-instructions.md`
it imports) covers deploy, commits and the general Angular rules; this skill covers **how this app
is actually built** and how to extend it without breaking its invariants.

## 1. What the app is

Users design **filet crochet patterns**: a `rows × cols` grid where each square is filled (solid
block) or open (mesh). They then **track progress** stitch by stitch by outlining squares they've
worked, without changing the pattern. A small **row counter** feature counts rows for any project.
Everything belongs to a **household** and syncs live across the household's devices.

| Route | Component | Notes |
|---|---|---|
| `/patterns` | `features/patterns/pattern-list` | cards with Edit / View / Progress |
| `/patterns/new` | `features/patterns/pattern-create` | reactive form, then opens editor |
| `/patterns/:id?mode=edit\|view\|progress` | `features/editor/grid-editor` | `canDeactivate: unsavedChangesGuard`, `shellLayout: 'fill'` |
| `/counters` | `features/counters/counter-list` | create inline, max per household (409) |
| `/counters/:id` | `features/counters/counter` | +1 / −1, keeps screen awake |
| `/settings`, `/help` | from `@home/ui` | help text in `src/app/help.ts` |

Every feature route is lazy (`loadComponent`) and guarded by `authGuard` (a no-op while
`environment.enableLogIn` is false; real auth is Cloudflare Access in front of the server).
Route params and query params arrive as signal inputs via `withComponentInputBinding()`
(`id = input.required<string>()`, `mode = input('edit')`).

## 2. Layout

```
src/app/
  app.config.ts        providers: router, HttpClient(withFetch + interceptors), household, realtime, icons, home theme
  app.routes.ts
  app.ts / app.html    <app-household-gate><ng-template><app-shell/></ng-template></app-household-gate>
  help.ts              Help page content — update it when user-visible behaviour changes
  core/
    models/            pattern.model.ts (Pattern, Progress, DTOs, Set<->wire helpers), counter.model.ts
    services/          pattern-api, counter-api, auth  (thin HttpClient wrappers, providedIn root)
    guards/ interceptors/
  features/
    editor/            grid-editor, components/{grid-canvas,grid-row-headers,grid-col-headers},
                       services/{create-save-pipeline, pattern-save, progress-save}, utils/grid.utils, models/
    patterns/          pattern-list, pattern-card, pattern-create
    counters/          counter-list, counter
src/environments/      apiBaseUrl '/filet-crochet-api', sectionGrid defaults, enableLogIn
```

New code goes in the same shape: API calls in `core/services`, wire types in `core/models`,
feature-only state/utils under the feature folder.

## 3. Backend contract (Spring Boot, `~/IdeaProjects/filet-crochet`)

Base: `environment.apiBaseUrl` = `/filet-crochet-api` (nginx in prod, `proxy.conf.json` → `localhost:9010`
in dev; the prefix is stripped, so the controller paths start at `/api/...`). MongoDB behind it.
Full endpoint/DTO table: **[references/api-contract.md](references/api-contract.md)** — read it before
adding or changing an API call.

Rules that bite:
- **Every request needs `X-Household-Id`.** `householdInterceptor` from `@home/ui/household` adds it;
  never build requests outside `HttpClient`, and never add the header by hand.
- `clientIdInterceptor` tags requests so this device ignores its own realtime echoes. Keep the
  interceptor order in `app.config.ts`.
- IDs are Mongo ObjectId hex strings in `_id`. Invalid id → 400, other household's id → 404.
- Cells on the wire are `[row, col]` pairs (`FilledCell[]`); in memory they are a `Set<string>`
  of `"r,c"` keys. Convert only with `filledSetToArray` / `arrayToFilledSet`.
- Progress is a satellite doc whose `_id` equals the pattern's; `GET` may 404 (no progress yet — treat as empty).
- Counter `step` takes `delta: 1 | -1` only; server clamps at 0. Titles 1–80 chars, trimmed.
- Dates come back as ISO `LocalDateTime` strings without zone; compare as strings/Date only for ordering.
- An API change (new field, validation, endpoint) belongs in the Spring repo first; then mirror the
  DTO in `core/models`. Don't invent fields the API doesn't return.

## 4. App-specific patterns to reuse (don't reinvent)

**Realtime refetch.** Inject `HouseholdEvents` from `@home/ui/realtime`. Lists merge an initial
load with `events.on('<resource>')` + `events.resync`, `debounceTime(250)`, `switchMap` to the API,
and `toSignal` — the first failure yields `[]`, later failures keep what's shown (see
`pattern-list` / `counter-list`). Detail views filter by `change.id === this.id()`, navigate away on
`deleted`, and **skip the reload while local edits are dirty, saving, or taps are pending**.
Resources the API publishes: `patterns`, `progress`, `counters`.

**Autosave.** `createSavePipeline(persist, destroyRef, debounceMs = 2000)` gives `isDirty`,
`saveStatus` (`idle|saving|saved|error`), `scheduleAutoSave`, `saveNow`. `PatternSaveService` and
`ProgressSaveService` wrap it; the editor resets both in `ngOnInit` and `unsavedChangesGuard` reads
`isDirty`. New autosaved state should get its own wrapper service around this factory.

**Immutable grid updates.** `grid.utils` (`toggleCell`, `fillRow`, `fillCol`) return a **new Set**;
always `signal.set({...state, filledCells: newSet})`. Mutating a Set in place won't re-trigger the
canvas `effect`. Pure logic goes in `grid.utils.ts` with a spec beside it.

**Canvas rendering.** `grid-canvas` draws with Canvas 2D inside an `effect` that reads every input
it depends on; touch/pinch listeners are attached in `afterNextRender`. Rendering a large grid is
the hot path: don't move cells into the DOM, don't allocate per frame (reuse `emptySet`), and keep
row/col headers as separate components that stay sticky.

**Optimistic counters.** `CounterComponent` updates the shown count at once, sends taps through a
`Subject` + `concatMap` (ordered, none lost), tracks `pending`, and reloads from the server after a
failure. Copy this for any rapid-fire mutation.

**UI kit.** Use `@home/ui` for shell, `ToastService` (`success`/`error`) for feedback,
`keepScreenAwake()`, and its theme classes/CSS variables (`--theme-accent`) with Tailwind 4.
Icons: `@ng-icons` — register new ones in `provideIcons` in `app.config.ts`. Focus styles: the
`focus-ring` / `focus-ring-inset` classes in `styles.css`. Shared-component fixes go to
`~/WebstormProjects/home-ui-theme`, not here.

**Forms.** Reactive forms with `nonNullable` controls, wrapped in `[formGroup]` so submit doesn't
reload the page; show errors when `invalid && (dirty || touched || submitted)`; trim before sending;
mirror server limits (`COUNTER_TITLE_MAX`).

**Page titles.** Set with `Title` on load: `"<name> — Filet Crochet Grid"` style.

## 5. Angular 22 rules (as applied here)

The app is on Angular 22.3, **zoneless** (no zone.js, no `provideZoneChangeDetection`), strict TS
and `strictTemplates`. If the Angular CLI MCP server (`.ai/mcp/mcp.json`) is connected, call its
`get_best_practices` / docs search tools for version-specific detail instead of relying on memory.
Don't use an API unless it exists in the installed version (`node_modules/@angular/core/package.json`).

Components
- Standalone by default — never write `standalone: true`. `ChangeDetectionStrategy.OnPush` always.
- `input()`, `input.required()`, `output()`, `model()`; `viewChild()` / `viewChild.required()`.
  No `@Input`/`@Output`/`@ViewChild` decorators.
- Host listeners/bindings go in the `host: {}` metadata (`'(document:keydown.escape)': 'close()'`),
  **never** `@HostListener` / `@HostBinding`.
- `inject()` only, no constructor injection. Mark template-only members `protected`.
- Templates: `@if` / `@for (…; track item._id)` / `@switch` / `@let`; `[class.x]` and `[style.x]`
  bindings, no `ngClass`/`ngStyle`; no function calls with heavy work in templates — use `computed()`.
- `@defer` for heavy, below-the-fold or rarely opened UI.

State and reactivity (zoneless means only signals, `async` pipe, events and `markForCheck` refresh the view)
- Local state in `signal()`, derived state in `computed()`, `update`/`set` only — never mutate the value.
- `linkedSignal()` for state that resets when an input changes (e.g. per-pattern UI state keyed by `id()`).
- `effect()` only for side effects that leave Angular (canvas drawing, `localStorage`, focus); wrap
  non-dependency reads in `untracked()`. Never use an effect to copy one signal into another.
- RxJS stays where it earns its place (debounced saves, ordered taps, realtime merges): end every
  subscription with `takeUntilDestroyed()` (or `takeUntilDestroyed(destroyRef)` outside an
  injection context), bridge to the view with `toSignal`.
- Don't set state in `setTimeout` expecting a render unless it's a signal (zoneless).

Services, routing, HTTP
- `@Injectable({ providedIn: 'root' })`, single responsibility, return typed `Observable`s from
  `HttpClient` — components own subscriptions. Functional guards/interceptors (`CanActivateFn`,
  `HttpInterceptorFn`). Lazy `loadComponent` for every new route; `satisfies ShellRouteData` for
  shell route data.
- Wrap `localStorage` in try/catch (it can throw); see `readToken()` / `readToolbarCollapsed()`.

Accessibility (must pass axe; `axe-init.ts` runs it in dev — check the console)
- WCAG AA contrast, visible focus, real `<button>`/`<a>`, labels for every input, `aria-live` for
  save status, `aria-pressed` for toggles, return focus when closing popovers/dialogs (see
  `closeSectionPopover`), `cdkTrapFocus` (CDK `A11yModule`) in modal UI. Canvas content needs a text
  alternative or keyboard path.

## 6. Tests

Vitest via `@angular/build:unit-test` (`pnpm test`), jsdom. Specs sit next to the code.
- `TestBed.configureTestingModule({ imports: [TheComponent], providers: [provideHttpClient(),
  provideHttpClientTesting(), provideRouter([]), …] })`; drive HTTP with `HttpTestingController`
  against `'/filet-crochet-api/api/...'` URLs; `httpTesting.verify()` in `afterEach`.
- Stub `HouseholdEvents` with `{ changes: EMPTY, resync: EMPTY, on: () => EMPTY }`, or Subjects when
  testing realtime behaviour; stub `ToastService` with `vi.fn()`s.
- Set route inputs with `fixture.componentRef.setInput('id', …)`; use `vi.useFakeTimers` for
  debounce/autosave, then `await fixture.whenStable()`.
- Put pure logic in `grid.utils.ts` style functions and test those directly.

## 7. Before you call it done

1. `pnpm run build` passes (budgets: 500 kB warn initial, 4 kB per component style).
2. `pnpm test` passes; new logic has a spec.
3. No axe violations on the touched screens (`pnpm start`, check console).
   For a change that crosses the API, test it end to end with `scripts/e2e-local.sh up` (real
   APIs in their `local` profile, throwaway MongoDB on localhost; `down` when done) and check the
   data with `docker exec e2e-filet-crochet-mongo mongosh CROCHET`. Never point tests at Atlas.
4. `help.ts` updated if user-facing behaviour changed.
5. If the API changed, the Spring repo change exists and `core/models` matches its DTOs.
6. Don't run the `docker:*` scripts; deploy is from `~/WebstormProjects/home-server`.

## Known deviations (fix when you're in that file, not as drive-by churn)

- `grid-canvas` removes touch listeners in `ngOnDestroy`; `DestroyRef.onDestroy` is preferred.
- `pattern-api.service.ts` uses `{inject}`-style imports without spaces; follow Prettier
  (`printWidth 100`, single quotes) on new code.
