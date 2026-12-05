import assert from "node:assert/strict";
import test from "node:test";
import {
  extractCompletedAngles,
  extractSelectedConcept,
  parseCreativeStrategy,
} from "../creative-strategy.ts";
import {
  createSseParser,
  clearModelCache,
  eventError,
  generateOpenCodeText,
  isFreeChatModel,
  isRetryable,
  openCodeConfig,
  resolveAgentForModel,
  resolveNextFreeModel,
  resolveStrategyModel,
  toStrategyModels,
  type OpenCodeModelInfo,
  type SseEvent,
} from "./opencode.ts";

const model = (overrides: Partial<OpenCodeModelInfo>): OpenCodeModelInfo => ({
  id: "some-model",
  providerID: "opencode",
  name: "Some Model",
  type: "chat",
  enabled: true,
  status: "active",
  cost: [{ input: 0, output: 0 }],
  variants: [],
  ...overrides,
});

const angle = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  target_emotion: "relief",
  hook: "A cancelled flight",
  concept: "The calm after the disruption",
  cta: "Travel with confidence",
  ...extra,
});

const strategy = (angles = [angle("A"), angle("B"), angle("C")]) => ({
  angles,
  selected_concept: {
    name: angles[0].name,
    selection_reason: "Strongest hook",
    audience_insight: "Travelers fear uncertainty",
    why_it_may_perform_well: "Immediate tension and payoff",
  },
});

test("SSE parser handles split chunks, CRLF, comments and multiline data", () => {
  const events: SseEvent[] = [];
  const parse = createSseParser((event) => events.push(event));

  parse('event: message\r\ndata: {"type":"a",');
  parse('"n":1}\r\n\r');
  parse("\n: a comment\n");
  parse("data: second");
  parse(" line\n\n");
  parse("data: tail");

  assert.deepEqual(events, [
    { event: "message", data: '{"type":"a","n":1}', id: undefined },
    { event: undefined, data: "second line", id: undefined },
  ]);

  parse("\n");
  parse("\n");
  assert.deepEqual(events[2], {
    event: undefined,
    data: "tail",
    id: undefined,
  });
});

test("free chat models require zero input AND output cost on every tier", () => {
  assert.equal(isFreeChatModel(model({})), true);
  assert.equal(isFreeChatModel(model({ providerID: "openrouter" })), true);
  assert.equal(
    isFreeChatModel(
      model({
        cost: [
          { input: 0, output: 0 },
          { input: 2, output: 5 },
        ],
      }),
    ),
    false,
  );
  assert.equal(
    isFreeChatModel(model({ cost: [{ input: 0, output: 0.01 }] })),
    false,
  );
  assert.equal(isFreeChatModel(model({ cost: [] })), false);
  assert.equal(isFreeChatModel(model({ cost: undefined })), false);
  assert.equal(isFreeChatModel(model({ enabled: false })), false);
  assert.equal(isFreeChatModel(model({ status: "deprecated" })), false);
  assert.equal(isFreeChatModel(model({ type: "image" })), false);
  assert.equal(isFreeChatModel(model({ providerID: "someone-else" })), false);
  // A zero-priced auto-router could still dispatch to a paid model.
  assert.equal(
    isFreeChatModel(model({ id: "openrouter/auto", providerID: "openrouter" })),
    false,
  );
});

test("models are grouped by provider with human labels", () => {
  const groups = toStrategyModels([
    model({ id: "b-free", providerID: "opencode", name: "Bravo" }),
    model({ id: "a-free", providerID: "opencode", name: "Alpha" }),
    model({ id: "or-free", providerID: "openrouter", name: "Omega" }),
    model({
      id: "paid",
      providerID: "openrouter",
      cost: [{ input: 1, output: 2 }],
    }),
  ]);
  assert.deepEqual(
    groups.map((group) => ({
      provider: group.providerID,
      label: group.label,
      models: group.models.map((item) => item.name),
    })),
    [
      {
        provider: "opencode",
        label: "OpenCode Free",
        models: ["Alpha", "Bravo"],
      },
      { provider: "openrouter", label: "OpenRouter Free", models: ["Omega"] },
    ],
  );
});

