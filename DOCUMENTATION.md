# NomadGuard Technical Documentation

This document describes the architecture, workflow, storage model, provider integrations, and operating behavior of NomadGuard Creative Studio.

## Overview

NomadGuard is a TanStack Start application that uses Firebase for account state and provider keys, browser persistence for project drafts, and server functions for API credentials and media operations.

The application has three operating modes:

1. **Demo mode** displays the checked-in NomadGuard strategy, storyboard, narration, QA report, and final video.
2. **Browser mode** keeps projects in local Zustand persistence and allows signed-out image generation.
3. **Account mode** restores projects and integrations through Firebase and saves references, generated images, and projects by Firebase user ID.

## Architecture

```mermaid
flowchart LR
    User[User] --> UI[TanStack UI]
    UI --> Auth[Firebase Authentication]
    UI --> Store[Zustand and local persistence]
    UI --> DB[Firebase Realtime Database]
    UI --> Storage[Firebase Storage]
    UI --> Server[TanStack server functions]
    Server --> Grok[xAI Grok and Imagine]
    Server --> Gemini[Gemini]
    Server --> Higgsfield[Higgsfield]
    Server --> Cartesia[Cartesia]
```

**Text alternative:** The user interacts with the TanStack UI. The UI uses Firebase Authentication, local Zustand persistence, Realtime Database, and Storage. It sends provider operations to TanStack server functions, which can call xAI Grok and Imagine, Gemini, Higgsfield, or Cartesia.

The main source areas are:

- `src/routes`: application pages and route components
- `src/components`: shared shell and studio UI
- `src/lib/nomadguard`: strategy, types, schemas, providers, jobs, and API server functions
- `src/lib/firebase.ts`: Authentication, database, and Storage integration
- `public/demo`: completed advertisement assets
- `public/samples`: gallery sample assets
- `migrations/auth`: authentication database migration

## Application workflow

```mermaid
sequenceDiagram
    actor User
    participant UI as Creative Studio
    participant Firebase
    participant Server
    participant Grok
    participant Media as Media Providers

    User->>UI: Enter brief and options
    User->>Firebase: Sign in if account saving is required
    UI->>Server: Generate strategy and storyboard
    Server->>Grok: Request grok-4.5 planning
    Grok-->>Server: Strategy and storyboard
    Server-->>UI: Validated plan
    UI-->>User: Review and revise storyboard
    User->>Server: Generate stills or preview voice
    Server->>Media: Request image or audio
    Media-->>Server: Generated asset
    Server-->>UI: Asset URL or audio data
    User->>Server: Approve paid video generation
    Server->>Grok: Start Imagine video job
    loop Every 4 seconds
        UI->>Server: Poll provider job
        Server-->>UI: Running, done, or failed
    end
    Grok-->>UI: Finished video URL
    UI->>Firebase: Save project and generated assets
```

**Text alternative:** The user enters a brief and signs in when account saving is required. The UI sends the brief to a server function that asks Grok for a strategy and storyboard. After validation, the user reviews or revises the storyboard and optionally creates stills or a voice preview. The user explicitly approves paid video generation. The UI starts the Imagine job and polls every four seconds until it succeeds or fails. The result is then saved to Firebase for signed-in users.

## Route behavior

| Route | Behavior |
| --- | --- |
| `/` | Stores a draft in session storage until sign-in. Creates a project in Zustand and navigates to the studio. |
| `/studio/$projectId` | Uses checked-in demo data for the demo ID. Loads live projects from the Zustand store and plans missing strategy data. |
| `/projects` | Displays local projects and the completed demo, sorted by creation time. |
| `/images` | Generates a still, stores it in browser state, and uploads it to Firebase for signed-in users. |
| `/gallery` | Displays Firebase sample videos and account-local films. |
| `/settings` | Tests providers and saves or removes integration credentials. |
| `/login` | Supports email/password and Google sign-in. |

## Project data model

Projects are represented by `StudioProject`:

