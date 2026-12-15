import { expect, test } from "vitest";
import { resolveApiBase, telemetryWsUrl } from "./apiEndpoints";

test("unset env falls back to the local Rust server", () => {
  expect(resolveApiBase(undefined)).toBe("http://localhost:3030");
});

test("empty env means same-origin (behind the gateway / tunnel)", () => {
  expect(resolveApiBase("")).toBe("");
});

test("explicit env is kept without trailing slash", () => {
  expect(resolveApiBase("https://api.example.com/")).toBe("https://api.example.com");
});

test("absolute api base maps http->ws and https->wss", () => {
  const loc = { protocol: "https:", host: "x.trycloudflare.com" };
  expect(telemetryWsUrl("http://localhost:3030", loc)).toBe("ws://localhost:3030/ws/telemetry");
  expect(telemetryWsUrl("https://api.example.com", loc)).toBe("wss://api.example.com/ws/telemetry");
});

test("same-origin base uses the page host and wss on https", () => {
  expect(telemetryWsUrl("", { protocol: "https:", host: "abc.trycloudflare.com" })).toBe(
    "wss://abc.trycloudflare.com/ws/telemetry"
  );
  expect(telemetryWsUrl("", { protocol: "http:", host: "localhost:3000" })).toBe("ws://localhost:3000/ws/telemetry");
});
