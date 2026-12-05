import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { execFile } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { z } from "zod";
import {
  VIDEO_MODEL,
  VIDEO_SIZE,
  H3_VIDEO_MODEL,
  continuationRequestSeconds,
  mediaReferenceJobIdSchema,
  mediaStoryboardSchema,
  turboImageApiModel,
  type MediaArtifact,
  type MediaInfo,
  type MediaJob,
  type MediaPreset,
  type MediaRun,
  type MediaStage,
  type MediaStoryboard,
} from "./media-storyboard";
import {
  MediaError,
  jobPath,
  jobTerminal,
  macInfo,
  macJson,
  macPost,
  macRequest,
  mediaConfig,
  uploadMacImage,
  waitForMacJob,
} from "./providers/mac-media.server";
import {
  assertPhospheneIdle,
  cancelPhospheneJob,
  downloadPhospheneVideo,
  getPhospheneInfo,
  startH3Job,
  uploadPhospheneImage,
  waitForH3Job,
} from "./providers/phosphene.server";

const exec = promisify(execFile);
const active = new Set(["running", "cancelling"]);
const stillStages = ["image", "scene_01", "scene_02"] as const;
const stageSchema = z.enum([...stillStages, "final"]);
const assetKind = z.enum(["image", "video", "clip", "film"]);
const portraitFilter =
  `scale=${VIDEO_SIZE.width}:${VIDEO_SIZE.height}:force_original_aspect_ratio=increase,` +
  `crop=${VIDEO_SIZE.width}:${VIDEO_SIZE.height},fps=${VIDEO_SIZE.fps},setsar=1`;
type AssetKind = z.infer<typeof assetKind>;

export const generationRequest = z.object({
  id: z.uuid(),
  stage: stageSchema,
  storyboard: mediaStoryboardSchema,
  reference: z
    .object({
      jobId: mediaReferenceJobIdSchema,
      url: z.string().max(500),
    })
    .optional(),
});

type GenerationInput = z.infer<typeof generationRequest>;
type Running = {
  state: MediaRun;
  signal: AbortController;
  listeners: Set<(state: MediaRun) => void>;
  input: string;
};

const globals = globalThis as typeof globalThis & {
  nomadMediaRuns?: Map<string, Running>;
};
const runs = (globals.nomadMediaRuns ??= new Map<string, Running>());

function publish(run: Running, update: Partial<MediaRun>) {
  run.state = { ...run.state, ...update };
  for (const listener of run.listeners) listener(run.state);
}

export function findMediaRun(id: string): Running {
  const run = runs.get(id);
  if (!run)
    throw new MediaError(
      404,
      "This render session is no longer active on the app server.",
    );
  return run;
}