| Field | Type | Purpose |
| --- | --- | --- |
| `id` | string | Client-generated project ID |
| `name` | string | Project title |
| `briefText` | string | Creative brief |
| `duration` | number | 10, 12, or 15 seconds |
| `aspectRatio` | string | 9:16, 16:9, or 1:1 |
| `strategy` | object or null | Generated advertising angles and selected concept |
| `storyboard` | object or null | Title, scenes, narration, and continuity rules |
| `status` | string | Planning, planned, generating, ready, or failed |
| `error` | string or null | User-facing provider or validation error |
| `videoUrl` | string or null | Finished video URL |
| `providerJobId` | string or null | Provider-side video job ID |
| `model` | string or null | Provider model used for planning |
| `qa` | object or null | Creative and technical QA result |
| `referenceUrl` | string or null | Uploaded reference image |
| `createdAt` | string | ISO creation timestamp |
| `updatedAt` | string | ISO update timestamp |

The Zustand store persists projects under `nomadguard-studio`. When Firebase authentication has a current user, project updates are mirrored to:

```text
users/{uid}/projects/{projectId}
```

Generated images are stored under:

```text
users/{uid}/images/{imageId}
```

Reference uploads use:

```text
users/{uid}/references/{timestamp}-{safeFilename}
```

## Strategy and storyboard validation

The strategy schema requires at least three advertising angles and a valid selected angle. The storyboard schema requires a positive duration and at least one scene.

Scene durations must sum to the advertisement duration within a tolerance of 0.051 seconds. Invalid provider responses are rejected before they reach the studio UI.

The studio supports storyboard revision. A revision reruns planning and clears the previous video, provider job ID, and QA result.

## Provider integrations

### xAI Grok

xAI provides:

- `grok-4.5` for strategy and storyboard planning
- `grok-imagine-image-2.0` for still generation
- `grok-imagine-video-1.5` for paid video generation
- Grok voice services, including Ara narration

The server can use `XAI_API_KEY` or a deployment override. Provider calls happen on the server so API credentials are not sent to the browser.

### Gemini

Gemini is reserved for future integration paths. The settings page recognizes Gemini configuration and supports saved keys, but the completed workflow does not require Gemini.

### Higgsfield

Higgsfield supports Kling 3 and Seedance video models. The settings page saves a key and tests the connection. Its key is stored in Firebase for signed-in users or browser storage for anonymous users.

### Cartesia

Cartesia is reserved for text-to-speech integration. The settings page recognizes `sonic-3` and supports saved keys.

### Mac media for Storyboard & Prompts

Open the studio on `http://127.0.0.1:8080` or `http://localhost:8080` on the Mac.
Set the server-only `MEDIA_API_TOKEN` in the app's gitignored `.env` to the Mac API
bearer token. The other Mac settings are listed in `sample.env`. Start the app
with `npm run dev`. FFmpeg and FFprobe must be on PATH.

The winning Part 1 angle and its free OpenCode model produce one validated JSON
storyboard. The Mac Turbo checkpoint `flux2-klein-4b-mflux-q8` renders a
768×1344 reference image. The deployed Mac API registers it as
`flux2-klein-4b`. The same checkpoint serves the standalone Image page and
studio still regeneration. LTX takes that image for
scene 1 and the last decoded frame of the prepared scene 1 clip for scene 2.
The studio displays actual Mac job statuses through SSE and shows percentages
only when the Mac sends them.

The `verify` preset requests two nine-second 576×1024 LTX sources at 16 fps.
The app keeps the Mac job IDs and originals, cuts each source to eight seconds
of footage, and validates the FFmpeg export at 16 seconds in 9:16. Use `trim`
after this validation succeeds on the Mac. The `native` preset requires a real
eight-second source on FFprobe. The Mac compose endpoint concatenates original
job files, and the app's prepared export concatenates the verified cuts.

