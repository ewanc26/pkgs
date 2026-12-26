/** What a callback page deposits and a console later reads. */
export type Deposit = { iss: string } & (
  | { code: string }
  | { error: string; error_description?: string }
);

/** Lengths are UTF-8 bytes, as lexicon `maxLength` counts them. */
function sized(value: unknown, max: number, min = 1): value is string {
  if (typeof value !== "string") return false;
  const length = Buffer.byteLength(value);
  return length >= min && length <= max;
}

export function parseState(value: unknown): string | undefined {
  return sized(value, 128, 16) ? value : undefined;
}

export function parseDeposit(
  body: Record<string, unknown>,
): Deposit | undefined {
  const { iss, code, error, error_description: description } = body;
  if (!sized(iss, 255) || !URL.canParse(iss)) return undefined;
  if (new URL(iss).protocol !== "https:") return undefined;

  if (code !== undefined) {
    if (error !== undefined || description !== undefined) return undefined;
    return sized(code, 512) ? { iss, code } : undefined;
  }
  if (!sized(error, 64)) return undefined;
  if (description === undefined) return { iss, error };
  return sized(description, 512, 0)
    ? { iss, error, error_description: description }
    : undefined;
}
