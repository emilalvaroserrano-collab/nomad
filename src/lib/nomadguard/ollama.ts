export async function readOllamaChatStream(response: Response): Promise<string> {
  if (!response.body) throw new Error("Ollama Cloud returned an empty response stream.");

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let content = "";
  let completed = false;

  function readLine(line: string) {
    if (!line.trim()) return;
    let data: unknown;
    try {
      data = JSON.parse(line);
    } catch {
      throw new Error("Ollama Cloud returned an invalid stream event.");
    }

    if (typeof data !== "object" || data === null) {
      throw new Error("Ollama Cloud returned an invalid stream event.");
    }
    if ("error" in data && typeof data.error === "string") {
      throw new Error(data.error);
    }
    if (
      "message" in data &&
      typeof data.message === "object" &&
      data.message !== null &&
      "content" in data.message &&
      typeof data.message.content === "string"
    ) {
      content += data.message.content;
    }
    if ("done" in data && data.done === true) completed = true;
  }

  while (true) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      readLine(line);
      if (completed) break;
    }
    if (completed) {
      void reader.cancel().catch(() => undefined);
      buffer = "";
      break;
    }
    if (done) break;
  }

  readLine(buffer);
  if (!content) throw new Error("Ollama Cloud returned no response content.");
  return content;
}
