---
name: angular-best-practices
description: Angular 22.3 best practices as this repo applies them (zoneless, standalone, signals, @Service, Signal Forms, Tailwind 4 + @home/ui theme, Vitest, Spring Boot API). Use whenever you write, change, review or test an Angular component, service, guard, interceptor, route, template, form, style or spec in filet-crochet-grid, and when deciding whether a change belongs in the API repo instead.
---

# Angular best practices: filet-crochet-grid

Installed: Angular 22.3.2 (core, forms, router, CDK), TypeScript 6.0, RxJS 7.8, Vitest 5.1 + jsdom,
Tailwind 4.3, `@home/ui` 3.8.0, `@ng-icons`. No NgRx or other state library; state is signals and
a little RxJS.

This skill is the Angular rulebook. The app's own patterns (realtime refetch, autosave pipeline,
canvas rendering, optimistic counters) are in the **`filet-crochet-angular`** skill, and the
endpoint table is in `.claude/skills/filet-crochet-angular/references/api-contract.md`. Deploy,
commit and package rules are in `CLAUDE.md`, not repeated here.

**After an Angular upgrade**, re-read Angular's guidance (`get_best_practices` from the
`angular-cli` MCP server in `.mcp.json`, or `node_modules/@angular/core/resources/best-practices.md`)
and update this file. When that MCP is connected, check any API you haven't used here before with
`search_documentation` (version 22). Never use an API the installed packages don't export.

## 1. Before writing code, copy these files

| Work | Start from |
|---|---|
| Routed page that loads data and refetches | `src/app/features/patterns/pattern-list/pattern-list.component.ts` |
| Detail page with a route `id` input, realtime and optimistic writes | `src/app/features/counters/counter/counter.component.ts` |
| Small presentational component with input/output and a confirm dialog | `src/app/features/patterns/pattern-card/pattern-card.component.ts` (+ `.html`) |
| Form | `src/app/features/counters/counter-list/counter-list.component.ts` (+ `.html`); number fields and a custom validator in `src/app/features/patterns/pattern-create/pattern-create.component.ts` |
| HTTP service | `src/app/core/services/counter-api.service.ts` |
| Debounced state saved to the API | `src/app/features/editor/services/create-save-pipeline.ts` + `pattern-save.service.ts` |
| Functional guard / interceptor | `src/app/core/guards/auth.guard.ts`, `src/app/features/editor/guards/unsaved-changes.guard.ts`, `src/app/core/interceptors/auth.interceptor.ts` |
| Route | `src/app/app.routes.ts` |
| Component spec | `src/app/features/counters/counter/counter.component.spec.ts` |
| Pure-function spec | `src/app/features/editor/utils/grid.utils.spec.ts` |

## 2. Components

- Standalone only (no NgModules exist). Never write `standalone: true`.
- `changeDetection: ChangeDetectionStrategy.OnPush` on every component: all 11 have it and
  `.github/copilot-instructions.md` requires it. (Angular 22 makes OnPush the default and its own
  guide says to leave it out; this repo keeps it explicit. Same behaviour either way.)
- Signal APIs only: `input()`, `input.required()`, `output()`, `model()` for two-way,
  `viewChild()` / `viewChild.required()`. No `@Input`/`@Output`/`@ViewChild` (none in the code).
- Route params and query params bind to inputs (`withComponentInputBinding()` in
  `src/app/app.config.ts`): `id = input.required<string>()`.
- Host listeners and bindings go in `host: {}` (`counter.component.ts` uses
  `'(document:keydown.escape)': 'closeMenu()'`). Never `@HostListener` / `@HostBinding`.
- `inject()` for every dependency; `constructor()` only to set up effects, subscriptions and
  `afterNextRender`, as in `counter.component.ts` and `grid-canvas.component.ts`.
- Templates: every existing component uses `templateUrl` with a sibling `.html`. A new small
  component may use an inline `template` (the copilot instructions prefer it); otherwise follow
  the folder's neighbours. Don't move existing templates.
- Import only what the template uses (`FormRoot`, `FormField`, `RouterLink`, `NgIcon`, `A11yModule`);
  never `CommonModule`.
- Named class exports (`export class XComponent`), selector prefix `app-`, file names
  `kebab-case.component.ts`. Routes import them with `.then((m) => m.XComponent)`.
- Prefer `protected` for members only the template uses. Most existing members are `readonly`
  public; don't churn them.

## 3. State

- `signal()` for local state, `computed()` for anything derived, `set`/`update` only. Never mutate
  a value in place: `grid.utils.ts` returns a new `Set`, and an in-place change won't redraw.
- Observables become signals with `toSignal` (`pattern-list.component.ts`). Start with `null` for
  "loading" and derive `loading = computed(() => result() === null)`.
- `effect()` is for side effects that leave Angular: drawing the canvas, loading when the route
  `id` changes (`counter.component.ts`, with the call in `untracked`). Never copy one signal into
  another with an effect; use `computed()` or `linkedSignal()` (available in 22, not used yet).
- `resource()` / `httpResource()` exist in 22 but the app loads with `HttpClient` + RxJS. Keep new
  code consistent unless a whole feature is being written fresh; ask first.
