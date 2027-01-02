/** XRPC replies. No CORS headers, and nothing here is ever cached. */
export function reply(body: unknown, status = 200, headers: HeadersInit = {}) {
  const response = Response.json(body, { status, headers });
  response.headers.set("cache-control", "no-store");
  return response;
}

export function failure(
  status: number,
  error: string,
  message: string,
  headers: HeadersInit = {},
) {
  return reply({ error, message }, status, headers);
}

export const unavailable = () =>
  failure(503, "RelayUnavailable", "The sign-in relay is unavailable");

export const limited = (seconds: number) =>
  failure(429, "RateLimitExceeded", "Too many requests", {
    "retry-after": String(seconds),
  });
