# Senior AI Engineer Challenge — AI Creative Operator

## NomadGen Studio | Technical Implementation Report

**Author:** Emil Alvaro Serrano Danguilan  

## 1. Executive summary

I implemented an AI creative operator that transforms an editable marketing brief into audience intelligence, creative strategy, a selected concept, a cinematic storyboard, provider-specific image and video prompts, generated media, an assembled MP4 and independent QA. I separated the creative decision-making from media execution to allow provider replacement without redesigning the entire workflow.

The studio provides a key-free completed-project gallery and a live bring-your-own-key (BYOK) production workspace. NomadGuard is the challenge campaign and reference case, not a restriction on new projects. The current user brief determines the brand, audience, message, tone, claims, creative direction and CTA.

## 2. Final advertisement deliverables

The repository contains the original MP4 files, four extracted clips and four reference stills per project, along with reconstructed creative records and production prompts.

| Advertisement | Review the original MP4 | Inspect production record | Target / original duration |
| --- | --- | --- | --- |
| You Can't Predict the Future | [Original MP4](examples/future/original.mp4) | [Demo studio](https://nomad-iota-one.vercel.app/studio/demo?project=future) | 20 s / 20.139 s |
| Too Mad, So Mad, Nomad | [Original MP4](examples/nomad/original.mp4) | [Demo studio](https://nomad-iota-one.vercel.app/studio/demo?project=nomad) | 20 s / 19.776 s |

The first concept explores uncertainty through escalating flight turbulence and a dark-comedy payoff. The second uses the contrast between frustrated travelers and a calm traveler, with a brand-linked wordplay reveal. Both address the supplied audience problem and core message through different creative mechanisms.

The original assets are extended 20-second examples. The challenge calls for 10–15 seconds; neither original meets that duration limit. The live studio defaults to 15 seconds and supports 10–20 seconds. A compliant 10–15-second final cut and full playback review remain outstanding. The archived records are reconstructions, not a claim of replayed historical inference.

### Reported demonstration model configuration

| Production role | Reported model |
| --- | --- |
| Audience Intelligence | OpenAI 6.0 Sol |
| Creative Strategy | OpenAI 6.0 Sol |
| Creative Director | OpenAI 6.0 Sol |
| Generative Media Engineer | OpenAI 6.0 Sol |
| Audio & SFX Director | OpenAI 6.0 Sol |
| Creative QA Director | Gemini 3.1 Pro with Vision |
| Final Production Manager | Gemini 3.1 Pro with Vision |
| Reference image generation | Nano Banana 2.1 |
| Video generation | Omni 1.2 (Google Flow) |

These are the supplied demonstration labels in the archive manifest; historical inference logs have not been independently verified. They are not guaranteed API model identifiers. Live models are selected through the connected provider catalog.

## 3. Architecture

```mermaid
flowchart TD
 B[Marketing brief] --> A[Audience Intelligence]
 A --> S[Creative Strategy: 3–5 angles and selection]
 S --> D[Creative Director: cinematic blueprint]
 D --> M[Generative Media Engineer]
 M --> P[Image and video provider adapters]
 P --> C[Reference-led video generation and assembly]
 C --> U[Audio and SFX Director]
 U --> Q[Technical checks and Creative QA Director]
 Q --> F[Final Production Manager]
 F --> R[MP4 download and optional storage]
 Q -. operator review and targeted correction .-> M
```

The seven specialist roles are logical agent responsibilities within one orchestrated workflow, not seven deployed microservices.

| Source | Responsibility |
| --- | --- |
| `index.html` | Studio interface, structured schemas, role prompts and orchestration |
| `studio.js` | Archive inspection, settings, model assignments, checkpoints, provider dispatch extensions |
| `cloud.js` | Browser BYOK workflow, asynchronous polling, media download and FFmpeg WASM |
| `api/provider.js` | Stateless provider gateway, text and Gemini adapters |
| `api/_external-media.js` | Additional video and image provider adapters |
| `server.py`, `provider_gateway.py` | Local Python bridge and original hosted/cloud adapters |
| `knoledge-base/knowledge/` | Shared and specialist creative production references |
| `examples/` | Original video assets and reconstructed production records |
| `scripts/build-vercel.mjs` | Public archive and static deployment build |
| `tests/provider.test.js` | Automated provider contract and archive tests |

## 4. Creative strategy and storyboard

The strategy stage generates three to five materially different creative angles with hooks, emotional mechanisms, audience insights, concepts, CTAs and a selection rationale. Scoring represents a creative hypothesis, not measured advertising performance.

The director converts the selected strategy into a contiguous timeline with scene durations, camera direction, character and product continuity, visual action, dialogue where appropriate, sound, transitions and an end card. The media engineer converts the approved blueprint into reference still prompts, shot-level video prompts, generation parameters and fallback instructions. Structured JSON contracts validate required fields and timeline consistency, with a bounded correction path for invalid model responses.

The production reference standard targets a strong first two seconds, photorealistic acting and plausible physics, specific camera placement, consistent identities, deliberate editorial pacing, readable branding and an earned payoff. The current brief has precedence over archive examples. No invented claims, statistics or endorsements are allowed in the creative specification.

## 5. Provider architecture and settings

The Vercel gateway separates catalog/account validation, text, image, video submission, polling and bounded media download. It is a functional adapter pattern rather than a language-level interface named VideoProvider.

| Provider | Implemented candidate routes |
| --- | --- |
| OpenAI | Text / supported vision |
| Anthropic Claude | Text / supported vision |
| Gemini | Text / vision, supported Nano Banana images and Omni video |
| OpenRouter | Routed text / model-dependent vision |
| Grok / xAI | Text / model-dependent vision, supported Imagine image and video |
| Higgsfield | Seedance 2.0 image-to-video adapter |
| HeyGen | HeyGen Video 1 adapter |
| Kling AI | Kling 3.0 image-to-video adapter |

The browser keeps user keys in tab memory, sends them to the same-origin gateway per request and persists only model preferences. Keys must be re-entered after reload. Higgsfield uses KEY_ID:KEY_SECRET; the implemented Kling adapter expects a bearer API key. Some media providers expose an installed adapter list after an account check rather than a comprehensive model catalog.

The expanded routes have mocked contract coverage but have not been validated against paid live accounts. Exact endpoint behavior, model access, billing, response formats, native audio, reference constraints and asset delivery remain provider-dependent. The local Python bridge retains its original providers.

## 6. Job lifecycle and reliability

The application records stage progress, individual video job IDs, provider errors, generated assets and structured handoffs. IndexedDB checkpoints preserve the latest run in the browser. The user can stop or resume, and an ambiguous paid submission requires explicit recovery rather than automatic duplicate generation. Terminal provider failures are surfaced, and the original draft remains available for review where possible.

The Vercel gateway does not own a durable queue or distributed worker. Provider jobs may outlive the browser, and resuming requires valid credentials. Firebase Storage is optional, user-scoped and best-effort; actual persistence is unverified. This is a time-boxed implementation, not a production SLA.

## 7. Video QA

Technical inspection uses FFmpeg/FFprobe (native locally and WASM in the public build) to inspect video stream, duration, dimensions, aspect ratio and audio. The live default is 1080 × 1920, 9:16, 15 seconds and 30 FPS on the native-audio path. Source model resolution may be lower than export resolution. Native clip durations are preserved rather than blindly cutting spoken dialogue.

Creative QA samples actual decoded frames and passes them to a vision-capable model. The production manager receives the evidence and QA report. The workflow checks realism, consistency, brief adherence, hook strength, message clarity and defects, and applies release thresholds. A frame sample cannot verify motion, speech intelligibility or lip-sync; full human playback remains required. Archive inspection does not fabricate QA scores or imply new generation.

## 8. Reviewer workflow

1. Open the [Gallery](https://nomad-iota-one.vercel.app/gallery) or either original MP4 in section 2 without provider keys.
2. Inspect the corresponding completed pipeline, agent prompts, model labels, references, clips and original result.
3. To generate a new campaign, clear the archive, open Settings, connect entitled API credentials and assign compatible text, image and video models. Use vision-capable models for both final review roles.
4. Enter or replace the brief, choose the duration and resolution, run the pipeline, inspect the resulting strategy and storyboard, then review and download the MP4.

See [README.md](README.md) for local setup. See [the master production knowledge base](knoledge-base/knowledge/ads-creatives.md) for the runtime reference material.

## 9. Validation and testing

The candidate build at commit `f8629c7` passed [GitHub Actions](https://github.com/emilalvaroserrano-collab/nomad-static/actions/runs/47742746401). CI runs JavaScript and Python syntax checks, the Node test suite, static build generation and archive asset boundary checks.

Eleven tests cover account model discovery, credential routing and redaction, selected-model text requests, image/video request construction, asynchronous retrieval and bounded downloads, archived duration/model metadata, OpenRouter/Grok vision payloads, HeyGen/Kling submission, Higgsfield reference upload and external media failure/asset-host rejection.

These tests use mocked upstream responses. A successful build is not evidence of live provider inference, full browser playback, Firebase persistence or production deployment.

## 10. Technical decisions and trade-offs

I prioritized an inspectable workflow, existing final video assets, modular provider routing, structured outputs and lightweight technical and creative QA. The static browser/Vercel split avoids a heavyweight application server and keeps large video processing in the client. The trade-off is browser memory pressure, limited concurrency, dependence on provider APIs and lack of a durable cross-device queue.

I did not implement an enterprise credential vault, tenant-level billing, durable distributed orchestration, comprehensive analytics, a standalone production TTS service or every video model in the market. The original private hosted aliases require their worker and are not assumed available on public Vercel.

## 11. AI-assisted development

ChatGPT and AI-assisted coding were used in the design, prompt development, documentation and implementation workflow. The separate required AI_USAGE.md should document the actual tools, approximate AI contribution and developer-reviewed corrections before submission. I do not assign an unsupported percentage or invent a development-time log.

## 12. What I would do next

1. Deliver a compliant 10–15-second cut with verified full playback, technical metadata and creative QA; preserve the 20-second originals as extended examples.
2. Run one complete authorized live campaign for a different brand, validate each intended provider with real credentials and confirm Vercel/Firebase behavior.
3. Add durable job storage and stronger automated browser tests, complete AI_USAGE.md and record the actual active development time.

The challenge's approximately four-hour active-work limit and its 10–15-second deliverable are the evaluation baseline. This report identifies remaining gaps rather than claiming unverified completion.

