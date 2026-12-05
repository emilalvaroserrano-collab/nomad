import { useEffect, useRef, useState } from "react";
import {
  IMAGE_MODEL,
  VIDEO_MODEL,
  H3_VIDEO_MODEL,
  mediaStoryboardSchema,
  turboImageApiModel,
  type MediaInfo,
  type MediaRun,
  type MediaStage,
  type MediaStoryboard,
} from "@/lib/nomadguard/media-storyboard";
import { useStudio } from "@/lib/nomadguard/store";

const stages: Record<MediaStage, string> = {
  image: "Reference image",
  scene_01: "Scene 1",
  scene_02: "Scene 2",
  final: "Final video",
};

const buttonClass =
  "rounded-full bg-navy px-4 py-2 text-sm text-on-navy disabled:opacity-50";
const secondaryClass =
  "rounded-full border border-line px-4 py-2 text-sm disabled:opacity-50";
const fieldClass =
  "mt-1 w-full rounded-card border border-line bg-paper p-2.5 text-sm";

async function mediaJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/media/${path}`, {
    ...init,
    cache: "no-store",
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(
      result.error ?? `Media request returned HTTP ${response.status}.`,
    );
  return result;
}

type Props = {
  projectId: string;
  selectedConcept: string;
  onRequestStoryboard?: () => void;
};

export function MediaStoryboardPanel({
  projectId,
  selectedConcept,
  onRequestStoryboard,
}: Props) {
  const project = useStudio((state) => state.projects[projectId]);
  const patch = useStudio((state) => state.patch);
  const [info, setInfo] = useState<MediaInfo | null>(null);
  const [infoError, setInfoError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState<MediaRun | null>(null);
  const [starting, setStarting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const startLock = useRef(false);
  const board = project?.mediaStoryboard;
  const runId = project?.mediaRunId;

  useEffect(() => {
    let stopped = false;
    let refreshing = false;
    async function refresh() {
      if (refreshing) return;
      refreshing = true;
      try {
        const next = await mediaJson<MediaInfo>("info", {
          signal: AbortSignal.timeout(10_000),
        });
        if (stopped) return;
        setInfo(next);
        setInfoError(null);
      } catch (cause) {
        if (stopped) return;
        setInfo(null);
        setInfoError(
          cause instanceof Error
            ? cause.message
            : "Mac resources are unavailable.",
        );
      } finally {
        refreshing = false;
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 4000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!runId) return;
    const id = runId;
    const events = new EventSource(`/api/media/runs/${id}/events`);
    let stopped = false;
    let poller: number | undefined;

    function receive(next: MediaRun) {
      if (stopped) return;
      setRun(next);
      const current = useStudio.getState().projects[projectId];
      if (!current || current.mediaRunId !== id) return;
      const jobIds = [
        ...new Set([...(current.mediaJobIds ?? []), ...next.jobIds]),
      ];
      if (next.status === "running" || next.status === "cancelling") {
        if (jobIds.length !== (current.mediaJobIds?.length ?? 0))
          patch(projectId, { mediaJobIds: jobIds });
        return;
      }
      const artifacts = { ...current.mediaArtifacts };
      const generatedVisual = Boolean(
        next.artifacts.image ||
        next.artifacts.scene_01 ||
        next.artifacts.scene_02,
      );
      if (next.artifacts.image) {
        delete artifacts.scene_01;
        delete artifacts.scene_02;
        delete artifacts.final;
      } else if (next.artifacts.scene_01) {
        delete artifacts.scene_02;
        delete artifacts.final;
      } else if (next.artifacts.scene_02) {
        delete artifacts.final;
      }
      Object.assign(artifacts, next.artifacts);
      const final = artifacts.final;
      const videoUrl =
        final?.url ?? (generatedVisual ? null : current.videoUrl);
      patch(projectId, {
        mediaArtifacts: artifacts,
        mediaJobIds: jobIds,
        mediaRunId: null,
        mediaExportRetryId:
          next.status === "failed" &&
          next.stage === "final" &&
          artifacts.scene_01 &&
          artifacts.scene_02
            ? next.id
            : null,
        videoUrl,
        providerJobId:
          final?.jobId ?? (generatedVisual ? null : current.providerJobId),
        qa: generatedVisual ? null : current.qa,
        status:
          next.status === "failed" ? "failed" : videoUrl ? "ready" : "planned",
        error: next.error,
      });
    }

    events.onmessage = (event) => receive(JSON.parse(event.data) as MediaRun);
    events.onerror = () => {
      if (stopped || poller !== undefined) return;
      async function poll() {
        try {
          const result = await fetch(`/api/media/runs/${id}`, {
            cache: "no-store",
            signal: AbortSignal.timeout(10_000),
          });
          if (stopped) return;
          if (result.ok) receive((await result.json()) as MediaRun);
          else if (result.status === 404) {
            patch(projectId, {
              mediaRunId: null,
              status: "failed",
              error:
                "The app server lost the render session. Completed Mac outputs and job IDs remain on the Mac.",
            });
          }
        } catch {
          // EventSource reconnects automatically; the next poll will also retry.
        }
      }
      poller = window.setInterval(() => void poll(), 4000);
      void poll();
    };
    return () => {
      stopped = true;
      events.close();
      window.clearInterval(poller);
    };
  }, [projectId, patch, runId]);

  const artifacts = {
    ...project?.mediaArtifacts,
    ...(runId ? run?.artifacts : {}),
  };
  const busy = Boolean(runId || starting);
  const imageAvailable = Boolean(info && turboImageApiModel(info.models));
  const ltxAvailable = info?.models.some(
    (model) =>
      model.type === "video" && model.id === VIDEO_MODEL && model.available,
  );
  const h3Available = info?.phosphene?.available === true;
  const selectedH3 = board?.segments[0].model === H3_VIDEO_MODEL;
  const videoAvailable = selectedH3 ? h3Available : Boolean(ltxAvailable);
  const phospheneBusy = Boolean(
    info?.phosphene?.gpu_busy || (info?.phosphene?.queue_len ?? 0) > 0,
  );
  const mediaReady =
    info?.health.status === "ok" &&
    info.resources.gpu_max_concurrent_jobs === 1 &&
    !info.resources.gpu_busy &&
    info.resources.queue_len === 0 &&
    !phospheneBusy;
  const videoReady =
    mediaReady && videoAvailable && (selectedH3 || info.preset !== "disabled");

  function saveBoard(next: MediaStoryboard) {
    patch(projectId, { mediaStoryboard: next });
  }

  async function generate(stage: MediaStage) {
    if (!board || busy || startLock.current) return;
    const valid = mediaStoryboardSchema.safeParse(board);
    if (!valid.success) {
      setError(
        valid.error.issues
          .map(
            (issue) =>
              `${issue.path.join(".") || "Storyboard"} ${issue.message}`,
          )
          .join(" · "),
      );
      return;
    }
    startLock.current = true;
    setError(null);
    setRun(null);
    setStarting(true);
    try {
      const reference =
        stage === "scene_01"
          ? artifacts.image
          : stage === "scene_02"
            ? artifacts.scene_01
            : undefined;
      const next = await mediaJson<MediaRun>("runs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: crypto.randomUUID(),
          stage,
          storyboard: valid.data,
          ...(reference
            ? { reference: { jobId: reference.jobId, url: reference.url } }
            : {}),
        }),
      });
      setRun(next);
      patch(projectId, {
        mediaRunId: next.id,
        status: "generating",
        error: null,
      });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The Mac render could not start.",
      );
    } finally {
      startLock.current = false;
      setStarting(false);
    }
  }

  async function retryExport() {
    const retryId = project?.mediaExportRetryId;
    if (!retryId || busy || startLock.current) return;
    startLock.current = true;
    setStarting(true);
    setError(null);
    try {
      const next = await mediaJson<MediaRun>(`runs/${retryId}/retry-export`, {
        method: "POST",
      });
      setRun(next);
      patch(projectId, {
        mediaRunId: next.id,
        status: "generating",
        error: null,
      });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The export could not be retried.",
      );
    } finally {
      startLock.current = false;
      setStarting(false);
    }
  }

  async function cancel() {
    if (!runId || cancelling) return;
    setCancelling(true);
    setError(null);
    try {
      setRun(
        await mediaJson<MediaRun>(`runs/${runId}/cancel`, { method: "POST" }),
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The cancel request could not be sent.",
      );
    } finally {
      setCancelling(false);
    }
  }

  return (
    <section
      aria-labelledby="media-storyboard-title"
      className="space-y-4 rounded-card border border-line bg-paper p-4 sm:p-5"
    >
      <div>
        <h2
          id="media-storyboard-title"
          className="text-lg font-semibold text-ink"
        >
          Storyboard &amp; Prompts
        </h2>
        <p className="mt-1 text-sm text-muted">
          Selected concept · {selectedConcept}
        </p>
      </div>
      {info && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-card border border-line bg-mist p-3 text-xs text-muted">
          <span>
            {info.health.server} · {info.health.status}
          </span>
          <span>
            GPU {info.resources.gpu_busy ? "busy" : "idle"} ·{" "}
            {info.resources.gpu_max_concurrent_jobs} worker
          </span>
          <span>{info.resources.queue_len} queued</span>
          <span>
            {info.resources.free_percent}% memory free ·{" "}
            {info.resources.pressure_level}
          </span>
        </div>
      )}
      {info?.phosphene && (
        <p className="text-xs text-muted">
          Hailuo H3 via Phosphene ·{" "}
          {info.phosphene.available
            ? info.phosphene.gpu_busy || info.phosphene.queue_len > 0
              ? "GPU busy"
              : "available"
            : info.phosphene.error}
        </p>
      )}
      {infoError && (
        <p role="status" className="text-sm text-muted">
          {infoError}
        </p>
      )}
      {(error || project?.error) && (
        <p role="alert" className="text-sm text-ink">
          {error || project?.error}
        </p>
      )}
      {!board &&
        (project?.status === "planning" ? (
          <p role="status" className="text-sm text-muted">
            Generating the two-scene storyboard with the selected free model.
          </p>
        ) : (
          <button
            type="button"
            className={buttonClass}
            onClick={onRequestStoryboard}
          >
            Generate storyboard
          </button>
        ))}
      {board && (
        <>
          <div className="space-y-2 text-sm">
            <p className="font-medium text-ink">{board.title} · 16s · 9:16</p>
            <p className="text-muted">
              <strong>Character identity</strong> · {board.character_identity}
            </p>
            <p className="text-muted">
              <strong>Environment and style</strong> · {board.visual_style}
            </p>
          </div>
          <div className="space-y-3 rounded-card border border-line bg-mist p-3">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_9rem]">
              <div className="space-y-3">
                <label className="block text-sm font-medium">
                  Reference image prompt
                  <textarea
                    className={fieldClass}
                    rows={4}
                    value={board.reference_image.prompt}
                    maxLength={2000}
                    disabled={busy}
                    onChange={(event) =>
                      saveBoard({
                        ...board,
                        reference_image: {
                          ...board.reference_image,
                          prompt: event.target.value,
                        },
                      })
                    }
                  />
                </label>
                <label className="block text-sm font-medium">
                  Image generation model
                  <select
                    className={fieldClass}
                    value={IMAGE_MODEL}
                    disabled={busy}
                    onChange={() =>
                      saveBoard({
                        ...board,
                        reference_image: {
                          ...board.reference_image,
                          model: IMAGE_MODEL,
                        },
                      })
                    }
                  >
                    <option value={IMAGE_MODEL}>
                      {IMAGE_MODEL}
                      {imageAvailable ? "" : " · unavailable"}
                    </option>
                  </select>
                </label>
                <button
                  type="button"
                  className={secondaryClass}
                  disabled={busy || !mediaReady || !imageAvailable}
                  onClick={() => void generate("image")}
                >
                  {artifacts.image ? "Regenerate image" : "Generate image"}
                </button>
              </div>
              {artifacts.image && (
                <figure>
                  <img
                    className="max-h-64 w-auto rounded-card border border-line object-contain"
                    alt="Generated reference image"
                    src={artifacts.image.url}
                  />
                  <figcaption className="mt-1 break-all text-xs text-muted">
                    {artifacts.image.jobId}
                  </figcaption>
                </figure>
              )}
            </div>
          </div>
          <label className="block text-sm font-medium">
            Video generation model
            <select
              className={fieldClass}
              value={board.segments[0].model}
              disabled={busy}
              onChange={(event) => {
                const model =
                  event.target.value === H3_VIDEO_MODEL
                    ? H3_VIDEO_MODEL
                    : VIDEO_MODEL;
                saveBoard({
                  ...board,
                  segments: [
                    { ...board.segments[0], model },
                    { ...board.segments[1], model },
                  ],
                });
              }}
            >
              <option value={VIDEO_MODEL}>
                {VIDEO_MODEL}
                {ltxAvailable ? "" : " · unavailable"}
              </option>
              <option
                value={H3_VIDEO_MODEL}
                disabled={!h3Available}
                title={info?.phosphene?.error ?? undefined}
              >
                Hailuo H3 · Phosphene (10s render, trim to 8s)
                {h3Available ? "" : " · unavailable"}
              </option>
            </select>
          </label>
          <div className="grid gap-3 md:grid-cols-2">
            {board.segments.map((scene, index) => {
              const asset = artifacts[scene.id];
              return (
                <article
                  className="space-y-3 rounded-card border border-line bg-mist p-3"
                  key={scene.id}
                >
                  <p className="text-sm font-medium text-ink">
                    Scene {index + 1} · {scene.start}–{scene.end}s
                  </p>
                  <label className="block text-sm font-medium">
                    Scene {index + 1} video prompt
                    <textarea
                      className={fieldClass}
                      rows={5}
                      value={scene.prompt}
                      maxLength={2000}
                      disabled={busy}
                      onChange={(event) =>
                        saveBoard({
                          ...board,
                          segments:
                            index === 0
                              ? [
                                  {
                                    ...board.segments[0],
                                    prompt: event.target.value,
                                  },
                                  board.segments[1],
                                ]
                              : [
                                  board.segments[0],
                                  {
                                    ...board.segments[1],
                                    prompt: event.target.value,
                                  },
                                ],
                        })
                      }
                    />
                  </label>
                  <p className="text-xs text-muted">
                    Narration · {scene.narration}
                  </p>
                  <p className="text-xs text-muted">
                    Reference ·{" "}
                    {index === 0 ? "Generated image" : "Last frame of scene 1"}
                  </p>
                  <button
                    type="button"
                    className={secondaryClass}
                    disabled={
                      busy ||
                      !videoReady ||
                      !(index === 0 ? artifacts.image : artifacts.scene_01)
                    }
                    onClick={() => void generate(scene.id)}
                  >
                    {asset ? "Regenerate" : "Generate"} scene {index + 1}
                  </button>
                  {asset && (
                    <>
                      <video
                        src={asset.url}
                        controls
                        playsInline
                        preload="metadata"
                        className="mx-auto max-h-64 max-w-full rounded-card"
                        aria-label={`Scene ${index + 1} preview`}
                      />
                      <p className="break-all text-xs text-muted">
                        {asset.providerJobId
                          ? `Hailuo H3 job ${asset.providerJobId} · `
                          : ""}
                        {asset.jobId} · {asset.duration}s
                        {asset.elapsedSeconds !== null
                          ? ` · ${asset.elapsedSeconds}s generation`
                          : ""}
                        {asset.clipJobIds && asset.clipJobIds.length > 1
                          ? ` · source clips ${asset.clipJobIds.join(", ")}`
                          : ""}
                      </p>
                    </>
                  )}
                </article>
              );
            })}
          </div>
          <label className="block text-sm font-medium">
            Negative prompt
            <textarea
              className={fieldClass}
              rows={2}
              value={board.negative_prompt}
              maxLength={2000}
              disabled={busy}
              onChange={(event) =>
                saveBoard({ ...board, negative_prompt: event.target.value })
              }
            />
          </label>
          <p className="text-sm text-muted">
            <strong>CTA</strong> · {board.cta}
          </p>
          {info?.preset === "disabled" && (
            <p className="text-sm text-muted">
              Video generation is waiting for a verified Mac portrait preset.
            </p>
          )}
          {info?.preset === "verify" && (
            <p className="text-sm text-muted">
              Validation mode · request native 8-second clips first; if their
              measured duration is short, continue from the last frame and
              compose measured clips to exactly 8 seconds.
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={buttonClass}
              disabled={busy || !videoReady || !imageAvailable}
              onClick={() => void generate("final")}
            >
              {info?.preset === "verify"
                ? "Validate complete video"
                : artifacts.final
                  ? "Regenerate complete video"
                  : "Generate complete video"}
            </button>
            {project?.mediaExportRetryId && !runId && (
              <button
                type="button"
                className={secondaryClass}
                disabled={busy}
                onClick={() => void retryExport()}
              >
                Retry export
              </button>
            )}
            {runId && (
              <button
                type="button"
                className={secondaryClass}
                disabled={cancelling || run?.status === "cancelling"}
                onClick={() => void cancel()}
              >
                {cancelling || run?.status === "cancelling"
                  ? "Cancelling…"
                  : "Cancel render"}
              </button>
            )}
          </div>
          {starting && (
            <p role="status" className="text-sm text-muted">
              Submitting to the Mac API…
            </p>
          )}
          {run && (
            <div
              role="status"
              className="space-y-1 rounded-card border border-line bg-mist p-3 text-sm text-muted"
            >
              <p>
                {stages[run.stage]} ·{" "}
                {run.status === "running"
                  ? (run.job?.status.toLowerCase().replaceAll("_", " ") ??
                    "preparing")
                  : run.status}
              </p>
              {run.status === "cancelling" && (
                <p className="text-xs">
                  Waiting for the Mac to release the current job.
                </p>
              )}
              {run.job && (
                <p className="break-all text-xs">
                  {run.job.id}
                  {run.job.elapsed_seconds == null
                    ? ""
                    : ` · ${run.job.elapsed_seconds}s elapsed`}
                </p>
              )}
              {run.status === "running" &&
                typeof run.job?.progress === "number" && (
                  <progress
                    max={100}
                    value={run.job.progress}
                    aria-label="Mac job progress"
                  />
                )}
              {run.status === "running" &&
                run.job?.current_step != null &&
                run.job.total_steps != null && (
                  <p className="text-xs">
                    Step {run.job.current_step} of {run.job.total_steps}
                  </p>
                )}
            </div>
          )}
          {artifacts.final && (
            <p className="text-sm text-muted">
              Final MP4 · {artifacts.final.duration}s · {artifacts.final.width}{" "}
              × {artifacts.final.height} · {artifacts.final.jobId}
            </p>
          )}
        </>
      )}
    </section>
  );
}
