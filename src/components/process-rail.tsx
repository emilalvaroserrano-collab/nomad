import { Check, Loader2, X } from "lucide-react";
import type { CreativeStrategy } from "@/lib/nomadguard/creative-strategy";
import type { QaReport, Storyboard, Strategy } from "@/lib/nomadguard/types";

export type ProcessState = "done" | "active" | "action" | "pending" | "failed";

export type ProcessStep = {
  id: string;
  label: string;
  detail: string;
  state: ProcessState;
};

type StepInput = {
  demo: boolean;
  status: string;
  briefText: string;
  strategy: Strategy | null;
  creativeStrategy?: CreativeStrategy | null;
  storyboard: Storyboard | null;
  videoUrl: string | null;
  qa: QaReport | null;
  providerJobId?: string | null;
  error?: string | null;
  busyScene?: string | null;
  videoBusy?: boolean;
  macMedia?: boolean;
  hasMediaStoryboard?: boolean;
  hasVerifiedMedia?: boolean;
};

function shortJob(id: string) {
  return id.length > 10 ? `${id.slice(0, 6)}…${id.slice(-3)}` : id;
}

/**
 * Derives the pipeline stages from what the app actually knows, so the rail
 * never invents progress. The first stage that is not finished becomes the
 * live "current step" and the rest stay pending.
 */
export function buildProcessSteps(input: StepInput): ProcessStep[] {
  const { demo, status, briefText, strategy, creativeStrategy, storyboard, videoUrl, qa, providerJobId, error, busyScene, videoBusy } = input;
  const { macMedia, hasMediaStoryboard, hasVerifiedMedia } = input;
  const rendering = status === "generating" || videoBusy;
  const scenes = storyboard?.scenes ?? [];
  const stills = scenes.filter((scene) => scene.still).length;
  const busyIndex = busyScene ? scenes.findIndex((scene) => scene.id === busyScene) : -1;
  const failed = status === "failed" && !videoUrl;
  const angle = strategy?.angles.find((item) => item.id === strategy.selectedAngleId) ?? strategy?.angles[0];
  const hasStrategy = Boolean(creativeStrategy || strategy);
  const angleCount = creativeStrategy?.angles.length ?? strategy?.angles.length ?? 0;
  const selectedName = creativeStrategy?.selected_concept.name ?? angle?.name;

  // Check if strategy is currently being generated (streaming)
  const isGeneratingStrategy = status === "generating" && !hasStrategy;

  const steps: ProcessStep[] = [
    {
      id: "brief",
      label: "Brief locked",
      detail: `${briefText.trim().split(/\s+/).filter(Boolean).length} words preserved word for word.`,
      state: briefText.trim() ? "done" : "pending",
    },
    {
      id: "strategy",
      label: "Marketing angles",
      detail: isGeneratingStrategy
        ? "Marketing angles— in progress"
        : hasStrategy
          ? `${angleCount} angles written — “${selectedName ?? "recommended direction"}” selected.`
          : "Reading the brief for audience, hook and positioning.",
      state: isGeneratingStrategy
        ? "active"
        : hasStrategy
          ? "done"
          : "action",
    },
    {
      id: "storyboard",
      label: "Storyboard & prompts",
      detail: macMedia
        ? hasMediaStoryboard ? "Two continuous scenes · 16s · 9:16." : "Planning the winning concept and its continuity prompts."
        : storyboard
        ? `${scenes.length} scenes · ${storyboard.duration}s · ${storyboard.aspectRatio} · identity lock on.`
        : "Writing scenes, camera moves, on-screen text and prompts.",
      state: (macMedia ? hasMediaStoryboard : storyboard) ? "done" : "pending",
    },
    {
      id: "render",
      label: "Stills & film render",
      detail: macMedia
        ? hasVerifiedMedia ? "The verified Mac render is ready to play."
          : rendering ? "Mac render in progress. See the Storyboard & Prompts panel for the active job."
          : "Generate the reference image and both scenes on the Mac."
        : videoUrl
        ? "Render complete — the clip is ready to play."
        : busyIndex >= 0
          ? `Rendering the still for scene ${busyIndex + 1} — it becomes the opening frame.`
          : status === "generating" || videoBusy
            ? providerJobId
              ? `Provider job ${shortJob(providerJobId)} · polling every 4 seconds.`
              : "Sending the storyboard to the video provider."
            : storyboard
              ? `${stills} of ${scenes.length} scene stills ready · waiting for you to start the render.`
              : "Waits for the storyboard.",
      state: (macMedia ? hasVerifiedMedia : videoUrl) ? "done" : rendering || busyIndex >= 0 ? "active" : "pending",
    },
    {
      id: "review",
      label: "Quality review & export",
      detail: macMedia
        ? hasVerifiedMedia ? "FFmpeg decoded the file and confirmed 16 seconds in 9:16." : "Validate the finished MP4 and make it available to download."
        : videoUrl
        ? qa
          ? `Technical ${qa.technical.valid ? "checks passed" : "checks flagged"} · creative ${qa.creative?.overallScore.toFixed(1) ?? "—"}/10${qa.creative?.passed ? " — passed" : ""}.`
          : "Film rendered. Technical checks run with the build; creative scoring is shown on the reference example."
        : "Final technical checks, creative scoring and the MP4 download.",
      state: (macMedia ? hasVerifiedMedia : videoUrl) ? "done" : "pending",
    },
  ];

  const currentIndex = steps.findIndex((step) => step.state !== "done");
  if (currentIndex >= 0) {
    const step = steps[currentIndex];
    if (failed) {
      steps[currentIndex] = {
        ...step,
        detail: error ? `Stopped: ${error}` : "Stopped before this stage finished.",
        state: "failed",
      };
    } else if (step.state !== "active") {
      steps[currentIndex] = { ...step, state: status === "planning" ? "active" : "action" };
    }
  }

  if (demo) {
    return steps.map((step) => ({ ...step, state: "done" }));
  }

  return steps;
}