export function watchMediaRun(id: string): Response {
  const run = findMediaRun(id);
  let dispose = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      const heartbeat = setInterval(
        () => controller.enqueue(encoder.encode(": keepalive\n\n")),
        15_000,
      );
      const listener = (state: MediaRun) => {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify(state)}\n\n`),
        );
        if (!active.has(state.status)) {
          dispose();
          controller.close();
        }
      };
      dispose = () => {
        clearInterval(heartbeat);
        run.listeners.delete(listener);
      };
      run.listeners.add(listener);
      listener(run.state);
    },
    cancel() {
      dispose();
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-store, no-transform",
      "x-accel-buffering": "no",
    },
  });
}

export function cancelMediaRun(id: string): MediaRun {
  const run = findMediaRun(id);
  if (run.state.status === "running") {
    publish(run, { status: "cancelling" });
    run.signal.abort();
  }
  return run.state;
}

function assetProof(kind: AssetKind, id: string) {
  const { token } = mediaConfig();
  return createHmac("sha256", token)
    .update(`nomad-media:${kind}:${id}`)
    .digest("hex");
}

function assetUrl(kind: AssetKind, id: string) {
  return `/api/media/asset/${kind}/${id}?proof=${assetProof(kind, id)}`;
}

function assetFile(kind: "clip" | "film", id: string) {
  return join(tmpdir(), "nomadguard-media", `${id}-${kind}.mp4`);
}

export async function localMediaInfo(): Promise<MediaInfo> {
  const [media, phosphene] = await Promise.all([macInfo(), getPhospheneInfo()]);
  return { ...media, phosphene };
}

export async function generateMacStill(
  prompt: string,
  aspectRatio: string,
  signal: AbortSignal,
) {
  if ([...runs.values()].some((run) => active.has(run.state.status))) {
    throw new MediaError(
      409,
      "The Mac storyboard render is in progress. Generate the still after it finishes.",
    );
  }
  await assertPhospheneIdle(signal);
  const info = await macInfo();
  const model = turboImageApiModel(info.models);
  if (
    !model ||
    info.health.status !== "ok" ||
    info.resources.gpu_max_concurrent_jobs !== 1
  ) {
    throw new MediaError(
      503,
      "The Mac Turbo Q8 model or its single-worker scheduler is unavailable.",
    );
  }
  if (info.resources.gpu_busy || info.resources.queue_len > 0) {
    const active = info.resources.active_job
      ? ` Active job: ${info.resources.active_job}.`
      : "";
    throw new MediaError(
      409,
      `The Mac GPU is busy or queued; no image job was submitted.${active}`,
    );
  }
  const [width, height] =
    aspectRatio === "1:1"
      ? [768, 768]
      : aspectRatio === "16:9"
        ? [1280, 720]
        : [720, 1280];
  signal.throwIfAborted();
  const started = await macPost<MediaJob>("/v1/images/generations", {
    model,
    prompt,
    width,
    height,
    steps: 4,
    output_format: "png",
  });
  const job = await waitForMacJob("image", started.id, () => {}, signal);
  if (job.status.toLowerCase() !== "completed") {
    throw new MediaError(
      502,
      job.error ||
        `Mac image job ${job.id} ended as ${job.status.toLowerCase()}.`,
    );
  }
  return {
    url: assetUrl("image", job.id),
    jobId: job.id,
    elapsedSeconds: job.elapsed_seconds ?? null,
  };
}

export async function downloadMediaAsset(
  request: Request,
  kindParam: string,
  id: string,
) {
  const kind = assetKind.safeParse(kindParam);
  if (!kind.success) throw new MediaError(404, "Unknown media asset.");
  const path = jobPath(kind.data === "image" ? "image" : "video", id);
  const proof = new URL(request.url).searchParams.get("proof") ?? "";
  if (
    !/^[a-f0-9]{64}$/.test(proof) ||
    !timingSafeEqual(Buffer.from(proof), Buffer.from(assetProof(kind.data, id)))
  ) {
    throw new MediaError(403, "The media asset link is invalid.");
  }
  const range = request.headers.get("range");
  if (kind.data === "image" || kind.data === "video") {
    const response = await macRequest(path + "/download", {
      headers: range ? { range } : undefined,
    });
    const headers = new Headers();
    for (const name of [
      "content-type",
      "content-length",
      "content-range",
      "accept-ranges",
    ]) {
      const value = response.headers.get(name);
      if (value) headers.set(name, value);
    }
    headers.set("cache-control", "private, max-age=3600");
    return new Response(response.body, { status: response.status, headers });
  }
  const file = assetFile(kind.data, id);
  const { size } = await stat(file).catch(() => {
    throw new MediaError(404, "The locally prepared MP4 is unavailable.");
  });
  const match = range?.match(/^bytes=(\d*)-(\d*)$/);
  const start = match?.[1]
    ? Number(match[1])
    : match?.[2]
      ? Math.max(0, size - Number(match[2]))
      : 0;
  const end =
    match?.[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  const headers = new Headers({
    "content-type": "video/mp4",
    "cache-control": "private, max-age=3600",
    "accept-ranges": "bytes",
  });
  if (
    range &&
    (!match || (!match[1] && !match[2]) || start >= size || end < start)
  ) {
    headers.set("content-range", `bytes */${size}`);
    return new Response(null, { status: 416, headers });
  }
  headers.set("content-length", String(end - start + 1));
  if (range) headers.set("content-range", `bytes ${start}-${end}/${size}`);
  const body = Readable.toWeb(
    createReadStream(file, { start, end }),
  ) as ReadableStream<Uint8Array>;
  return new Response(body, { status: range ? 206 : 200, headers });
}

async function submitMacJob(
  run: Running,
  kind: "image" | "video",
  path: string,
  data: object,
) {
  run.signal.signal.throwIfAborted();
  const job = await macPost<MediaJob>(path, data);
  jobPath(kind, job.id);
  publish(run, { job, jobIds: [...run.state.jobIds, job.id] });
  const result = await waitForMacJob(
    kind,
    job.id,
    (status) => publish(run, { job: status }),
    run.signal.signal,
  );
  if (result.status.toLowerCase() !== "completed") {
    throw new Error(
      `${job.id} ${result.status.toLowerCase()}${result.error ? ` — ${result.error}` : ""}`,
    );
  }
  return result;
}

function continuousPrompt(board: MediaStoryboard, prompt: string) {
  return `${prompt}\nCharacter: ${board.character_identity}\nEnvironment and style: ${board.visual_style}\nAvoid: ${board.negative_prompt}`;
}

async function generateImage(
  run: Running,
  board: MediaStoryboard,
  directory: string,
  apiModel: string,
): Promise<MediaArtifact> {
  await assertPhospheneIdle(run.signal.signal);
  const job = await submitMacJob(run, "image", "/v1/images/generations", {
    ...board.reference_image,
    model: apiModel,
    prompt: continuousPrompt(board, board.reference_image.prompt),
    idempotency_key: `${run.state.id}-image`,
  });
  const response = await macRequest(jobPath("image", job.id) + "/download");
  if (!response.headers.get("content-type")?.startsWith("image/")) {
    throw new Error(`${job.id} did not return an image file.`);
  }
  const imagePath = join(directory, `${job.id}.png`);
  await writeFile(imagePath, Buffer.from(await response.arrayBuffer()));
  const { stdout } = await exec(
    "ffprobe",
    [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height",
      "-of",
      "json",
      imagePath,
    ],
    { signal: run.signal.signal, timeout: 30_000 },
  );
  const stream = (
    JSON.parse(stdout) as {
      streams?: { width?: number; height?: number }[];
    }
  ).streams?.[0];
  if (
    stream?.width !== board.reference_image.width ||
    stream?.height !== board.reference_image.height
  ) {
    throw new Error(
      `${job.id} produced ${stream?.width ?? "unknown"}×${stream?.height ?? "unknown"}; expected ${board.reference_image.width}×${board.reference_image.height}.`,
    );
  }
  const url = assetUrl("image", job.id);
  return {
    jobId: job.id,
    url,
    sourceUrl: url,
    elapsedSeconds: job.elapsed_seconds ?? null,
    width: stream.width,
    height: stream.height,
  };
}

async function probe(path: string, signal: AbortSignal) {
  const { stdout } = await exec(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "stream=codec_type,width,height,codec_name,pix_fmt,sample_aspect_ratio:format=duration",
      "-of",
      "json",
      path,
    ],
    { signal, timeout: 30_000 },
  );
  const data = JSON.parse(stdout);
  const stream = data.streams?.find(
    (candidate: { codec_type?: string }) => candidate.codec_type === "video",
  );
  const duration = Number(data.format?.duration);
  if (
    !stream ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    stream.width * 16 !== stream.height * 9 ||
    !["1:1", "N/A", undefined].includes(stream.sample_aspect_ratio)
  ) {
    throw new Error("FFprobe found an invalid MP4 or a frame outside 9:16.");
  }
  return {
    duration,
    width: Number(stream.width),
    height: Number(stream.height),
    hasAudio:
      data.streams?.some(
        (candidate: { codec_type?: string }) =>
          candidate.codec_type === "audio",
      ) ?? false,
  };
}

async function lastFrame(
  id: string,
  directory: string,
  signal: AbortSignal,
  kind: "clip" | "film" = "clip",
) {
  const frame = join(directory, "last-frame.png");
  const clip = assetFile(kind, id);
  // The last half-second is bounded in memory. Reverse it to select the actual final decoded frame.
  await exec(
    "ffmpeg",
    [
      "-v",
      "error",
      "-y",
      "-sseof",
      "-0.5",
      "-i",
      clip,
      "-vf",
      "reverse",
      "-frames:v",
      "1",
      "-update",
      "1",
      frame,
    ],
    { signal, timeout: 60_000 },
  );
  return new Blob([new Uint8Array(await readFile(frame))], {
    type: "image/png",
  });
}

function localVideoId() {
  return `cmp_job_${randomUUID().replaceAll("-", "").slice(0, 8)}`;
}

async function generatePhospheneScene(
  run: Running,
  board: MediaStoryboard,
  index: 0 | 1,
  referenceJobId: string,
  directory: string,
): Promise<MediaArtifact> {
  const signal = run.signal.signal;
  const scene = board.segments[index];
  const reference =
    index === 0
      ? await (
          await macRequest(jobPath("image", referenceJobId) + "/download", {
            signal,
          })
        ).blob()
      : await lastFrame(referenceJobId, directory, signal, "film");
  const imagePath = await uploadPhospheneImage(
    reference,
    `${run.state.id}-${scene.id}-reference.png`,
    signal,
  );
  const narration = `Narration: ${scene.narration}${index === 1 ? ` CTA: ${board.cta}` : ""}`;
  const prompt = continuousPrompt(board, `${scene.prompt}\n${narration}`);
  if (prompt.length > 4000) {
    throw new MediaError(
      400,
      `The ${scene.id} Hailuo H3 prompt exceeds Phosphene's 4,000-character limit.`,
    );
  }
  const jobId = await startH3Job({ prompt, imagePath, signal });
  publish(run, {
    job: {
      id: jobId,
      status: "queued",
      provider: "phosphene",
      model: H3_VIDEO_MODEL,
    },
    jobIds: [...run.state.jobIds, jobId],
  });
  const result = await waitForH3Job(
    jobId,
    (job) =>
      publish(run, {
        job: {
          id: jobId,
          status: job.status ?? "running",
          provider: "phosphene",
          model: H3_VIDEO_MODEL,
          elapsed_seconds: job.elapsed_sec ?? null,
        },
      }),
    signal,
  );
  const source = join(directory, `${localVideoId()}-source.mp4`);
  await writeFile(
    source,
    await downloadPhospheneVideo(result.output_path!, signal),
  );
  const measured = await probe(source, signal);
  if (measured.duration < scene.duration_seconds) {
    throw new Error(
      `Hailuo H3 returned ${measured.duration}s; at least ${scene.duration_seconds}s are needed for the 16-second export.`,
    );
  }
  const assetId = localVideoId();
  const sceneFile = assetFile("film", assetId);
  await exec(
    "ffmpeg",
    [
      "-v",
      "error",
      "-y",
      "-i",
      source,
      "-t",
      String(scene.duration_seconds),
      "-map",
      "0:v:0",
      "-map",
      "0:a:0?",
      "-vf",
      portraitFilter,
      "-frames:v",
      String(scene.duration_seconds * VIDEO_SIZE.fps),
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-ac",
      "2",
      "-ar",
      "48000",
      "-movflags",
      "+faststart",
      sceneFile,
    ],
    { signal, timeout: 120_000 },
  );
  const checked = await probe(sceneFile, signal);
  if (Math.abs(checked.duration - scene.duration_seconds) > 0.01)
    throw new Error(`Prepared Hailuo H3 scene measured ${checked.duration}s.`);
  const url = assetUrl("film", assetId);
  return {
    jobId: assetId,
    providerJobId: jobId,
    url,
    sourceUrl: url,
    elapsedSeconds: result.elapsed_sec ?? null,
    ...checked,
    sourceDuration: measured.duration,
    referenceJobId,
    hasAudio: checked.hasAudio,
  };
}

