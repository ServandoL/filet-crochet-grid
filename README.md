# Filet Crochet Grid

A full-stack editor for filet crochet patterns: design a grid pattern, save it,
and track your progress stitch by stitch as you work it.

## What it does
- Interactive grid editor (canvas-based) with row/column headers, section
  overlays, and filled / empty / no-stitch cells
- Pattern create, list, and save flows, with unsaved-changes protection
- Progress tracking mode that highlights where you are in the pattern
- Auth with route guards and an HTTP auth interceptor

## Architecture
- **Frontend:** Angular 22, TypeScript, standalone components, feature-based
  structure (`core/` services and guards, `features/` editor and patterns)
- **Backend:** the Spring Boot API in
  [filet-crochet-sb](https://github.com/ServandoL/filet-crochet-sb). An older Koa backend lived in
  `backend/` until 12 Dec 2026; it's in git history.
- **Deployment:** on the home server, served at `/filet-crochet/` and deployed from the
  `home-server` repo (`make filet-crochet-grid`, or `make deploy-filet-crochet` to include the API).
  The `Dockerfile`, `docker-compose.yml` and `nginx/` here are the older standalone setup.

## Households and the API
On the home server every pattern belongs to a household, shared with the other home apps and managed
in Home (`/household`). The app is wrapped in `HouseholdGateComponent` from `@home/ui/household`: it
loads `/household-api/api/v1/me`, picks your household (or asks, if you're in several), and only
then renders the `@home/ui` shell around the routes, like the other home apps. `householdInterceptor`
adds `X-Household-Id` to every crochet call. Styling comes from `@home/ui/theme.css`, and
`@home/ui/realtime` streams other devices' changes so the pattern list and editor refetch.

`ng serve` proxies `/filet-crochet-api` to the Spring Boot API on `localhost:9010` and
`/household-api` to household-api on `localhost:9020` (`proxy.conf.json`), as nginx does on the home
server.

## Design history
Earlier features were planned spec-first with OpenSpec. The `openspec/` folder
(proposals, designs, specs and task lists) was removed in commit `a1437a0`; check
out an earlier commit to see how a feature evolved.

## Running locally
```bash
pnpm install
pnpm start           # Angular dev server on http://localhost:4200
```

Run the Spring Boot API and household-api alongside it (see the proxy ports above). Avoid `docker compose up`: the standalone stack binds ports 80 and 443.

### End-to-end, with the real APIs
```bash
scripts/e2e-local.sh up       # throwaway MongoDB + both APIs + ng serve, on localhost only
scripts/e2e-local.sh status
scripts/e2e-local.sh down     # stops everything; the database goes with it
```

It builds household-api and the Spring Boot API from `~/IdeaProjects` and runs them in their
`local` profile, which skips Cloudflare Access and signs every request in as `dev@example.com`,
then creates a household for that member. MongoDB runs in Docker on `127.0.0.1:27017` with no
volume, so every run starts empty; it never connects to Atlas.

## Tests
Angular unit specs cover the grid canvas, grid editor, and grid utilities
(`*.spec.ts` alongside the code). Run with `pnpm test`.