- Every `subscribe` ends in `takeUntilDestroyed()` (in an injection context) or
  `takeUntilDestroyed(destroyRef)`, or is a one-shot HTTP call (`first()` / completes itself).
- Cleanup goes in `inject(DestroyRef).onDestroy(...)`. `grid-canvas` still uses `ngOnDestroy`;
  change it only when you're working in that file.
- Zoneless (no zone.js, no `provideZoneChangeDetection`): only signals, the `async` pipe, template
  events and `markForCheck` refresh the view. A plain field set in `setTimeout` will not render.

## 4. Services and DI

- Singleton services use `@Service()` from `@angular/core` (Angular 22; auto-provided in root,
  `TestBed.inject` and `{ provide: X, useValue }` fakes work as before). One job per service: `core/services/*-api.service.ts` wrap
  `HttpClient` and return typed `Observable`s; components subscribe.
- Use `@Injectable` only for something that must not be auto-provided at root (a component-level
  provider); `@Service({ autoProvided: false })` is the alternative.
- A reusable piece of stateful logic that isn't a service is a plain factory taking a
  `DestroyRef`, like `createSavePipeline`; it must not call `inject()` itself.
- Guards and interceptors are functions (`CanActivateFn`, `CanDeactivateFn`, `HttpInterceptorFn`).
  Interceptor order in `app.config.ts` matters: `sessionInterceptor, householdInterceptor,
  authInterceptor, clientIdInterceptor`.
- Every new route is lazy (`loadComponent`) with `canActivate: [authGuard]`; shell options go in
  `data: { ... } satisfies ShellRouteData` (`app.routes.ts`).
- No custom `InjectionToken`s yet; configuration comes from `src/environments/environment.ts`
  (swapped for `environment.prod.ts` in production builds). Add a key to both files.
- `localStorage` can throw: wrap reads and writes in try/catch (`auth.service.ts`).

## 5. Data and the API

- API: `~/IdeaProjects/filet-crochet`, Spring Boot 4.1 / Java 25 / MongoDB, port **9010**
  locally. `ng serve` proxies `/filet-crochet-api` → `localhost:9010` and `/household-api` →
  `localhost:9020`, stripping the prefix (`proxy.conf.json`). Controllers live in
  `src/main/java/com/filet_crochet/filet_crochet/api/`, DTOs in `.../dto/`.