Individual scene generation uses the finished reference image or scene 1.
Cancellation asks the Mac API to cancel the active job and stops subsequent
stages. The resource panel shows when the Mac releases the GPU. Original files
stay on the Mac media server. Prepared previews and the final playable file are
served from the app's temp directory and can be downloaded from the studio.

## Media and QA behavior

The checked-in demo includes:

- `public/demo/final-ad.mp4`
- `public/demo/narration.mp3`
- `public/demo/strategy.json`
- `public/demo/storyboard.json`
- `public/demo/qa-report.json`
- `public/demo/thumbnail.jpg`
- `public/demo/endcard.png`

The finished file is a 12.04-second 1080-by-1920 MP4. Tests verify media existence and decode behavior against the real MP4 and fixture clips.

Creative QA checks returned frame-level observations and continuity concerns. A provider or media failure must produce a visible error; the application does not fake unavailable provider output.

## Job state flow

Provider work is represented by job states such as:

```text
CREATED
VALIDATING
PLANNING
SELECTING_CONCEPT
STORYBOARDING
GENERATING_REFERENCES
AWAITING_APPROVAL
GENERATING_VIDEO
GENERATING_AUDIO
COMPOSING
TECHNICAL_QA
CREATIVE_QA
REGENERATING
FINALIZED
FAILED
CANCELLED
```

Transitions are constrained by `src/lib/nomadguard/jobs.ts`. Authentication and bad-request failures stop immediately. HTTP 429 and transient 5xx responses use a bounded retry. Credit, quota, and authentication failures are not retried as successful submissions.

Video polling starts once a provider job ID exists. The studio polls every four seconds and stops on success or a provider-reported failure.

## Firebase setup

The app uses the Firebase web configuration in `src/lib/firebase.ts`.

1. Enable Email/Password and Google in Firebase Authentication.
2. Add the deployed and preview domains to Authorized domains.
3. Create a Realtime Database in the appropriate region.
4. Add Storage rules for reference and generated image paths.
5. Add a database rule that requires `auth != null` and restricts writes to `users/{uid}`.
6. Restrict provider integration records to the owning signed-in user.

Example rule intent:

```text
allow read, write: if request.auth != null
                  && request.auth.uid == uid;
```

Firebase failures are surfaced through user-facing permission messages. Unsigned-in projects remain in browser persistence; they are not silently copied to an account.

## Environment setup

Use `sample.env` as the variable checklist.

Do not set `DATABASE_URL` in this application. The platform migration and auth configuration must remain separate from the Firebase-backed user data model.

Set `VITE_AUTH_ENABLED=false` because authentication is implemented by Firebase rather than the platform Better Auth layer.

## Testing

The test scripts cover:

- Strategy and storyboard schemas
- State and job transitions
- Provider retry decisions
- Creative and technical QA
- Finished MP4 decoding
- Browser smoke behavior
- Authentication invariants
- Migration planning

Run the complete package test suite:

```bash
npm test
```

Run NomadGuard tests:

```bash
node --experimental-strip-types --test src/lib/nomadguard/*.test.ts
```

Run static and production checks:

```bash
npm run typecheck
npm run build
```

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Sign-in popup is blocked | Allow popups and confirm the domain is authorized in Firebase |
| Projects or images are refused | Verify user-only Realtime Database and Storage rules |
| Grok planning is unavailable | Test the xAI key in `/settings` and verify the deployment key |
| A video job fails | Check credits, provider status, prompt validity, and retry rules |
| Gemini, Higgsfield, or Cartesia is unavailable | Save the provider key in `/settings` or set its server environment variable |
| Demo media does not load | Confirm `public/demo` assets are included in the build |
| Build succeeds but the app is blank | Run the production preview and browser smoke checks |

## Security notes

- Never commit live API keys.
- Never expose provider credentials through `VITE_` variables.
- Firebase API configuration identifies a web app and is not itself an account secret.
- Provider keys can be user-specific and should remain server-resolved.
- Realtime Database and Storage rules must enforce the authenticated user ID.
- Signed-in account data and browser-local data should not be mixed without explicit migration behavior.
