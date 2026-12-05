import { ZodError } from "zod";
import { MediaError } from "./providers/mac-media.server";

export function requireLocalMediaRequest(request: Request, ip?: string) {
  const url = new URL(request.url);
  const localHosts = ["localhost", "127.0.0.1", "[::1]"];
  const localAddresses = ["127.0.0.1", "::1", "::ffff:127.0.0.1"];
  if (
    !localHosts.includes(url.hostname) ||
    (ip && !localAddresses.includes(ip))
  ) {
    throw new MediaError(
      403,
      "Open NomadGuard on the Mac's loopback address to use local media generation.",
    );
  }
  const origin = request.headers.get("origin");
  if (
    (origin && origin !== url.origin) ||
    request.headers.get("sec-fetch-site") === "cross-site"
  ) {
    throw new MediaError(
      403,
      "The media request must come from this NomadGuard instance.",
    );
  }
}

export function MacErrorResponse(error: unknown) {
  const invalid = error instanceof ZodError || error instanceof SyntaxError;
  const status =
    error instanceof MediaError ? error.status : invalid ? 400 : 502;
  const message =
    error instanceof ZodError
      ? error.issues
          .map(
            (issue) =>
              `${issue.path.join(".") || "Storyboard"} ${issue.message}`,
          )
          .join(" · ")
      : error instanceof Error
        ? error.message
        : "The Mac media request failed.";
  return Response.json({ error: message.slice(0, 600) }, { status });
}
