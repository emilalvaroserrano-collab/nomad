# NomadGuard — AI Video Ad Studio

A working submission for the **AI video advertising challenge**. It turns a marketing brief into three creative angles, a selected concept, a shot-by-shot storyboard, model-ready prompts, a generated vertical ad, technical QA, and creative QA — with an asynchronous job lifecycle around the whole run.

**Final ad:** [`public/demo/final-ad.mp4`](public/demo/final-ad.mp4) — 12.04 s, 1080×1920 (9:16), H.264/AAC, Instagram Reels / TikTok ready. Strategy, storyboard, frames and QA report are in [`public/demo/`](public/demo/).

The app opens on a finished demo you can inspect without any API keys. You can also edit the brief and run the workflow live — no account required; sign in only to sync projects to Firebase.

---

## Quick start

Requirements: **Node.js 22+**, npm, and `ffmpeg`/`ffprobe` on `PATH` (used for media QA and composition).

```bash
npm install
npm run dev
```

Open the URL printed by Vite. The demo project lives at `/studio/demo-nomadguard`; the brief editor is `/`.

```bash
npm test          # strategy, jobs, provider adapters, media QA
npm run typecheck
npm run build
```

Provider keys can be added in `/settings` (browser-scoped or account-scoped), or supplied as server environment variables:

| Variable | Used for |
| --- | --- |
| `XAI_API_KEY` | Grok 4.5 planning + Grok Imagine image/video/voice |
| `GENMAGIC_API_KEY` | GenMagic text/image-to-video (Veo, Seedance, Gemini Omni) |
| `DASHSCOPE_API_KEY` | DashScope / QwenCloud text-to-video with free-quota fallback |
| `HF_API_KEY` | Higgsfield Kling / Seedance |
| `GEMINI_API_KEY` | Gemini planner / Veo fallback |
| `CARTESIA_API_KEY` | Cartesia voice previews |
| `MINIMAX_API_KEY`, `LUMA_API_KEY` | Additional provider adapters |

No `.env` file is required. Server secrets must never be prefixed with `VITE_`.

---

## Architecture

```text
Brief
  │
  ▼
Planning (Grok 4.5, Gemini fallback) ──► 3 angles + selected concept
  │
  ▼
Storyboard + prompt builder ──► scenes, camera, continuity lock, model prompts
  │
  ▼
VideoProvider ──► generate() ──► provider job id
  │                    │
  │              getStatus() (poll)
  │                    │
  │              getResult() ──► output URL
  ▼
Technical QA (ffprobe) ──► Creative QA (vision scoring) ──► FINALIZED
```

| Layer | Location |
| --- | --- |
| UI, brief editor, storyboard/status views | `src/routes/`, `src/components/studio-view.tsx` |
| Planning + provider server functions | `src/lib/nomadguard/api.ts` |
| Provider contract | `src/lib/nomadguard/video-provider.ts` |
| Real provider adapters | `src/lib/nomadguard/providers/dashscope.ts`, `providers/genmagic.ts` |
| Job state machine, retries, recovery | `src/lib/nomadguard/jobs.ts` |
| Plan normalization and prompt composition | `src/lib/nomadguard/strategy.ts` |
| Technical + creative QA | `src/lib/nomadguard/qa.ts` |
| Demo evidence | `public/demo/` |

**Stack:** TanStack Start + React 19 + TypeScript + Tailwind v4. State is Zustand with browser persistence. Firebase is available for optional accounts; the demo runs without sign-in. Server functions keep provider keys off the client.

### Video provider abstraction

`VideoProvider` is the seam the workflow depends on:

```ts
interface VideoProvider {
  generate(request: VideoRequest): Promise<VideoJob>;
  getStatus(providerJobId: string): Promise<VideoJob>;
  getResult(providerJobId: string): Promise<VideoResult>;
}
```

Two real adapters implement it today:

