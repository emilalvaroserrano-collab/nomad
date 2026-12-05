# NomadGuard Creative Studio

AI video-ad studio: a marketing brief becomes 3 creative angles, a selected concept, a
shot-by-shot storyboard, model prompts, a generated vertical ad, and technical + creative QA.
TanStack Start + React 19 + TypeScript + Tailwind v4. Projects persist in Zustand/localStorage;
Firebase (Auth, Realtime Database, Storage) is optional account sync. The checked-in demo at
`/studio/demo-nomadguard` works with no API keys.

## Commands

- `npm run dev` — Vite on `0.0.0.0:8080`. Always start it through npm: `scripts/with-app-env.mjs`
  merges `.grok/app-env.json` (`VITE_AUTH_ENABLED`) into the environment. Running `vite` directly
  bypasses that and makes dev/build disagree; `npm run check:auth` compares the two.
- `npm test` — `node --experimental-strip-types --test` over an explicit file list in
  `package.json`. A new `*.test.ts` does not run until it is added to that list. Single file:
  `node --experimental-strip-types --test src/lib/nomadguard/jobs.test.ts`.
- Tests use relative imports with explicit `.ts` extensions: the strip-types runner does not
  resolve the `@/` alias and fails on extensionless relative imports.
- `npm run typecheck`; `npm run build` (Vite build, then `db:migrate`; migration no-ops without
  `DATABASE_URL`).
- `ffmpeg`/`ffprobe` must be on PATH for `qa.test.ts` and for server-side video merging.
- `npm run lint` currently fails on a pre-existing `no-empty` error in
  `src/lib/app-data/client.server.ts` (template code), plus warnings in `api.ts`, `session.tsx`,
  `process-rail.tsx`, and `local-planner.ts`. Don't attribute those to your change.
- `npm run test:platform` tests the Grok template scripts, not this app. It fails on a normal
  checkout (expects `.grok/skills/og` and the shipped `VITE_AUTH_ENABLED=false`).
- `npm run preview:restart` / `preview:stop` and `scripts/browser-smoke.mjs` are Grok-sandbox
  tooling: they use Linux `/proc` and `/workspace` paths and fail on macOS. Use `npm run dev`
  (or `npm run preview`) for local checks.
- `npm run format` runs Prettier over the whole tree and the repo is not Prettier-clean, so it
  creates a large unrelated diff. Format only the files you touched.
- `startup.sh` is the sandbox restart contract: probe `127.0.0.1:8080`, start `npm run dev` in the
  background if down. Keep it working if you touch dev-server setup.

## Where things live

- Routes are file-based under `src/routes/`: `/` brief editor, `/studio/$projectId`,
  `/projects`, `/images`, `/gallery`, `/settings`, `/login`. `src/routeTree.gen.ts` is generated
  by the TanStack router plugin; never edit it.
- `src/lib/nomadguard/` is the app's domain core:
  - `strategy.ts` plan normalization and prompt composition; `planning.ts` request timeout;
    `local-planner.ts` offline fallback.
  - `jobs.ts` job state machine, retry policy, paid-generation guard.
  - `qa.ts` ffprobe technical QA + creative scoring.
  - `video-provider.ts` the `VideoProvider` contract; `providers/` real adapters (DashScope,
    GenMagic, DashScope image).
  - `api.ts` (~1.2k lines) all server functions, model catalog, and provider-key cookie helpers.
  - `store.ts` Zustand persistence (`nomadguard-studio`); `session.tsx` Firebase account context.
- UI: `src/components/studio-view.tsx`, `process-rail.tsx`, `shell.tsx`. Theme tokens live in
  `src/styles.css` (`bg-paper`, `text-ink`, `bg-navy`, `text-emerald`, `border-line`,
  `rounded-card`); use the tokens, not raw hex.
- Demo evidence: `public/demo/` (final MP4, narration, strategy/storyboard/QA JSON, frames).
  `DEMO_ID` is in `src/lib/nomadguard/types.ts`.

## Provider pipeline

`VideoProvider` is `generate()` → provider job id, `getStatus()` (poll), `getResult()` (finished
URL). `startImagineVideo`, `pollImagineVideo`, `generateStill`, and `previewNarration` in `api.ts`
are the dispatch surface. To add a provider: implement the interface under `providers/`, add
model metadata (`models.ts`, `VIDEO_CHOICES`), then a dispatch branch. Planning, storyboard, QA,
and UI must not import vendor SDKs.

Provider keys are set as httpOnly cookies by server functions; environment variables are only a
fallback. Never send a key to the client or name it `VITE_*`.

Creative Strategy (Part 1) streams from the `opencode-cli-dev` gateway: `providers/opencode.ts`
→ NDJSON route `src/routes/api/strategy.ts` → `src/components/strategy-stream.tsx`. The remote
`nomadguard-strategy` agent already carries its system prompt; send it the brief, not a second
copy of the instructions. Gateway credentials are `OPENCODE_*` server env vars.

## Template shell (don't break)

- `src/lib/auth/`, `src/lib/app-data/`, `src/lib/multiplayer/`, `migrations/auth/`,
  `server/middleware/`, `public/__grok/`, and `scripts/grok-pwa-*` are the Grok App Builder
  template, not NomadGuard. The app's real accounts are Firebase; the platform Better Auth
  scaffold is separate.
- Keep `<PreviewHostBridge />` in `src/routes/__root.tsx` and `grokPwaPlugin()` in
  `vite.config.ts`. Keep `serverDir: "./server"` in the nitro block or the `?install=1` page
  silently disappears on deploy.
- Do not add `src/routes/auth/popup.tsx`: `vite.config.ts` already serves `/auth/popup` in dev.
- Ports are a contract in `vite.config.ts`: dev `8080`, preview `8081`, both `strictPort`.
- `__root.tsx` must not set `og:*` or `twitter:card`; the PWA injector overwrites them on every
  HTML response.
- `.grok/app-env.json` is the local source of `VITE_AUTH_ENABLED`; don't hard-code the flag or
  bypass the wrapper.

## Data and deploy

- `.env` is local and gitignored; never commit it. `sample.env` is the variable checklist.
  Server secrets must never be `VITE_`-prefixed.
- Firebase web config lives in `src/lib/firebase.ts` (it is public, not a secret). Realtime
  Database and Storage rules are `database.rules.json` and `storage.rules`.
- Schema lives in `migrations/*.sql` and is applied automatically: `scripts/migrate.mjs` on
  deploy when `DATABASE_URL` is set, otherwise the PGLite fallback in `src/lib/db.ts` at dev
  startup. Never create tables inline in server functions.
- Deploy target is Vercel (nitro `vercel` preset). Avoid runtime filesystem writes outside the
  temp dir, import-time Node APIs, and hard-coded hosts/ports/secrets.

## Docs

`README.md` is the submission overview (architecture, trade-offs, test map). `DOCUMENTATION.md`
covers routes, data model, providers, and operations. `AI_USAGE.md` is a required challenge
deliverable. `todo.md` is the original challenge brief, not a backlog.
