# NomadGen Studio

Seven-Agent Creative Studio for AI-powered advertisement generation.

## Overview

NomadGen Studio is a creative production workspace that orchestrates seven specialist AI agents to produce professional-quality video advertisements. The system handles the complete creative pipeline from audience analysis through final production.

### Seven Agents

1. **Audience Intelligence** - Analyzes target audience, friction points, and emotional motivations
2. **Creative Strategy** - Develops three distinct creative angles and selects the best
3. **Creative Director** - Storyboards the commercial with shot plans, dialogue, and timing
4. **Generative Media Engineer** - Converts storyboards into image/video generation prompts
5. **Audio & SFX Director** - Designs audio cues, dialogue timing, and sound effects
6. **Creative QA** - Reviews output for realism, consistency, and brand clarity
7. **Final Production Manager** - Assembles final deliverable and coordinates release

## Architecture

```
nomad/
├── frontend/                 # Static PWA frontend
│   ├── index.html           # Main studio application
│   ├── css/styles.css       # All styles
│   ├── js/
│   │   ├── studio.js        # Main UI logic (gallery, settings)
│   │   ├── firebase.js      # Firebase Auth & Storage
│   │   ├── providers.js     # Provider registry & management
│   │   └── orchestration.js # Core seven-agent orchestration
│   ├── gallery/
│   │   └── index.html       # Public gallery page
│   ├── manifest.json        # PWA manifest
│   └── sw.js                # Service Worker
├── backend/                  # Node.js + TypeScript API
│   └── src/
│       └── index.ts         # Express server
├── examples/                 # Gallery assets
│   ├── demo-manifest.json   # Gallery metadata
│   ├── future/              # "You Can't Predict the Future" assets
│   └── nomad/               # "Too Mad, So Mad, Nomad" assets
├── knoledge-base/           # Agent knowledge files
├── package.json
├── tsconfig.json
├── vercel.json
└── README.md
```

## Features

- **Seven-Agent Pipeline**: Complete creative workflow from brief to final video
- **Modular Frontend**: Clean separation of HTML, CSS, and Vanilla JavaScript modules
- **PWA Support**: Installable, offline-capable with service worker caching
- **Firebase Integration**: Anonymous auth + Storage for generated media persistence
- **Provider Registry**: Extensible AI provider system (OpenAI, Claude, Gemini, Grok, Veo, Kling, Seedance, Hailuo, Wan, Luma, Cartesia)
- **Gallery**: Public gallery with completed NomadGuard advertisements
- **Local Bridge**: Python server for FFmpeg media processing and provider proxies

## Live URLs

- **Application**: https://nomad-iota-one.vercel.app/
- **Gallery**: https://nomad-iota-one.vercel.app/gallery
- **Repository**: https://github.com/emilalvaroserrano-collab/nomad

## Gallery Videos

Both completed advertisements are served from Firebase Storage:

1. **"You Can't Predict the Future"** (20.14s)
   - `gs://beatrice-os.firebasestorage.app/videos/gallerry/nomad-1.mp4`
   - Firebase URL: `https://firebasestorage.googleapis.com/v0/b/beatrice-os.firebasestorage.app/o/videos%2Fgallerry%2Fnomad-1.mp4?alt=media&token=2ade8fbe-af2a-478c-b4b7-5e103869e56c`

2. **"Too Mad, So Mad, Nomad"** (19.78s)
   - `gs://beatrice-os.firebasestorage.app/videos/gallerry/nomad-2.mp4`
   - Firebase URL: `https://firebasestorage.googleapis.com/v0/b/beatrice-os.firebasestorage.app/o/videos%2Fgallerry%2Fnomad-2.mp4?alt=media&token=cddc8cfc-8d0c-4889-b198-0d2c389dabd5`

## Development

### Prerequisites

- Node.js 20+
- Python 3.10+ (for local bridge)
- FFmpeg & FFprobe
- gcloud CLI (for Firebase Storage)

### Quick Start

```bash
# Install dependencies
npm install

# Start development servers (frontend + backend)
npm run dev

# Or start individually:
# Frontend: npx serve frontend -l 8080
# Backend: npx tsx watch backend/src/index.ts
```

### Local Bridge (Required for Generation)

The Python local bridge handles FFmpeg media processing and provider proxies:

```bash
# From project root
NOMADGEN_HOSTED_CONFIG=/path/to/hosted-config.html \
python3 server.py knoledge-base/index.html
```

This starts the bridge at `http://127.0.0.1:8080` which the frontend connects to.

### Build & Type Check

```bash
# TypeScript validation
npm run typecheck

# Build backend
npm run build:backend

# Full build
npm run build
```

### Deploy to Vercel

```bash
# Deploy to production
npm run vercel:deploy
```

Or connect the repository to Vercel for automatic deployments.

## Project Structure Details

### Frontend Modules

| Module | Purpose |
|--------|---------|
| `studio.js` | Main UI controller: gallery, settings, project management |
| `firebase.js` | Firebase Auth (anonymous) + Storage upload/persistence |
| `providers.js` | Provider registry, model catalogs, API key management |
| `orchestration.js` | Core seven-agent pipeline logic, session management |

### Backend API Endpoints

| Endpoint | Description |
|----------|-------------|
| `GET /api/health` | Health check |
| `GET /api/providers/registry` | Extensible provider registry |
| `GET /api/providers/state` | Connected provider status |
| `GET /api/firebase/status` | Firebase web config |
| `POST /api/firebase/upload` | Upload to Firebase Storage (proxied) |
| `GET /api/model` | Model catalog (proxied) |
| `GET /api/v1/models` | Media models (proxied) |
| `POST /api/local/*` | Media processing (proxied) |

### Python Local Bridge Routes

| Route | Purpose |
|-------|---------|
| `/oc/*` | OpenCode proxy (text generation) |
| `/media/*` | Media generation proxy |
| `/local/*` | FFmpeg processing (compose, QA, normalize) |
| `/firebase/*` | Firebase Storage upload/status |
| `/providers/*` | Cloud provider management |

## Configuration

### Environment Variables

```bash
# Python Bridge
NOMADGEN_PORT=8080
OPENCODE_BASE_URL=https://your-opencode-instance
OPENCODE_SERVER_USERNAME=username
OPENCODE_SERVER_PASSWORD=password
MEDIA_API_BASE_URL=http://localhost:7865
MEDIA_API_TOKEN=token
NOMADGEN_HOSTED_CONFIG=/path/to/config.html

# Firebase (optional overrides)
NOMADGEN_FIREBASE_BUCKET=beatrice-os.firebasestorage.app
NOMADGEN_FIREBASE_PREFIX=studio
NOMADGEN_FIREBASE_ACCESS_TOKEN=token

# Cloud Providers (optional)
OPENAI_API_KEY=sk-...
ANTHROPIC_API_KEY=sk-ant-...
GEMINI_API_KEY=...
```

## Acceptance Criteria

- ✅ Existing Seven Agents UI preserved
- ✅ HTML, CSS, and JavaScript properly separated into modules
- ✅ PWA manifest and service worker functional
- ✅ Both completed advertisements playable through public gallery
- ✅ Firebase integration operational (Auth + Storage)
- ✅ Existing production URLs preserved
- ✅ TypeScript validation passes
- ✅ No regression in previously implemented features

## License

MIT License - see LICENSE file for details.