test("auto model selection prefers the configured model, then skips attempted ones", () => {
  const catalog = {
    groups: toStrategyModels([
      model({ id: "fast-free", providerID: "opencode", name: "Fast" }),
      model({
        id: "openrouter/free",
        providerID: "openrouter",
        name: "Free Router",
      }),
    ]),
    fetchedAt: Date.now(),
    cached: false,
    ttlSeconds: 300,
  };
  const config = openCodeConfig({
    OPENCODE_BASE_URL: "https://example.test",
    OPENCODE_SERVER_PASSWORD: "secret",
    OPENCODE_PROVIDER_ID: "openrouter",
    OPENCODE_MODEL_ID: "openrouter/free",
  });
  const first = resolveStrategyModel(catalog, null, new Set(), config);
  assert.equal(first?.model.id, "openrouter/free");
  const second = resolveStrategyModel(
    catalog,
    null,
    new Set(["openrouter/openrouter/free"]),
    config,
  );
  assert.equal(second?.model.id, "fast-free");
  const manual = resolveStrategyModel(
    catalog,
    { providerID: "opencode", id: "fast-free" },
    new Set(),
    config,
  );
  assert.equal(manual?.model.id, "fast-free");
  const manualVariant = resolveStrategyModel(
    catalog,
    { providerID: "opencode", id: "fast-free", variant: "max" },
    new Set(),
    config,
  );
  assert.equal(manualVariant?.variant, "max");
});

test("upstream failure is preserved before assigning an error classification", () => {
  const failure = eventError({
    type: "session.execution.failed",
    data: {
      error: {
        message:
          "Free usage limit reached. Connect a provider or subscribe to OpenCode Go to keep going, or switch models.",
        type: "provider.free-limit",
        status: 429,
        retryAfterMs: 67_168_000,
      },
    },
  });
  assert.equal(failure.code, "RATE_LIMITED");
  assert.equal(
    failure.message,
    "Free usage limit reached. Connect a provider or subscribe to OpenCode Go to keep going, or switch models.",
  );
  assert.deepEqual(failure.upstream, {
    message:
      "Free usage limit reached. Connect a provider or subscribe to OpenCode Go to keep going, or switch models.",
    status: 429,
    type: "provider.free-limit",
    retryAfterMs: 67_168_000,
  });
});

test("manual model selection bypasses agents that pin a different model", () => {
  const agents = [
    {
      id: "nomadguard-strategy",
      model: { providerID: "openrouter", id: "openrouter/free" },
    },
    { id: "build" },
  ];
  assert.deepEqual(
    resolveAgentForModel(agents, "nomadguard-strategy", {
      providerID: "opencode",
      id: "tinsel-alpha-free",
      variant: "max",
    }),
    { agent: "build", includeStrategyInstructions: true },
  );
  assert.deepEqual(
    resolveAgentForModel(agents, "nomadguard-strategy", {
      providerID: "openrouter",
      id: "openrouter/free",
    }),
    { agent: "nomadguard-strategy", includeStrategyInstructions: false },
  );
});

test("free-model failover swaps providers after a model limit", () => {
  const config = openCodeConfig({
    OPENCODE_BASE_URL: "https://example.test",
    OPENCODE_SERVER_PASSWORD: "secret",
    OPENCODE_PROVIDER_ID: "openrouter",
    OPENCODE_MODEL_ID: "openrouter/free",
  });
  const catalog = {
    groups: toStrategyModels([
      model({ id: "tinsel-alpha-free", providerID: "opencode" }),
      model({ id: "openrouter/free", providerID: "openrouter" }),
    ]),
    fetchedAt: Date.now(),
    cached: false,
    ttlSeconds: 300,
  };
  const preferred = {
    providerID: "opencode",
    id: "tinsel-alpha-free",
    variant: "max",
  };
  const first = resolveNextFreeModel(
    catalog,
    preferred,
    new Set(),
    null,
    config,
  );
  assert.equal(first?.model.providerID, "opencode");
  assert.equal(first?.variant, "max");

  const failure = eventError({
    type: "session.execution.failed",
    data: {
      error: {
        message: "Free usage limit reached",
        type: "provider.free-limit",
        status: 429,
      },
    },
  });
  assert.equal(isRetryable(failure), true);
  const next = resolveNextFreeModel(
    catalog,
    preferred,
    new Set(["opencode/tinsel-alpha-free"]),
    "opencode",
    config,
  );
  assert.equal(next?.model.providerID, "openrouter");
  assert.equal(next?.model.id, "openrouter/free");
});