async function generateScene(
  run: Running,
  board: MediaStoryboard,
  index: 0 | 1,
  referenceJobId: string,
  directory: string,
  preset: Exclude<MediaPreset, "disabled">,
): Promise<MediaArtifact> {
  const signal = run.signal.signal;
  const scene = board.segments[index];
  await assertPhospheneIdle(signal);
  if (scene.model === H3_VIDEO_MODEL) {
    return generatePhospheneScene(run, board, index, referenceJobId, directory);
  }
  const clipIds: string[] = [];
  const clipFacts: Awaited<ReturnType<typeof probe>>[] = [];
  const elapsed: number[] = [];
  let totalDuration = 0;
  let firstReferenceAssetId = "";
  let referenceId = referenceJobId;
  let referenceKind: "image" | "clip" | "film" = index === 0 ? "image" : "film";
  const maxClipCount = 4;

  while (totalDuration < scene.duration_seconds - 0.001) {
    const continuation = clipIds.length > 0;
    if (continuation && preset === "native") {
      throw new Error(
        `The native 8-second request measured ${totalDuration.toFixed(3)}s. Native 8-second output is not supported; keep the multi-clip verification preset.`,
      );
    }
    if (clipIds.length >= maxClipCount) {
      throw new Error(
        `The Mac model produced ${totalDuration.toFixed(3)}s across ${maxClipCount} clips; ${scene.duration_seconds}s are required.`,
      );
    }
    const reference =
      referenceKind === "image"
        ? await (
            await macRequest(jobPath("image", referenceId) + "/download")
          ).blob()
        : await lastFrame(referenceId, directory, signal, referenceKind);
    const referenceAssetId = await uploadMacImage(
      reference,
      `${run.state.id}-${scene.id}-${clipIds.length}-reference.png`,
    );
    if (!firstReferenceAssetId) firstReferenceAssetId = referenceAssetId;
    const narration = continuation
      ? "Continue the same shot from the provided final frame. Complete only the remaining movement; do not restart the action or add new narration."
      : `Narration: ${scene.narration}${index === 1 ? ` CTA: ${board.cta}` : ""}`;
    const requestedSeconds = continuation
      ? (continuationRequestSeconds(scene.duration_seconds, totalDuration) ??
        scene.duration_seconds)
      : preset === "native"
        ? scene.duration_seconds
        : scene.duration_seconds + 1;
    const prompt = continuousPrompt(
      board,
      `${scene.prompt}\n${narration}${continuation ? "\nPreserve the exact character, wardrobe, environment, lens, lighting, motion direction and visual style." : ""}`,
    );
    if (prompt.length > 4000) {
      throw new MediaError(
        400,
        `The ${scene.id} video prompt exceeds the Mac API's 4,000-character limit.`,
      );
    }
    const job = await submitMacJob(run, "video", "/v1/videos/generations", {
      ...VIDEO_SIZE,
      model: scene.model,
      prompt,
      mode: "image-to-video",
      reference_asset_id: referenceAssetId,
      duration_seconds: requestedSeconds,
      quality: "draft",
      idempotency_key: `${run.state.id}-${scene.id}-${clipIds.length}`,
    });
    const source = join(directory, `${job.id}.mp4`);
    await writeFile(
      source,
      Buffer.from(
        await (
          await macRequest(jobPath("video", job.id) + "/download")
        ).arrayBuffer(),
      ),
    );
    const measured = await probe(source, signal);
    if (
      preset === "native" &&
      Math.abs(measured.duration - scene.duration_seconds) > 0.01
    ) {
      throw new Error(
        `The native eight-second request measured ${measured.duration}s. Use the verified trim preset.`,
      );
    }
    if (measured.duration <= 0)
      throw new Error(`${job.id} returned an empty video.`);
    const clip = assetFile("clip", job.id);
    await exec(
      "ffmpeg",
      [
        "-v",
        "error",
        "-y",
        "-i",
        source,
        "-map",
        "0:v:0",
        "-map",
        "0:a:0?",
        "-vf",
        portraitFilter,
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-ac",
        "2",
        "-ar",
        "48000",
        "-movflags",
        "+faststart",
        clip,
      ],
      { signal, timeout: 120_000 },
    );
    const checked = await probe(clip, signal);
    if (checked.duration <= 0)
      throw new Error(`${job.id} could not be normalized.`);
    clipIds.push(job.id);
    clipFacts.push(checked);
    if (typeof job.elapsed_seconds === "number")
      elapsed.push(job.elapsed_seconds);
    totalDuration += checked.duration;
    referenceId = job.id;
    referenceKind = "clip";
  }

  if (preset === "native" && clipIds.length !== 1) {
    throw new Error(
      "The native preset requires one verified eight-second source clip.",
    );
  }
  if (clipFacts.some((item) => item.hasAudio !== clipFacts[0]?.hasAudio)) {
    throw new Error(
      "Generated continuation clips disagree about audio streams; refusing to discard or fabricate narration.",
    );
  }
  const concatList = join(directory, `${scene.id}-clips.txt`);
  await writeFile(
    concatList,
    clipIds.map((id) => `file '${assetFile("clip", id)}'`).join("\n"),
  );
  const finalJobId = clipIds.at(-1)!;
  const sceneFile = assetFile("film", finalJobId);
  await exec(
    "ffmpeg",
    [
      "-v",
      "error",
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      concatList,
      "-t",
      String(scene.duration_seconds),
      "-vf",
      portraitFilter,
      "-frames:v",
      String(scene.duration_seconds * VIDEO_SIZE.fps),
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-movflags",
      "+faststart",
      sceneFile,
    ],
    { signal, timeout: 120_000 },
  );
  const checked = await probe(sceneFile, signal);
  if (Math.abs(checked.duration - scene.duration_seconds) > 0.01) {
    throw new Error(`Prepared scene measured ${checked.duration}s.`);
  }
  return {
    jobId: finalJobId,
    url: assetUrl("film", finalJobId),
    sourceUrl: assetUrl("video", clipIds[0]!),
    elapsedSeconds:
      elapsed.length === clipIds.length
        ? elapsed.reduce((sum, value) => sum + value, 0)
        : null,
    ...checked,
    sourceDuration: totalDuration,
    referenceJobId,
    referenceAssetId: firstReferenceAssetId,
    clipJobIds: clipIds,
    hasAudio: checked.hasAudio,
  };
}

