export const MAX_BODY_BYTES = 2048;

/**
 * The request body as a JSON object, or undefined when it is not one or is
 * longer than 2 KiB. Counts the bytes read rather than trusting
 * `Content-Length`.
 */
export async function readBody(
  request: Request,
): Promise<Record<string, unknown> | undefined> {
  if (!request.body) return undefined;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BODY_BYTES) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(value);
    }
    const parsed: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
    );
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    // Parser errors quote the body, so they go no further.
    return undefined;
  }
}
