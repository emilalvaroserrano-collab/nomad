import { createFileRoute } from "@tanstack/react-router";
import type { StrategyBrief, StrategyModelRef, StrategyStreamEvent } from "@/lib/nomadguard/creative-strategy";
import { streamCreativeStrategy } from "@/lib/nomadguard/providers/opencode";

/**
 * Streaming Creative Strategy endpoint.
 *
 * POST a brief and an optional free-model choice; the response is NDJSON, one
 * `StrategyStreamEvent` per line, flushed as the upstream OpenCode SSE events
 * arrive. Aborting the fetch (or closing the tab) aborts the provider session.
 */

type StrategyRequestBody = {
  brief?: Partial<StrategyBrief>;
  model?: StrategyModelRef | null;
};

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.trim().slice(0, max) : "");

function parseBody(body: StrategyRequestBody): { brief: StrategyBrief; model: StrategyModelRef | null } {
  const brief = body.brief ?? {};
  const parsed: StrategyBrief = {
    brand: text(brief.brand, 120),
    product: text(brief.product, 300),
    target_audience: text(brief.target_audience, 500),
    customer_problem: text(brief.customer_problem, 800),
    core_message: text(brief.core_message, 500),
    brand_feel: Array.isArray(brief.brand_feel) ? brief.brand_feel.slice(0, 12).map((item: unknown) => text(item, 80)).filter(Boolean) : [],
    target_platform: text(brief.target_platform, 200),
    aspect_ratio: text(brief.aspect_ratio, 10) || undefined,
    duration_seconds: typeof brief.duration_seconds === "number" ? brief.duration_seconds : undefined,
  };
  if (!parsed.brand || !parsed.product || !parsed.target_audience || !parsed.core_message) {
    throw new Error("The brief needs a brand, product, target audience and core message.");
  }
  const model =
    body.model && typeof body.model.providerID === "string" && typeof body.model.id === "string"
      ? {
          providerID: text(body.model.providerID, 80),
          id: text(body.model.id, 200),
          ...(typeof body.model.variant === "string" ? { variant: text(body.model.variant, 40) } : {}),
        }
      : null;
  return { brief: parsed, model };
}

export const Route = createFileRoute("/api/strategy")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let input: { brief: StrategyBrief; model: StrategyModelRef | null };
        try {
          input = parseBody((await request.json()) as StrategyRequestBody);
        } catch (error) {
          return Response.json(
            { error: error instanceof Error ? error.message : "Invalid request body." },
            { status: 400 },
          );
        }

        const encoder = new TextEncoder();
        const abort = new AbortController();
        const onAbort = () => abort.abort();
        request.signal.addEventListener("abort", onAbort, { once: true });

        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            let closed = false;
            const emit = (event: StrategyStreamEvent) => {
              if (closed) return;
              try {
                controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
              } catch {
                closed = true;
              }
            };
            try {
              await streamCreativeStrategy({
                brief: input.brief,
                model: input.model,
                signal: abort.signal,
                emit,
              });
            } catch (error) {
              emit({
                type: "error",
                code: "GENERATION_FAILED",
                message: error instanceof Error ? error.message : "Strategy generation failed.",
                at: Date.now(),
              });
            } finally {
              request.signal.removeEventListener("abort", onAbort);
              closed = true;
              try {
                controller.close();
              } catch {
                // already cancelled by the client
              }
            }
          },
          cancel() {
            abort.abort();
          },
        });

        return new Response(stream, {
          headers: {
            "content-type": "application/x-ndjson; charset=utf-8",
            "cache-control": "no-cache, no-transform",
            "x-accel-buffering": "no",
          },
        });
      },
    },
  },
});