async function composeFilm(
  run: Running,
  directory: string,
  scenes: MediaArtifact[],
  previousComposition?: MediaJob,
) {
  const signal = run.signal.signal;
  if (new Set(scenes.map((scene) => scene.hasAudio)).size > 1) {
    throw new Error(
      "The generated scenes disagree about audio streams; refusing to discard or fabricate narration.",
    );
  }
  const usesPhosphene = scenes.some((scene) => scene.providerJobId);
  const clipIds = scenes.flatMap((scene) => scene.clipJobIds ?? [scene.jobId]);
  const output = join(directory, "final.mp4");
  let job: MediaJob | null = null;
  let sourceDuration = scenes.reduce(
    (sum, scene) => sum + (scene.sourceDuration ?? scene.duration ?? 0),
    0,
  );
  if (!usesPhosphene) {
    job =
      previousComposition ??
      (await submitMacJob(run, "video", "/v1/videos/compose", {
        segment_asset_ids: clipIds,
        output_name: "nomadguard-final.mp4",
      }));
    const source = join(directory, "composition.mp4");
    await writeFile(
      source,
      Buffer.from(
        await (
          await macRequest(jobPath("video", job.id) + "/download")
        ).arrayBuffer(),
      ),
    );
    sourceDuration = (await probe(source, signal)).duration;
  }
  const outputId = job?.id ?? localVideoId();
  const list = join(directory, "segments.txt");
  // The API concatenates the original sources. The export joins two prepared cuts
  // so the handoff frame is exactly at the eight-second boundary.
  await writeFile(
    list,
    scenes.map(({ jobId }) => `file '${assetFile("film", jobId)}'`).join("\n"),
  );
  await exec(
    "ffmpeg",
    [
      "-v",
      "error",
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      list,
      "-c",
      "copy",
      "-movflags",
      "+faststart",
      output,
    ],
    { signal, timeout: 120_000 },
  );
  const checked = await probe(output, signal);
  if (Math.abs(checked.duration - 16) > 0.01)
    throw new Error(`Composed film measured ${checked.duration}s.`);
  await exec(
    "ffmpeg",
    [
      "-v",
      "error",
      "-xerror",
      "-i",
      output,
      "-map",
      "0:v:0",
      "-f",
      "null",
      "-",
    ],
    { signal, timeout: 120_000 },
  );
  await rename(output, assetFile("film", outputId));
  const url = assetUrl("film", outputId);
  return {
    jobId: outputId,
    url,
    sourceUrl: job ? assetUrl("video", job.id) : url,
    elapsedSeconds: job?.elapsed_seconds ?? null,
    ...checked,
    sourceDuration,
    hasAudio: scenes.every((scene) => scene.hasAudio),
    clipJobIds: clipIds,
  };
}

