export type SettledPlanRequest<T> =
  | { ok: true; result: T }
  | { ok: false; error: string };

export async function settlePlanRequest<T>(request: () => Promise<T>, timeoutMs = 65000): Promise<SettledPlanRequest<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Creative planning timed out. Retry or check the text provider in Settings.")), timeoutMs);
    });
    return { ok: true, result: await Promise.race([request(), deadline]) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Creative planning failed." };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
