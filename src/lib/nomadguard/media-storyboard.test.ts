import assert from "node:assert/strict";
import { test } from "node:test";
import {
  continuationRequestSeconds,
  IMAGE_API_ALIAS,
  IMAGE_MODEL,
  turboImageApiModel,
  H3_VIDEO_MODEL,
  mediaStoryboardFormat,
  mediaReferenceJobIdSchema,
  mediaStoryboardSchema,
} from "./media-storyboard.ts";

function storyboard() {
  const [opening, closing] = mediaStoryboardFormat.segments;
  return {
    ...mediaStoryboardFormat,
    title: "Calm Resilience",
    character_identity: "A traveler in a mustard raincoat with a navy backpack",
    visual_style: "Soft daylight in the same railway station",
    reference_image: {
      ...mediaStoryboardFormat.reference_image,
      prompt: "The traveler stands beside the station window",
    },
    segments: [
      {
        ...opening,
        prompt: "Track in slowly as the traveler checks the departure board",
        narration: "Plans change.",
      },
      {
        ...closing,
        prompt: "Continue the same move as the traveler takes a steady breath",
        narration: "Explore NomadGuard.",
      },
    ],
    cta: "Explore NomadGuard",
    negative_prompt: "Avoid extra faces and unreadable text",
  };
}

test("Part 2 accepts the fixed two-segment portrait contract", () => {
  const board = storyboard();
  assert.deepEqual(mediaStoryboardSchema.parse(board), board);
});

test("Part 2 accepts Hailuo H3 for both storyboard scenes", () => {
  const board = storyboard();
  const [opening, closing] = board.segments;
  const h3Board = {
    ...board,
    segments: [
      { ...opening, model: H3_VIDEO_MODEL },
      { ...closing, model: H3_VIDEO_MODEL },
    ],
  };
  assert.deepEqual(mediaStoryboardSchema.parse(h3Board), h3Board);
});

test("Part 2 accepts composed job IDs as scene asset references", () => {
  assert.equal(
    mediaReferenceJobIdSchema.safeParse("cmp_job_1234abcd").success,
    true,
  );
});

test("Part 2 rejects missing continuity, swapped scenes and incorrect durations", () => {
  const board = storyboard();
  const [opening, closing] = board.segments;
  assert.equal(
    mediaStoryboardSchema.safeParse({ ...board, duration_seconds: 15 }).success,
    false,
  );
  assert.equal(
    mediaStoryboardSchema.safeParse({ ...board, segments: [closing, opening] })
      .success,
    false,
  );
  assert.equal(
    mediaStoryboardSchema.safeParse({
      ...board,
      segments: [
        opening,
        { ...closing, reference: "generated_reference_image" },
      ],
    }).success,
    false,
  );
});

test("Part 2 rejects composed prompts beyond the Mac API limit", () => {
  const board = storyboard();
  assert.equal(
    mediaStoryboardSchema.safeParse({
      ...board,
      character_identity: "a".repeat(2000),
      visual_style: "b".repeat(2000),
    }).success,
    false,
  );
});

test("Part 2 includes narration and CTA when checking the final video prompt size", () => {
  const board = storyboard();
  const [opening, closing] = board.segments;
  assert.equal(
    mediaStoryboardSchema.safeParse({
      ...board,
      character_identity: "c".repeat(800),
      visual_style: "s".repeat(800),
      negative_prompt: "n".repeat(800),
      segments: [
        { ...opening, prompt: "p".repeat(1200) },
        { ...closing, prompt: "p".repeat(1200), narration: "v".repeat(500) },
      ],
      cta: "a".repeat(200),
    }).success,
    false,
  );
});

test("short native 8-second output schedules a measured continuation", () => {
  assert.equal(continuationRequestSeconds(8, 7.5625), 2);
  assert.equal(continuationRequestSeconds(8, 8), null);
});

test("the Mac Turbo checkpoint resolves the 8-bit MFLUX API alias", () => {
  const alias = {
    id: IMAGE_API_ALIAS,
    type: "image",
    engine: "mflux",
    available: true,
    quantization: "8-bit (cached pre-quantized)",
  };
  assert.equal(turboImageApiModel([alias]), IMAGE_API_ALIAS);
  assert.equal(
    turboImageApiModel([alias, { ...alias, id: IMAGE_MODEL }]),
    IMAGE_MODEL,
  );
  assert.equal(
    turboImageApiModel([{ ...alias, quantization: "4-bit" }]),
    undefined,
  );
  const board = storyboard();
  const parsed = mediaStoryboardSchema.parse({
    ...board,
    reference_image: { ...board.reference_image, model: IMAGE_API_ALIAS },
  });
  assert.equal(parsed.reference_image.model, IMAGE_MODEL);
});