export function retryMediaExport(id: string): MediaRun {
  const run = findMediaRun(id);
  const { scene_01, scene_02 } = run.state.artifacts;
  if (
    run.state.status !== "failed" ||
    run.state.stage !== "final" ||
    !scene_01 ||
    !scene_02
  ) {
    throw new MediaError(
      409,
      "Two completed scenes and a failed export are required to retry.",
    );
  }
  if ([...runs.values()].some((other) => active.has(other.state.status))) {
    throw new MediaError(409, "A Mac render is already in progress.");
  }
  const job = run.state.job;
  const previous =
    job?.id.startsWith("cmp_job_") && job.status.toLowerCase() === "completed"
      ? job
      : undefined;
  run.signal = new AbortController();
  publish(run, { status: "running", error: null });
  const directory = join(tmpdir(), "nomadguard-media", id);
  void (async () => {
    try {
      const final = await composeFilm(
        run,
        directory,
        [scene_01, scene_02],
        previous,
      );
      run.signal.signal.throwIfAborted();
      publish(run, {
        status: "complete",
        artifacts: { ...run.state.artifacts, final },
      });
    } catch (error) {
      publish(run, {
        status: run.signal.signal.aborted ? "cancelled" : "failed",
        error: run.signal.signal.aborted
          ? null
          : error instanceof Error
            ? error.message
            : "Export retry failed.",
      });
    }
  })();
  return run.state;
}

