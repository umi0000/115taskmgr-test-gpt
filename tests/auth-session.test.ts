import { describe, expect, it } from "vitest";
import { hashToken, newSessionToken } from "../src/worker/auth/session";
import { verifyOrigin } from "../src/worker/auth/middleware";

describe("session helpers", () => {
  it("hashes the same opaque token deterministically without exposing it", async () => {
    const token = newSessionToken();
    const hash = await hashToken(token);
    expect(token).not.toBe(hash);
    expect(hash).toHaveLength(64);
    expect(await hashToken(token)).toBe(hash);
  });

  it("accepts same-origin writes and rejects cross-origin writes", () => {
    expect(verifyOrigin(new Request("https://studio.example/api/tasks", { headers: { Origin: "https://studio.example" } }), "https://studio.example")).toBe(true);
    expect(verifyOrigin(new Request("http://192.168.0.104:5173/api/tasks", { headers: { Origin: "http://192.168.0.104:5173" } }), "http://localhost:5173")).toBe(true);
    expect(verifyOrigin(new Request("https://studio.example/api/tasks", { headers: { Origin: "https://evil.example" } }), "https://studio.example")).toBe(false);
  });
});