- Build URLs as `` `${environment.apiBaseUrl}/api/...` ``. Only through `HttpClient`, so the
  interceptors add `X-Household-Id` (missing → 428, wrong household → 403, other household's id → 404).
- Frontend types mirror the Java records by hand in `src/app/core/models/` (`pattern.model.ts`,
  `counter.model.ts`); there is no generated client. IDs are ObjectId hex strings in `_id`; dates
  are zone-less ISO `LocalDateTime` strings. Mirror server limits as constants (`COUNTER_TITLE_MAX`).
- Errors: show `err.error?.message` when it's a string, else a "Couldn't … Try again." message,
  inline (`role="alert"`) or with `ToastService` from `@home/ui`. 404 on progress means "none yet".
- Changing the contract: the Spring repo first (DTO, controller, its tests), then
  `core/models`, the service, and `references/api-contract.md`. Don't add fields the API doesn't send.
- No caching, offline or retry layer: data is refetched on realtime events (see
  `filet-crochet-angular`).

## 6. Templates

- `@if` / `@for` / `@switch` (no `*ngIf` etc. in the code). `@for` always has `track`, on `_id` for
  API items. `@let` and `@defer` are available; use `@defer` for heavy UI shown on demand.
- `[class.x]` and `[style.x]` bindings, never `ngClass`/`ngStyle`. `[attr.aria-*]` for ARIA.
- No logic beyond a ternary or a signal read in templates; put it in `computed()`. Existing small
  method calls (`lastEdited()`, `fieldInvalid()`) are fine; don't add expensive ones.
- Forms are Signal Forms (`@angular/forms/signals`, stable in 22); no Reactive or template-driven
  forms are left. A private `signal()` model, then `form(model, schema, { submission: { action } })`
  with validators (`required`, `maxLength`, `pattern`, `min`, `email`, or `validate` returning
  `{ kind: '…' }`). Bind `<form [formRoot]="form">` (prevents the page reload, sets `novalidate`)
  and `<input [formField]="form.title">`, which also sets `required`/`maxlength`/`min` on the
  input; don't add them by hand.
- `action` is an `async` method that `await`s `firstValueFrom(api…)`, so `form().submitting()`
  disables the submit button until it finishes and `submit()` refuses a second press. Catch
  errors inside it and show them.
- Show a field's error when `invalid() && (dirty() || touched())`; submitting marks every field
  touched. Number inputs use a `number | null` model (empty is `null`). Reset with
  `form().reset(value)`. Trim strings before sending and mirror server limits.

## 7. Styling

- Tailwind 4 utilities for layout and spacing, plus `@home/ui`'s theme classes for colour:
  `app-text`, `app-text-muted`, `app-text-danger`, `app-card`, `app-surface`, `app-input`,
  `app-input-invalid`, `app-button-primary` / `-secondary` / `-accent-soft` / `-danger` /
  `-danger-soft`, `app-icon-button`, `app-link`, `app-spinner`. The full list is in
  `node_modules/@home/ui/theme.css`.
- Raw colours only via theme variables: `bg-[var(--theme-overlay)]`, `var(--theme-accent)`.
  No Tailwind palette colours (`bg-blue-500`) and no hex in templates or CSS; they break dark mode.
  The canvas in `grid-canvas.component.ts` draws with fixed hex colours (Canvas 2D can't read
  CSS classes); keep that confined to the canvas.
- Focus: add `focus-ring` (or `focus-ring-inset`) from `src/styles.css` to every interactive element.
- Touch targets `min-h-[44px]` for primary actions (`counter-list.component.html`).
- Component styles are rare (budget 4 kB warn / 8 kB error each); prefer classes.
- A shared-component or theme fix goes to `~/WebstormProjects/home-ui-theme`, not here.

## 8. Accessibility

- WCAG AA and zero axe violations: `src/axe-init.ts` runs axe in dev builds; check the browser
  console on every screen you touch.
- Real `<button type="button">` / `<a>`; every input has a `<label for>`; errors use
  `role="alert"` and `aria-describedby`; save status uses `aria-live`; toggles use `aria-pressed`.
- Dialogs: `role="dialog"`, `aria-modal`, `aria-labelledby`, `cdkTrapFocus cdkTrapFocusAutoCapture`
  (CDK `A11yModule`), `cdkFocusInitial` on the safe button, and focus returned to the opener on
  close (`pattern-card.component.ts` `cancelDelete`).
- Users count rows with the phone beside their work: give button labels their action
  (`aria-label` includes "+1"/"−1" for voice control), keep destructive actions away from
  frequent ones and confirm them, and give the canvas a keyboard or text path.
- Icons from `@ng-icons` are `aria-hidden="true"` next to visible text; register new icons in
  `provideIcons` in `app.config.ts`.

## 9. TypeScript and formatting

- `strict`, `noImplicitReturns`, `noPropertyAccessFromIndexSignature`, `noImplicitOverride`;
  Angular `strictTemplates`, `strictInjectionParameters`, `strictInputAccessModifiers`.
- No `any`; use `unknown` and narrow. Let inference type the obvious; type API calls
  (`http.get<Counter>`). Discriminated unions for variant state (`CountChange` in `counter.component.ts`).
- Prettier (in `package.json`): `printWidth 100`, single quotes, Angular parser for HTML; 2-space
  indent (`.editorconfig`). Older files use `{inject}` with no spaces; format only what you change.
- No ESLint config in the repo.
- Short doc comments on a class or tricky function say *why*; see `counter.component.ts`.

## 10. Tests

- Vitest via `@angular/build:unit-test` (`pnpm test`), jsdom. Specs sit beside the code as
  `*.spec.ts`. Import `describe`/`it`/`expect`/`vi` from `'vitest'` (globals also work, as in
  `src/app/app.spec.ts`, but every other spec imports them).
- `TestBed.configureTestingModule({ imports: [TheComponent], providers: [provideHttpClient(),
  provideHttpClientTesting(), provideRouter([]), ...] })`. Drive HTTP with
  `HttpTestingController.expectOne('/filet-crochet-api/api/...')` and `verify()` in `afterEach`.
- Forms: set a value with `component.form.title().value.set(...)`, then `const done =
  submit(component.form)`, flush the request and `await done`. After a DOM `submit` event, wait
  with `await vi.waitFor(...)`.
- Fakes: `ToastService` as `{ success: vi.fn(), error: vi.fn() }`; `HouseholdEvents` as Subjects
  with `on: (r) => changes.pipe(filter((c) => c.resource === r))`, or `EMPTY`s when unused.
- Route inputs with `fixture.componentRef.setInput('id', ...)`; timers with `vi.useFakeTimers`,
  then `await fixture.whenStable()`.
- Query the DOM through `fixture.nativeElement as HTMLElement` and `querySelector`; assert on text
  and ARIA, and dispatch real events (`submitForm` helper in `counter.component.spec.ts`).
- Pure logic goes in a util with its own spec, like `grid.utils.spec.ts`.
- Before a commit: `pnpm test` and `pnpm run build` both pass.

## Checklist

- [ ] Copied the closest existing file from section 1
- [ ] Standalone, explicit OnPush, signal inputs/outputs/queries, `host: {}`, `inject()`, `@Service()`
- [ ] Derived state in `computed()`; effects only for outside side effects; subscriptions end
- [ ] HTTP only via a `core/services` API service; types match the Java DTOs
- [ ] `@if`/`@for` with `track`; class/style bindings; new forms are Signal Forms in `[formRoot]`
- [ ] Theme classes and `var(--theme-*)` only; `focus-ring` on interactive elements
- [ ] Labels, roles, focus return; no axe violations in the dev console
- [ ] Spec beside the code; `pnpm test` and `pnpm run build` pass
