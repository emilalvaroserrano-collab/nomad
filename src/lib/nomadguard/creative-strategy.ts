import { z } from "zod";

/**
 * Creative Strategy contract for the OpenCode agent (`nomadguard-strategy`).
 *
 * The agent's system prompt already defines the creative brief; this module
 * only owns the output shape, the incremental parser used while text streams,
 * and the wire types shared by the server route and the browser.
 *
 * Keep this file client-safe: no `process.env`, no server imports. The
 * authenticated OpenCode client lives in `providers/opencode.ts`.
 */

export const strategyAngleSchema = z.object({
  name: z.string().min(1),
  target_emotion: z.string().min(1),
  hook: z.string().min(1),
  concept: z.string().min(1),
  cta: z.string().min(1),
});

export const strategySelectionSchema = z.object({
  name: z.string().min(1),
  selection_reason: z.string().min(1),
  audience_insight: z.string().min(1),
  why_it_may_perform_well: z.string().min(1),
});

const key = (value: string) => value.trim().toLowerCase();

export const creativeStrategySchema = z
  .object({
    angles: z.array(strategyAngleSchema).length(3),
    selected_concept: strategySelectionSchema,
  })
  .superRefine((value, ctx) => {
    const names = value.angles.map((angle) => key(angle.name));
    if (new Set(names).size !== names.length) {
      ctx.addIssue({
        code: "custom",
        path: ["angles"],
        message: "The three angles must be distinct.",
      });
    }
    if (!names.includes(key(value.selected_concept.name))) {
      ctx.addIssue({
        code: "custom",
        path: ["selected_concept", "name"],
        message: "The selected concept must match one of the three angles.",
      });
    }
  });

export type StrategyAngle = z.infer<typeof strategyAngleSchema>;
export type StrategySelection = z.infer<typeof strategySelectionSchema>;
export type CreativeStrategy = z.infer<typeof creativeStrategySchema>;

export type StrategyBrief = {
  brand: string;
  product: string;
  target_audience: string;
  customer_problem: string;
  core_message: string;
  brand_feel: string[];
  target_platform: string;
  aspect_ratio?: string;
  duration_seconds?: number;
};

/** Provider/model chosen for one generation. `null` model means Auto. */
export type StrategyModelRef = {
  providerID: string;
  id: string;
  variant?: string;
};

export type StrategyModel = {
  id: string;
  providerID: string;
  name: string;
  variants: string[];
  status?: string;
};

export type StrategyModelGroup = {
  providerID: string;
  label: string;
  models: StrategyModel[];
};

export type StrategyModelCatalog = {
  groups: StrategyModelGroup[];
  fetchedAt: number;
  cached: boolean;
  ttlSeconds: number;
};

export type StrategyState =
  | "IDLE"
  | "CONNECTING"
  | "SESSION_CREATED"
  | "SSE_CONNECTED"
  | "THINKING"
  | "STREAMING"
  | "VALIDATING"
  | "STRATEGY_COMPLETED";

export type StrategyErrorCode =
  | "AUTHENTICATION_FAILED"
  | "CONNECTION_FAILED"
  | "MODEL_UNAVAILABLE"
  | "RATE_LIMITED"
  | "INVALID_OUTPUT"
  | "GENERATION_FAILED"
  | "CANCELLED";

export type StrategyMetrics = {
  model: string;
  provider: string;
  agent: string;
  variant?: string;
  connectMs?: number;
  sessionMs?: number;
  sseMs?: number;
  firstTextMs?: number;
  totalMs?: number;
  reasoningDeltas?: number;
  textChars?: number;
  tokens?: { input?: number; output?: number; reasoning?: number };
  costUsd?: number;
};

export type StrategyStreamEvent =
  | {
      type: "status";
      state: StrategyState | StrategyErrorCode;
      detail?: string;
      at: number;
    }
  | {
      type: "meta";
      model: string;
      provider: string;
      agent: string;
      sessionId?: string;
      at: number;
    }
  | { type: "thinking"; at: number }
  | { type: "text"; delta: string; at: number }
  | { type: "angle"; index: number; angle: StrategyAngle; at: number }
  | { type: "selection"; selection: StrategySelection; at: number }
  | { type: "metrics"; metrics: StrategyMetrics; at: number }
  | {
      type: "done";
      strategy: CreativeStrategy;
      metrics: StrategyMetrics;
      at: number;
    }
  | {
      type: "error";
      code: StrategyErrorCode;
      message: string;
      upstream?: {
        message: string;
        status?: number;
        type?: string;
        retryAfterMs?: number;
      };
      at: number;
    };

/** Strip prose/code fences and return the JSON object embedded in `text`. */
export function extractStrategyJson(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = (fenced?.[1] ?? trimmed).trim();
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start >= 0 && end > start) return body.slice(start, end + 1);
  return body;
}

export function parseCreativeStrategy(text: string): CreativeStrategy {
  let raw: unknown;
  try {
    raw = JSON.parse(extractStrategyJson(text));
  } catch {
    throw new Error("The model response was not valid JSON.");
  }
  const parsed = creativeStrategySchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues.map((issue) => issue.message).join(" "),
    );
  }
  return parsed.data;
}

/**
 * Collect complete `{...}` objects that follow a key, ignoring braces inside
 * JSON strings. Incomplete trailing objects are simply not returned, so this is
 * safe to call after every streamed chunk.
 */
function objectsAfterKey(text: string, field: string): string[] {
  const keyAt = text.indexOf(`"${field}"`);
  if (keyAt < 0) return [];
  const arrayAt = text.indexOf("[", keyAt);
  const objectAt = text.indexOf("{", keyAt);
  // `selected_concept` is an object; `angles` is an array of objects.
  const from =
    arrayAt >= 0 && (objectAt < 0 || arrayAt < objectAt)
      ? arrayAt + 1
      : Math.max(objectAt, keyAt);
  if (from <= keyAt) return [];

  const found: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = from; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
    } else if (char === "{") {
      if (depth === 0) start = i;
      depth += 1;
    } else if (char === "}") {
      if (depth === 0) continue;
      depth -= 1;
      if (depth === 0 && start >= 0) {
        found.push(text.slice(start, i + 1));
        start = -1;
      }
    } else if (char === "]" && depth === 0) {
      break;
    }
  }
  return found;
}

/** Angles that are already complete and valid in the streamed text. */
export function extractCompletedAngles(
  text: string,
): { index: number; angle: StrategyAngle }[] {
  return objectsAfterKey(text, "angles").flatMap((raw, index) => {
    try {
      const parsed = strategyAngleSchema.safeParse(JSON.parse(raw));
      return parsed.success ? [{ index, angle: parsed.data }] : [];
    } catch {
      return [];
    }
  });
}

/** The selected concept once its object is complete in the streamed text. */
export function extractSelectedConcept(text: string): StrategySelection | null {
  for (const raw of objectsAfterKey(text, "selected_concept")) {
    try {
      const parsed = strategySelectionSchema.safeParse(JSON.parse(raw));
      if (parsed.success) return parsed.data;
    } catch {
      // keep scanning: a later complete object may still be valid
    }
  }
  return null;
}