async function confirmCancellation(run: Running, job: MediaJob) {
  if (job.provider === "phosphene") return cancelPhospheneJob(job.id);
  const kind = job.id.startsWith("img_") ? "image" : "video";
  await macPost(`/v1/jobs/${job.id}/cancel`).catch((error: unknown) => {
    // The upstream job may have reached a terminal state between the abort and this request.
    if (!(error instanceof MediaError && error.status === 400)) throw error;
  });
  const deadline = Date.now() + 30 * 60_000;
  while (Date.now() < deadline) {
    const [detail, resources] = await Promise.all([
      macJson<MediaJob>(jobPath(kind, job.id)),
      macJson<MediaInfo["resources"]>("/v1/system/resources"),
    ]);
    publish(run, { job: detail });
    if (jobTerminal(detail.status) && resources.active_job !== job.id) {
      return detail.status.toLowerCase() === "cancelled"
        ? null
        : `The Mac job ended as ${detail.status.toLowerCase()} after cancellation. The app stopped the remaining stages.`;
    }
    await delay(2500);
  }
  throw new Error(`The Mac did not confirm that ${job.id} stopped.`);
}

async function produce(run: Running, input: GenerationInput) {
  try {
    const info = await macInfo();
    if (
      info.health.status !== "ok" ||
      info.resources.gpu_max_concurrent_jobs !== 1
    ) {
      throw new MediaError(
        503,
        "The Mac API must be healthy and configured for exactly one GPU worker.",
      );
    }
    const requiresImage = input.stage === "image" || input.stage === "final";
    const requiresVideo = input.stage !== "image";
    const board = input.storyboard;
    const requestedScenes =
      input.stage === "scene_01"
        ? [board.segments[0]]
        : input.stage === "scene_02"
          ? [board.segments[1]]
          : input.stage === "final"
            ? board.segments
            : [];
    const needsLtx = requestedScenes.some(
      (scene) => scene.model === VIDEO_MODEL,
    );
    const needsH3 = requestedScenes.some(
      (scene) => scene.model === H3_VIDEO_MODEL,
    );
    const imageModel = turboImageApiModel(info.models);
    const available = (id: string) =>
      info.models.some((model) => model.id === id && model.available);
    if (requiresImage && !imageModel) {
      throw new MediaError(503, "A required Mac model is unavailable.");
    }
    if (
      requiresVideo &&
      (info.resources.gpu_busy || info.resources.queue_len > 0)
    ) {
      throw new MediaError(
        409,
        "The Mac GPU is busy or queued; no video job was submitted.",
      );
    }
    if (needsLtx && !available(VIDEO_MODEL)) {
      throw new MediaError(503, "The Mac LTX video model is unavailable.");
    }
    if (needsLtx && info.preset === "disabled") {
      throw new MediaError(
        409,
        "The portrait preset is disabled pending a verified Mac duration and aspect ratio.",
      );
    }
    if (needsH3) {
      const phosphene = await getPhospheneInfo();
      if (!phosphene.configured || !phosphene.available) {
        throw new MediaError(
          503,
          phosphene.error ?? "Hailuo H3 is unavailable in Phosphene.",
        );
      }
      if (phosphene.gpu_busy || phosphene.queue_len > 0) {
        throw new MediaError(
          409,
          "The Phosphene GPU is busy or queued; no Hailuo H3 job was submitted.",
        );
      }
    }
    const renderPreset: Exclude<MediaPreset, "disabled"> =
      info.preset === "disabled" ? "verify" : info.preset;
    const directory = join(tmpdir(), "nomadguard-media", run.state.id);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const record = (stage: MediaStage, artifact: MediaArtifact) =>
      publish(run, {
        artifacts: { ...run.state.artifacts, [stage]: artifact },
      });
    const stage = (next: MediaStage) =>
      publish(run, { stage: next, job: null });
    if (requiresImage && imageModel) {
      stage("image");
      record("image", await generateImage(run, board, directory, imageModel));
    }
    if (input.stage === "scene_01" || input.stage === "final") {
      stage("scene_01");
      const imageId =
        run.state.artifacts.image?.jobId ?? input.reference?.jobId;
      if (!imageId)
        throw new MediaError(
          409,
          "Generate the reference image before scene 1.",
        );
      record(
        "scene_01",
        await generateScene(run, board, 0, imageId, directory, renderPreset),
      );
    }
    if (input.stage === "scene_02" || input.stage === "final") {
      stage("scene_02");
      const sceneId =
        run.state.artifacts.scene_01?.jobId ?? input.reference?.jobId;
      if (!sceneId)
        throw new MediaError(409, "Generate scene 1 before scene 2.");
      record(
        "scene_02",
        await generateScene(run, board, 1, sceneId, directory, renderPreset),
      );
    }
    if (input.stage === "final") {
      stage("final");
      record(
        "final",
        await composeFilm(run, directory, [
          run.state.artifacts.scene_01!,
          run.state.artifacts.scene_02!,
        ]),
      );
    }
    run.signal.signal.throwIfAborted();
    publish(run, { status: "complete" });
  } catch (error) {
    const job = run.state.job;
    let cancellationError: string | null = null;
    let cancelled = run.signal.signal.aborted;
    const h3Terminal =
      job?.provider === "phosphene" &&
      ["done", "failed", "cancelled", "stopped", "error"].includes(
        job.status.toLowerCase(),
      );
    if (
      job?.provider === "phosphene" &&
      ["done", "failed", "error"].includes(job.status.toLowerCase()) &&
      cancelled
    ) {
      cancelled = false;
      cancellationError = `Phosphene job ${job.id} ended as ${job.status.toLowerCase()} before cancellation was confirmed.`;
    }
    if (job && !(h3Terminal || jobTerminal(job.status)) && cancelled) {
      try {
        cancellationError = await confirmCancellation(run, job);
      } catch (cause) {
        cancelled = false;
        cancellationError =
          cause instanceof Error
            ? cause.message
            : "Cancellation could not be confirmed.";
      }
    }
    publish(run, {
      status: cancelled ? "cancelled" : "failed",
      error:
        cancellationError ??
        (cancelled
          ? null
          : error instanceof Error
            ? error.message
            : "Mac media generation failed."),
    });
  } finally {
    const expiry = setTimeout(
      () => runs.delete(run.state.id),
      24 * 60 * 60_000,
    );
    expiry.unref?.();
  }
}

export function startMediaRun(input: GenerationInput): MediaRun {
  const key = JSON.stringify(input);
  const existing = runs.get(input.id);
  if (existing) {
    if (existing.input !== key)
      throw new MediaError(
        409,
        "A different request already uses this render ID.",
      );
    return existing.state;
  }
  if (input.stage === "scene_01" || input.stage === "scene_02") {
    const kind = input.stage === "scene_01" ? "image" : "film";
    if (
      !input.reference ||
      input.reference.url !== assetUrl(kind, input.reference.jobId)
    ) {
      throw new MediaError(
        409,
        `Generate ${kind === "image" ? "the reference image" : "scene 1"} first.`,
      );
    }
  }
  if ([...runs.values()].some((run) => active.has(run.state.status))) {
    throw new MediaError(409, "A Mac render is already in progress.");
  }
  const run: Running = {
    state: {
      id: input.id,
      stage: input.stage,
      status: "running",
      job: null,
      jobIds: [],
      artifacts: {},
      error: null,
    },
    signal: new AbortController(),
    listeners: new Set(),
    input: key,
  };
  runs.set(input.id, run);
  void produce(run, input);
  return run.state;
}
