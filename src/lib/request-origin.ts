// Shared by the OpenRouter routes. Inside Docker the server listens on 0.0.0.0, so request.url carries that address
// instead of the host the user typed. The browser's Host header carries the right one.
export function requestOrigin(request: Request): string {
  const host = request.headers.get("host");
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0].trim() || "http";
  return host ? `${proto}://${host}` : new URL(request.url).origin;
}
