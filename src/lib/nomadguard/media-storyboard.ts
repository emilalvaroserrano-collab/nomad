import { z } from "zod";

export const IMAGE_MODEL = "flux2-klein-4b-mflux-q8";
export const IMAGE_API_ALIAS = "flux2-klein-4b";
export const VIDEO_MODEL = "ltx-2.5-q4";
export const H3_VIDEO_MODEL = "phosphene-h3";
export const VIDEO_SIZE = { width: 576, height: 1024, fps: 16 };

export const mediaStoryboardFormat = {
  title: "",
  duration_seconds: 16,
  aspect_ratio: "9:16",
  character_identity: "",
  visual_style: "",
  reference_image: {
    model: IMAGE_MODEL,
    prompt: "",
    width: 768,
    height: 1344,
    steps: 4,
  },
  segments: [
    {
      id: "scene_01",
      start: 0,
      end: 8,
      duration_seconds: 8,
      model: VIDEO_MODEL,
      prompt: "",
      reference: "generated_reference_image",
      narration: "",
    },
    {
      id: "scene_02",
      start: 8,
      end: 16,
      duration_seconds: 8,
      model: VIDEO_MODEL,
      prompt: "",
      reference: "scene_01_last_frame",
      narration: "",
    },
  ],
  cta: "",
  negative_prompt: "",
} as const;

const content = z.string().trim().min(1).max(2000);
export const mediaReferenceJobIdSchema = z
  .string()
  .regex(/^(img|vid|cmp)_job_[a-f0-9]{8}$/);
const segment = <T extends (typeof mediaStoryboardFormat.segments)[number]>(
  format: T,
) => ({
  id: z.literal(format.id),
  start: z.literal(format.start),
  end: z.literal(format.end),
  duration_seconds: z.literal(format.duration_seconds),
  model: z.enum([VIDEO_MODEL, H3_VIDEO_MODEL]),
  prompt: content,
  reference: z.literal(format.reference),
  narration: content,
});

export const mediaStoryboardSchema = z
  .object({
    title: content,
    duration_seconds: z.literal(16),
    aspect_ratio: z.literal("9:16"),
    character_identity: content,
    visual_style: content,
    reference_image: z.object({
      model: z.union([
        z.literal(IMAGE_MODEL),
        z.literal(IMAGE_API_ALIAS).transform(() => IMAGE_MODEL),
      ]),
      prompt: content,
      width: z.literal(768),
      height: z.literal(1344),
      steps: z.literal(4),
    }),
    segments: z.tuple([
      z.object(segment(mediaStoryboardFormat.segments[0])),
      z.object(segment(mediaStoryboardFormat.segments[1])),
    ]),
    cta: content,
    negative_prompt: content,
  })
  .superRefine((board, context) => {
    const shared =
      board.character_identity.length +
      board.visual_style.length +
      board.negative_prompt.length;
    const longest = Math.max(
      board.reference_image.prompt.length,
      ...board.segments.map((scene) => scene.prompt.length),
    );
    if (shared + longest > 3850) {
      context.addIssue({
        code: "custom",
        message:
          "The prompt and continuity instructions exceed the Mac API prompt limit.",
      });
    }
    board.segments.forEach((scene, index) => {
      const composed =
        scene.prompt.length +
        board.character_identity.length +
        board.visual_style.length +
        board.negative_prompt.length +
        scene.narration.length +
        (index === 1 ? board.cta.length : 0);
      if (composed > 4000) {
        context.addIssue({
          code: "custom",
          path: ["segments", index, "prompt"],
          message:
            "The video prompt, narration, continuity locks and CTA exceed the Mac API prompt limit.",
        });
      }
    });
  });

export type MediaStoryboard = z.infer<typeof mediaStoryboardSchema>;

export function continuationRequestSeconds(
  targetSeconds: number,
  measuredSeconds: number,
): number | null {
  if (
    !Number.isFinite(targetSeconds) ||
    !Number.isFinite(measuredSeconds) ||
    targetSeconds <= 0 ||
    measuredSeconds < 0
  ) {
    throw new RangeError("Video durations must be finite and non-negative.");
  }
  const remaining = targetSeconds - measuredSeconds;
  return remaining <= 0.001
    ? null
    : Math.min(16, Math.max(1, Math.ceil(remaining) + 1));
}

export type MediaStage = "image" | "scene_01" | "scene_02" | "final";
export type MediaPreset = "native" | "trim" | "verify" | "disabled";

export type MediaArtifact = {
  jobId: string;
  providerJobId?: string;
  url: string;
  sourceUrl: string;
  elapsedSeconds: number | null;
  duration?: number;
  sourceDuration?: number;
  width?: number;
  height?: number;
  referenceJobId?: string;
  referenceAssetId?: string;
  clipJobIds?: string[];
  hasAudio?: boolean;
};

export type MediaJob = {
  id: string;
  status: string;
  provider?: "mac" | "phosphene";
  model?: string;
  progress?: number | null;
  current_step?: number | null;
  total_steps?: number | null;
  elapsed_seconds?: number | null;
  output_url?: string | null;
  duration_seconds?: number | null;
  width?: number | null;
  height?: number | null;
  error?: string | null;
};

export type MediaRun = {
  id: string;
  status: "running" | "cancelling" | "complete" | "failed" | "cancelled";
  stage: MediaStage;
  job: MediaJob | null;
  artifacts: Partial<Record<MediaStage, MediaArtifact>>;
  jobIds: string[];
  error: string | null;
};

export type MediaInfo = {
  health: { status: string; server: string; gpu_busy: boolean };
  resources: {
    free_percent: number;
    pressure_level: string;
    sufficient: boolean;
    gpu_max_concurrent_jobs: number;
    gpu_busy: boolean;
    active_job: string | null;
    queue_len: number;
  };
  models: {
    id: string;
    type: string;
    engine: string;
    available: boolean;
    quantization?: string | null;
  }[];
  phosphene?: {
    configured: boolean;
    available: boolean;
    gpu_busy: boolean;
    queue_len: number;
    error: string | null;
  };
  streaming: boolean;
  preset: MediaPreset;
};

export function turboImageApiModel(
  models: MediaInfo["models"],
): string | undefined {
  const images = models.filter(
    (model) => model.type === "image" && model.available,
  );
  return (
    images.find((model) => model.id === IMAGE_MODEL)?.id ??
    images.find(
      (model) =>
        model.id === IMAGE_API_ALIAS &&
        model.engine === "mflux" &&
        /^8-bit\b/i.test(model.quantization ?? ""),
    )?.id
  );
}