- **DashScope / QwenCloud** — async `POST /services/aigc/video-generation/video-synthesis` + `GET /tasks/{id}`. Quota is per model, so the adapter walks a free-first ladder and only falls through on quota/429 errors. Auth and malformed-request errors surface immediately.
- **GenMagic** — async `POST /videos` + `GET /videos/{id}`, Bearer auth, normalized string/object error payloads.

The interface is intentionally small. Adding another provider means one adapter plus a dispatch branch, not changes to planning, storyboarding, QA, or UI. Older adapters (Grok Imagine, Higgsfield, MiniMax, Luma) still live as server functions; migrating them behind the same contract is the obvious next step.

Provider errors carry `status`, `code`, and `retryable`, so the job layer can distinguish "fix your key" from "try once more".

### Creative Strategy gateway (opencode-cli-dev)

New projects run Part 1 through the remote `opencode-cli-dev` gateway instead of a direct text-provider call:

```text
Brief → free model catalog → session → SSE (/api/event) → streamed text
      → 3 angle cards → selected concept → validated strategy
```

- `src/lib/nomadguard/providers/opencode.ts` is the authenticated client (Basic auth from `OPENCODE_*` env), the SSE parser, free-model discovery, cooldown tracking, and free-model failover. Credentials stay on the server.
- `src/routes/api/strategy.ts` streams NDJSON events to the browser; `src/components/strategy-stream.tsx` renders them progressively.
- The catalog comes from `GET /api/model` and is cached for `AI_MODEL_CACHE_TTL_SECONDS` (300 s by default). A model is eligible only when every pricing tier has zero input and output cost; auto-routers that could reach paid models are excluded.
- The agent is `nomadguard-strategy`; its system prompt is installed on the gateway, so the app sends only the brief.

Configure it with the variables documented in `sample.env` (`OPENCODE_SERVER_PASSWORD` comes from the deployment secret store).

---

## Job lifecycle and reliability

```text
CREATED → VALIDATING → PLANNING → SELECTING_CONCEPT → STORYBOARDING
       → GENERATING_REFERENCES → AWAITING_APPROVAL → GENERATING_VIDEO
       → GENERATING_AUDIO → COMPOSING → TECHNICAL_QA → CREATIVE_QA
       → FINALIZED
```

`FAILED`, `CANCELLED`, and `REGENERATING` are explicit states. Illegal jumps throw, so a bug cannot silently mark a job final.

- **Useful failures:** every stage reports a stage name, attempt count, provider, model, and a human-readable message.
- **Bounded retries:** transient errors (network/5xx) retry once with backoff; 429 respects `retryAfterMs`; 401/403/400/402 stop immediately with an actionable explanation.
- **No double billing:** a submitted provider job id is persisted, so retrying does not submit a second paid generation.
- **Incomplete jobs:** a persisted `providerJobId` can be polled again after a refresh or restart. The UI resumes polling instead of starting over.
- **Provider recovery:** `getStatus()` is safe to call repeatedly and returns a normalized state (`queued`, `processing`, `completed`, `failed`) plus an output URL.

The lifecycle itself is covered by `src/lib/nomadguard/jobs.test.ts`.

---

## Video QA

**Technical QA** runs `ffprobe` against the delivered file and records: file exists, decodable, duration, resolution, aspect ratio, codecs, frame rate, pixel format, file size, and faststart. The submission's report is `public/demo/qa-report.json`.

**Creative QA** samples six frames (including the end card) and asks a vision model to score realism, visual consistency, brief adherence, hook strength, and advertising quality. It returns issues and recommendations, not just a number. The current demo scores **8.2/10** and passes.

The QA is deliberately lightweight and honest about scope: temporal consistency is inferred from sampled frames, and audio is measured separately rather than judged by the vision model.

---

## Important decisions

