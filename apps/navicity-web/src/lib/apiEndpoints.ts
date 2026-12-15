/**
 * API base for the Rust server.
 * - unset  → local dev server at http://localhost:3030
 * - ""     → same origin (Docker gateway / Cloudflare tunnel route /api, /ws, /health to the server)
 * - a URL  → that URL
 */
export function resolveApiBase(envValue: string | undefined): string {
  if (envValue === undefined) return "http://localhost:3030";
  return envValue.replace(/\/+$/, "");
}

/** WebSocket URL for live telemetry, resolving a same-origin base against the page location. */
export function telemetryWsUrl(apiBase: string, loc: { protocol: string; host: string }): string {
  if (apiBase) return apiBase.replace(/^http/, "ws") + "/ws/telemetry";
  const scheme = loc.protocol === "https:" ? "wss" : "ws";
  return `${scheme}://${loc.host}/ws/telemetry`;
}
