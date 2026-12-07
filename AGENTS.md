# AGENTS.md — NomadGen Studio

Seven-agent ad studio with modular frontend (HTML/CSS/JS), Node.js+TypeScript backend API, PWA, and Firebase Storage persistence.

## Run and verify

**Local bridge (Python)** — serves static frontend + API proxies:
```
python3 server.py knoledge-base/index.html      # → http://127.0.0.1:8080
NOMADGEN_PORT=8081 python3 server.py knoledge-base/index.html
```

**Backend API (Node.js + TypeScript)** — optional standalone API server:
```
cd backend && npm install && npx tsc && node dist/index.js   # → http://localhost:3001
```

- Open `http://127.0.0.1:8080` directly in Chrome (server rejects non-local Host headers).
- Gallery page: `http://127.0.0.1:8080/gallery/` — both NomadGuard ads playable without auth/API keys.
- `server.py` reads `frontend/index.html` and `frontend/gallery/index.html` into memory at import time; restart after editing those files. `frontend/js/*` and `frontend/css/styles.css` are read from disk per request.
- Media stages need `ffmpeg`/`ffprobe` with libx264, overlay, and PNG support. Check with `GET /local/preflight` (sends `X-NomadGen: 1`).
- Syntax checks: `python3 -m py_compile server.py provider_gateway.py` and `npm run typecheck` (backend) / `npm run build:backend` (backend build).
- Every non-public request must carry `X-NomadGen: 1` plus same-origin headers; `curl` without it gets 403.

## Architecture

```
nomad/
├── frontend/                 # Modular static frontend (served by server.py)
│   ├── index.html           # Main studio application
│   ├── css/styles.css       # All styles
│   ├── js/
│   │   ├── studio.js        # Gallery, settings, project management
│   │   ├── firebase.js      # Firebase Auth (anonymous) + Storage upload
│   │   ├── providers.js     # Provider registry & model management
│   │   └── orchestration.js # Core seven-agent pipeline logic
│   ├── gallery/
│   │   └── index.html       # Public gallery page (both ads)
│   ├── manifest.json        # PWA manifest
│   └── sw.js                # Service Worker
├── backend/                 # Node.js + TypeScript Express API
│   └── src/index.ts         # REST API endpoints
├── examples/                # Gallery assets (future, nomad)
├── knoledge-base/           # Agent knowledge files
├── server.py                # Python local bridge (static host + API proxy)
├── provider_gateway.py      # Cloud provider adapters
├── package.json             # Node project config
├── tsconfig.json            # TypeScript config
├── vercel.json              # Vercel deployment config
└── AGENTS.md
```

## Current git trap

- `main`, `origin/main`, and `origin/nomad-static` point at `1f90dca`, whose tree is the old TanStack/Node app. The current Python package is untracked and the old files show as deleted in `git status`.
- Do not run `git restore`, `git checkout -- .`, `git reset --hard`, or `git clean -fd`; that would delete the current app. Inspect `git status` before any branch operation.
- There is no `.gitignore` on disk, so `__pycache__/` and `.DS_Store` appear untracked.

## Firebase Storage

- Project: `beatrice-os`, bucket `beatrice-os.firebasestorage.app`, prefix `studio`
- `server.py` mints a GCS OAuth token via `gcloud auth print-access-token` (cached ~50 min; override with `NOMADGEN_FIREBASE_ACCESS_TOKEN`), uploads bytes through the Storage JSON API, PATCHes a `firebaseStorageDownloadTokens` UUID, and returns a `?alt=media&token=` download URL.
- `POST /firebase/upload?name=` (header `X-Nomad-Meta` JSON, body = media, cap 200 MB) and `GET /firebase/status` require `X-NomadGen: 1`.
- `studio.js` `firebaseSync` diff-uploads refs/clips/draft/final after each stage and stores URLs on `run.storage`; `firebaseLink` renders links.
- Gallery samples in `examples/demo-manifest.json` carry `firebase.original` URLs (`videos/gallerry/nomad-1|2.mp4`) with local `/examples/<id>/original.mp4` fallback.
- Requires gcloud CLI + `gcloud auth login`.

## Deployment

- Production URLs: `https://nomad-iota-one.vercel.app/` and `https://nomad-iota-one.vercel.app/gallery`
- Deploy: `vercel --prod` (uses `vercel.json` routing)
- `vercel.json` routes `/gallery` → gallery page, `/api/*` → backend, static assets → `frontend/`