# NomadGen Studio — AI Creative Operator

Senior AI Engineer Challenge · Technical submission · Emil Alvaro Serrano Danguilan

## Start here

**[Read my technical implementation report — Knowledge.md](Knowledge.md)**

[Live application](https://nomad-iota-one.vercel.app/) · [Advertisement gallery](https://nomad-iota-one.vercel.app/gallery) · [Live model settings](https://nomad-iota-one.vercel.app/settings)

The links above are the intended production deployment. Until the candidate is promoted, use the repository MP4s and local workspace below.

## Watch the actual advertisements

No API keys are required to review the original video files.

| Advertisement | Original video (MP4) | Full creative pipeline |
| --- | --- | --- |
| You Can't Predict the Future | [Watch / download](examples/future/original.mp4) | [Open demo](https://nomad-iota-one.vercel.app/studio/demo?project=future) |
| Too Mad, So Mad, Nomad | [Watch / download](examples/nomad/original.mp4) | [Open demo](https://nomad-iota-one.vercel.app/studio/demo?project=nomad) |

Both demos are nominally 20 seconds (originals 20.139 s and 19.776 s). These extended examples exceed the challenge's 10–15-second limit; a compliant final cut remains outstanding. Their original media is preserved.

## Architecture

Marketing brief → Audience Intelligence → Creative Strategy (3–5 angles and selection) → Creative Director → Generative Media Engineer → Image/video adapters → Audio & SFX → Technical and Creative QA → Final Production Manager → MP4.

The studio supports editable briefs for arbitrary brands, provider-specific media prompts, an inspectable seven-agent workflow, local checkpoints, asynchronous provider job IDs, FFmpeg-based processing and vision-assisted review.

## Run locally

Python 3.10+ for the local bridge; install FFmpeg/FFprobe for live media processing. Node.js 20+ for the public build and automated tests.

```bash
git clone https://github.com/emilalvaroserrano-collab/nomad.git
cd nomad
python3 server.py knoledge-base/index.html
```

Before promotion, clone [nomad-static](https://github.com/emilalvaroserrano-collab/nomad-static) instead. Open http://127.0.0.1:8080. For a different port use `NOMADGEN_PORT=8081 python3 server.py knoledge-base/index.html`. The local bridge binds to loopback and its hosted aliases need separately configured credentials.

## Build and verify the Vercel edition

```bash
npm install --ignore-scripts --no-audit --no-fund
npm test
npm run build
```

Vercel uses the checked-in configuration, publishes `dist/` and serves the stateless `/api/provider` gateway. A static-only preview does not execute that gateway. GitHub Actions validates the candidate build and archive assets.

## Generate a new advertisement

1. Open Settings and connect your own provider credentials. Choose text models for the seven agents, compatible image/video models and vision-capable models for QA and the production manager.
2. Clear the archive and enter your own marketing brief. Select duration (10–20 seconds, default 15), resolution (default 1080 × 1920) and appropriate models.
3. Generate, inspect the strategy, storyboard, prompts, clips and QA, then review playback and download the MP4.

Supported Vercel adapter routes: OpenAI, Claude, Gemini, OpenRouter and Grok text; supported Nano Banana/Grok Imagine images; supported Omni/Grok Imagine, Higgsfield Seedance 2.0, HeyGen Video 1 and Kling 3.0 video. Higgsfield accepts KEY_ID:KEY_SECRET; Kling expects a bearer API key. Actual account entitlements and live generation are not verified. The local Python bridge retains its original provider set.

The public app keeps BYOK credentials in tab memory and sends them per request; reconnect after reload. Model preferences persist separately. IndexedDB checkpoints and optional user-scoped Firebase Storage provide lightweight persistence.

## Documentation and validation

- [Knowledge.md — my complete implementation report](Knowledge.md)
- [Runtime creative knowledge base](knoledge-base/knowledge/ads-creatives.md)
- [Creative team walkthroughs](examples/CREATIVE-TEAM-SCRIPT.md) · [Production prompts](examples/PROMPTS.md)
- [Demo manifest](examples/demo-manifest.json) · [Automated tests](tests/provider.test.js)
- [Verified candidate CI build](https://github.com/emilalvaroserrano-collab/nomad-static/actions/runs/47742746401)

The candidate has eleven mocked provider and archive tests and a successful build. Major trade-offs: client-side processing, no durable hosted job queue, account-dependent video quality, no verified paid inference or Firebase persistence. Full playback, a duration-compliant final ad, a separate AI_USAGE.md and actual development-time disclosure remain to be completed. The detailed report explains technical decisions and what I would improve with another day.