1. **One coherent brand, not generic stock.** NomadGuard (fictional travel protection) gives the ad a concrete product, audience, and CTA. The insight: travel anxiety starts before the trip, so the ad sells calm confidence rather than insurance features.
2. **Hook first.** The opening shot puts the traveler and her suitcase in frame immediately; the phone-check beat lands at ~2 s, inside the critical first 2–3 seconds.
3. **Continuity lock.** A character registry and continuity rules are injected into every scene prompt so hair, coat, suitcase, and airport stay stable across shots.
4. **Provider-agnostic core.** Planning, storyboarding, QA, and UI never import a vendor SDK. Only adapters know provider URLs and payloads.
5. **Real media, not mock output.** The submitted MP4 is an actual generated and composed file; tests decode it with ffmpeg rather than trusting metadata.
6. **Demo mode.** The finished run is checked in so reviewers can inspect strategy, storyboard, QA, and video without spending provider credits.

## Trade-offs

- The demo is **image-to-video from a generated master still plus an FFmpeg end card**, not a single 12-second text-to-video take. Current affordable models cap out at 5–10 s, so a single take could not cover the full story. The source clip was 704×1280 and was upscaled to 1080×1920; it is not native 1080p footage.
- **Client-driven orchestration.** The job state is persisted in the browser and advanced by server-function polling. This is simple and transparent, but not a durable server queue: closing the tab pauses the run. The persisted provider job id makes recovery possible, not automatic.
- **Two provider classes, several legacy adapters.** The contract is proven, but the migration is incomplete. A reviewer will see both patterns.
- **Creative QA is sampled.** Six frames catch obvious drift; they cannot catch a two-frame glitch or a bad cut.
- **Auth is optional and inherited.** Firebase adds account features, but the challenge path intentionally avoids requiring sign-in.
- **No automatic regeneration loop.** The state and retry machinery exist; choosing to regenerate is still a human decision.

## Intentionally not implemented

- Server-side job queue, workers, webhooks, or cron-based recovery
- Multi-scene generation and stitching inside the product (the demo composes offline with FFmpeg)
- Subtitle burn-in, loudness normalization, or music licensing
- Billing, team collaboration, approval workflows, or analytics
- Frame-by-frame temporal QA or audio-quality scoring
- Native 1080×1920 generation for every model
- Automatic publishing to Instagram/TikTok

## With another day

1. Move every provider behind `VideoProvider`, then delete the duplicate server-function paths.
2. Add a durable job table and webhook/poll worker so runs survive tab close and deploy restarts.
3. Generate each shot separately with last-frame conditioning, then compose in-product for true multi-scene continuity.
4. Strengthen QA: 12–24 frame temporal sampling, audio loudness/voice checks, and automatic regeneration when the hook score drops.
5. Generate at native 1080×1920 where supported; keep upscaling only as a fallback.
6. Add a small golden-set evaluation so prompt or model changes can be compared, not just eyeballed.

---

## Tests

`npm test` runs the app test suite; the exact file list is in `package.json`. The challenge-focused files are:

| Test | What it protects |
| --- | --- |
| `src/lib/nomadguard/providers/providers.test.ts` | Provider contract: quota fallback, auth fail-fast, status normalization, incomplete/failed result gating, per-model parameter envelopes |
| `src/lib/nomadguard/providers/opencode.test.ts` | OpenCode SSE chunking, free-model filtering, auto-model order, credential redaction, incremental angle extraction, strategy schema |
| `src/lib/nomadguard/jobs.test.ts` | Legal state transitions, persisted provider job id, retry policy for auth vs transient errors |
| `src/lib/nomadguard/qa.test.ts` | Real ffmpeg-generated portrait/landscape/short/corrupt files, plus the checked-in final MP4 |
| `src/lib/nomadguard/strategy.test.ts` | Three angles, selected concept, 12 s storyboard, fenced-JSON repair, duration validation, character-lock prompt consistency |

Platform scaffold tests are separate: `npm run test:platform`. They assume the pristine Grok template and are not part of the challenge suite.

## AI usage

See [`AI_USAGE.md`](AI_USAGE.md) for tools used, what was AI-generated, a rejected AI decision, and an AI-introduced bug that was caught and fixed.