test("token and context limits trigger free-model failover", () => {
  const failure = eventError({
    type: "session.execution.failed",
    data: {
      error: {
        message: "Maximum context length exceeded",
        type: "context_length_exceeded",
        status: 400,
      },
    },
  });
  assert.equal(isRetryable(failure), true);
});

test("storyboard generation listens for a free-limit event and swaps providers", async () => {
  const savedFetch = globalThis.fetch;
  const savedEnv = {
    OPENCODE_BASE_URL: process.env.OPENCODE_BASE_URL,
    OPENCODE_USERNAME: process.env.OPENCODE_USERNAME,
    OPENCODE_SERVER_PASSWORD: process.env.OPENCODE_SERVER_PASSWORD,
    OPENCODE_AGENT: process.env.OPENCODE_AGENT,
    OPENCODE_PROVIDER_ID: process.env.OPENCODE_PROVIDER_ID,
    OPENCODE_MODEL_ID: process.env.OPENCODE_MODEL_ID,
  };
  const sessions = new Map<
    string,
    {
      agent: string;
      model: { providerID: string; id: string; variant?: string };
    }
  >();
  const controllers = new Map<
    string,
    ReadableStreamDefaultController<Uint8Array>
  >();
  const attemptedModels: string[] = [];
  let sequence = 0;
  let currentSession = "";
  let cleanupCalls = 0;
  let resolveCleanup = () => {};
  const cleanupDone = new Promise<void>((resolve) => {
    resolveCleanup = resolve;
  });
  const encoder = new TextEncoder();
  const send = (
    controller: ReadableStreamDefaultController<Uint8Array>,
    event: unknown,
  ) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));

  process.env.OPENCODE_BASE_URL = "https://example.test";
  process.env.OPENCODE_USERNAME = "opencode";
  process.env.OPENCODE_SERVER_PASSWORD = "test-password";
  process.env.OPENCODE_AGENT = "nomadguard-strategy";
  process.env.OPENCODE_PROVIDER_ID = "openrouter";
  process.env.OPENCODE_MODEL_ID = "openrouter/free";
  clearModelCache();
  globalThis.fetch = (async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    if (url.pathname === "/api/info") {
      return Response.json({ version: "test", hostname: "test" });
    }
    if (url.pathname === "/api/agent") {
      return Response.json({
        data: [
          {
            id: "nomadguard-strategy",
            model: { providerID: "openrouter", id: "openrouter/free" },
          },
          { id: "build" },
        ],
      });
    }
    if (url.pathname === "/api/model") {
      return Response.json({
        data: [
          {
            id: "opencode-candidate",
            providerID: "opencode",
            name: "OpenCode Free",
            type: "chat",
            enabled: true,
            cost: [{ input: 0, output: 0 }],
            variants: [{ id: "max" }],
          },
          {
            id: "openrouter-candidate",
            providerID: "openrouter",
            name: "OpenRouter Free",
            type: "chat",
            enabled: true,
            cost: [{ input: 0, output: 0 }],
            variants: [],
          },
        ],
      });
    }
    if (url.pathname === "/api/session" && method === "POST") {
      const body = JSON.parse(String(init?.body)) as {
        agent: string;
        model: { providerID: string; id: string; variant?: string };
      };
      currentSession = `session-${++sequence}`;
      sessions.set(currentSession, body);
      attemptedModels.push(`${body.model.providerID}/${body.model.id}`);
      return Response.json({ data: { id: currentSession } });
    }
    if (url.pathname === "/api/event") {
      const sessionID = currentSession;
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controllers.set(sessionID, controller);
            send(controller, { type: "server.connected" });
          },
          cancel() {
            controllers.delete(sessionID);
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      );
    }
    const sessionMatch = url.pathname.match(
      /^\/api\/session\/([^/]+)(?:\/(prompt|interrupt))?$/,
    );
    if (sessionMatch) {
      const [, sessionID, action] = sessionMatch;
      if (action === "interrupt" || method === "DELETE") {
        cleanupCalls += 1;
        if (cleanupCalls === 4) resolveCleanup();
        return new Response(null, { status: 204 });
      }
      if (action === "prompt") {
        const session = sessions.get(sessionID);
        const controller = controllers.get(sessionID);
        assert.ok(session);
        assert.ok(controller);
        if (session.model.providerID === "opencode") {
          send(controller, {
            type: "session.execution.failed",
            data: {
              sessionID,
              error: {
                type: "provider.free-limit",
                message: "Free usage limit reached",
                status: 429,
              },
            },
          });
        } else {
          send(controller, {
            type: "session.text.delta",
            data: { sessionID, delta: "Storyboard JSON" },
          });
          send(controller, {
            type: "session.execution.succeeded",
            data: { sessionID },
          });
        }
        return Response.json({ data: {} });
      }
    }
    throw new Error(`Unexpected mock request: ${method} ${url.pathname}`);
  }) as typeof fetch;

  try {
    const result = await generateOpenCodeText({
      prompt: "Write a storyboard.",
      preferredModel: {
        providerID: "opencode",
        id: "opencode-candidate",
        variant: "max",
      },
    });
    assert.deepEqual(attemptedModels, [
      "opencode/opencode-candidate",
      "openrouter/openrouter-candidate",
    ]);
    assert.equal(result.provider, "openrouter");
    assert.equal(result.model, "openrouter-candidate");
    assert.equal(result.attempts, 2);
    await cleanupDone;
  } finally {
    clearModelCache();
    globalThis.fetch = savedFetch;
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("missing gateway credentials fail closed without echoing a password", () => {
  assert.throws(
    () => openCodeConfig({}),
    (error: unknown) =>
      error instanceof Error &&
      error.message.includes("OPENCODE_BASE_URL") &&
      !error.message.includes("secret"),
  );
  const config = openCodeConfig({
    OPENCODE_BASE_URL: "https://example.test/",
    OPENCODE_SERVER_PASSWORD: "super-secret",
    OPENCODE_AGENT: "nomadguard-strategy",
  });
  assert.equal(config.baseUrl, "https://example.test");
  assert.equal(config.agent, "nomadguard-strategy");
  assert.equal(JSON.stringify(config).includes("super-secret"), true); // config holds it, errors never do
});

test("angle extraction only emits complete, valid objects while text streams", () => {
  const payload = JSON.stringify(
    strategy([angle("First"), angle("Second } tricky"), angle("Third")]),
  );
  assert.equal(extractCompletedAngles(payload.slice(0, 25)).length, 0);
  assert.equal(extractCompletedAngles(payload).length, 3);
  assert.deepEqual(
    extractCompletedAngles(payload).map((item) => item.index),
    [0, 1, 2],
  );
  assert.equal(extractSelectedConcept(payload)?.name, "First");
});

test("strategy validation enforces three distinct angles and a matching selection", () => {
  assert.equal(
    parseCreativeStrategy(JSON.stringify(strategy())).angles.length,
    3,
  );
  assert.equal(
    parseCreativeStrategy("```json\n" + JSON.stringify(strategy()) + "\n```")
      .angles.length,
    3,
  );

  assert.throws(
    () =>
      parseCreativeStrategy(JSON.stringify(strategy([angle("A"), angle("B")]))),
    /3|three|Too small/i,
  );
  assert.throws(
    () =>
      parseCreativeStrategy(
        JSON.stringify(strategy([angle("A"), angle("A"), angle("C")])),
      ),
    /distinct/i,
  );
  const mismatched = strategy();
  mismatched.selected_concept.name = "Not an angle";
  assert.throws(
    () => parseCreativeStrategy(JSON.stringify(mismatched)),
    /match/i,
  );
  assert.throws(() => parseCreativeStrategy("not json at all"), /JSON/i);
});
