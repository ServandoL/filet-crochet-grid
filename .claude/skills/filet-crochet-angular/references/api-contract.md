# Filet Crochet API contract

Source of truth: `~/IdeaProjects/filet-crochet` (Spring Boot 4.1, Java 25, MongoDB via `MongoTemplate`).
Controllers: `src/main/java/com/filet_crochet/filet_crochet/api/`. DTOs: `.../dto/`.
Re-read those files if this table looks out of date — they win.

UI calls `${environment.apiBaseUrl}/api/...` = `/filet-crochet-api/api/...`. Every request carries
`X-Household-Id` (added by `householdInterceptor`); the API resolves it to a `CurrentMember` and
scopes every query to that household. `householdId` is never returned to the browser.

## Patterns — `/api/patterns`

| Method | Path | Body | Success | Errors |
|---|---|---|---|---|
| GET | `/api/patterns` | — | 200 `Pattern[]` | |
| GET | `/api/patterns/{id}` | — | 200 `Pattern` | 400 bad id, 404 |
| POST | `/api/patterns` | `{ name, rows, cols, cells: [], createdAt?, updatedAt? }` | 201 `Pattern` + `Location` | 400 validation |
| PATCH | `/api/patterns/{id}` | `{ name?, cells?, sectionRowInterval?, sectionColInterval? }` | 200 `Pattern` | 404 |
| DELETE | `/api/patterns/{id}` | — | 204 | 404, 500 |
| GET | `/api/patterns/{id}/progress` | — | 200 `Progress` | 404 = no progress yet |
| PUT | `/api/patterns/{id}/progress` | `{ highlightedCells }` | 200 `Progress` | 404 pattern missing |
| DELETE | `/api/patterns/{id}/progress` | — | 204 | |

Validation (server): `name` not blank; `rows`, `cols`, `cells` not null on create.
`cells` / `highlightedCells` = `number[][]`, each `[row, col]`, zero-based.
Section intervals: `0` = off.

`Pattern` (PatternDto): `_id`, `name`, `rows`, `cols`, `cells`, `sectionRowInterval`,
`sectionColInterval`, `createdAt`, `updatedAt`.
`Progress` (ProgressDto): `highlightedCells`, `updatedAt` (its id is the pattern id).
Stale progress = `pattern.updatedAt > progress.updatedAt` (editor shows a banner).

## Counters — `/api/counters`

| Method | Path | Body | Success | Errors |
|---|---|---|---|---|
| GET | `/api/counters` | — | 200 `Counter[]`, most recently updated first | |
| GET | `/api/counters/{id}` | — | 200 `Counter` | 400, 404 |
| POST | `/api/counters` | `{ title }` | 201 `Counter` (count 0) | 400, 409 `{ message }` household limit |
| PATCH | `/api/counters/{id}` | `{ title }` | 200 `Counter` | 400, 404 |
| POST | `/api/counters/{id}/step` | `{ delta: 1 \| -1 }` | 200 `Counter` (never below 0) | 400, 404 |
| PUT | `/api/counters/{id}/count` | `{ count: number }` (≥ 0) | 200 `Counter` (reset, or undo a reset) | 400, 404 |
| DELETE | `/api/counters/{id}` | — | 204 | 404 |

`title`: not blank, ≤ 80 chars, stored trimmed. `Counter`: `_id`, `title`, `count`, `createdAt`, `updatedAt`.

## Realtime events

`GET /filet-crochet-api/api/v1/events` (consumed by `provideRealtime` / `HouseholdEvents`).
Every successful write publishes `{ resource, action, id }` to the household's other devices:

| resource | actions | id |
|---|---|---|
| `patterns` | created, updated, deleted | pattern id |
| `progress` | updated, deleted | **pattern** id |
| `counters` | created, updated (rename, step and set count), deleted | counter id |

`events.resync` fires when the stream reconnects — refetch then too.

## Errors

Error bodies are `{ message: string }` (`GenericMessageResponseDto`) or Spring validation output from
`GlobalExceptionHandler`. Show `error.error?.message` when it's a string, otherwise a generic
"Couldn't … Try again." toast.