function Node({ state, index }: { state: ProcessState; index: number }) {
  if (state === "done") return <Check className="size-3.5" aria-hidden />;
  if (state === "failed") return <X className="size-3.5" aria-hidden />;
  if (state === "active") return <Loader2 className="size-3.5 animate-spin" aria-hidden />;
  return <span className="tabular-nums">{index + 1}</span>;
}

export function ProcessRail({ steps }: { steps: ProcessStep[] }) {
  const total = steps.length;
  const done = steps.filter((step) => step.state === "done").length;
  const current = steps.find((step) => step.state === "active" || step.state === "action" || step.state === "failed");
  const allDone = done === total;

  const headline = allDone
    ? "Every stage finished — the film is ready."
    : current?.state === "failed"
      ? `Stopped at ${current.label}: ${current.detail}`
      : current?.state === "active"
        ? `${current.label}: ${current.detail}`
        : current?.state === "action"
          ? `Waiting on you — ${current.detail}`
          : "Starting the pipeline.";

  return (
    <section
      aria-labelledby="process-title"
      className="rounded-card border border-line bg-mist px-4 py-4"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="process-title" className="text-sm font-medium text-ink">
          Production progress
        </h2>
        <span className="text-xs tabular-nums text-muted">
          {done} / {total} complete
        </span>
      </div>
      <div className="score-bar mt-2" aria-hidden="true">
        <span style={{ width: `${(done / total) * 100}%`, transition: "width 400ms ease" }} />
      </div>
      <p className="mt-3 text-xs leading-relaxed text-muted" aria-live="polite" role="status">
        {headline}
      </p>

      <ol className="process-rail mt-4">
        {steps.map((step, index) => (
          <li key={step.id} className="process-step" data-state={step.state}>
            <span className="process-node" aria-hidden="true">
              <Node state={step.state} index={index} />
            </span>
            <div className="process-body">
              <p className="process-label">
                {step.label}
                {step.state === "done" && <span className="sr-only"> — complete</span>}
                {step.state === "active" && <span className="sr-only"> — in progress</span>}
              </p>
              <p className="process-detail">{step.detail}</p>
              {step.state === "active" && (
                <div className="process-meter" aria-hidden="true">
                  <span />
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
