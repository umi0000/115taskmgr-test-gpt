import { beforeEach, describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import worker from "../src/worker/index";
import { createSession } from "../src/db/auth-repository";
import { hashToken, newSessionToken, SESSION_COOKIE } from "../src/worker/auth/session";

const memberId = "api-member";
const adminId = "api-admin";

async function seedUser(id: string, role: "admin" | "member") {
  await env.DB.prepare("INSERT INTO users (id, keycloak_sub, email, display_name, role) VALUES (?, ?, ?, ?, ?)")
    .bind(id, `${id}-sub`, `${id}@example.com`, id, role)
    .run();
  const token = newSessionToken();
  await createSession(env.DB, {
    tokenHash: await hashToken(token),
    userId: id,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });
  return token;
}

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM task_events"),
    env.DB.prepare("DELETE FROM task_assignees"),
    env.DB.prepare("DELETE FROM tasks"),
    env.DB.prepare("DELETE FROM sessions"),
    env.DB.prepare("DELETE FROM users"),
  ]);
});

describe("API authorization", () => {
  it("returns 401 for anonymous API calls", async () => {
    const response = await worker.fetch(new Request("https://studio.example/api/me"), env);
    expect(response.status).toBe(401);
  });

  it("does not let members create tasks", async () => {
    const token = await seedUser(memberId, "member");
    const response = await worker.fetch(
      new Request("https://studio.example/api/tasks", {
        method: "POST",
        headers: { Cookie: `${SESSION_COOKIE}=${token}`, "content-type": "application/json" },
        body: JSON.stringify({ title: "越权任务" }),
      }),
      env,
    );
    expect(response.status).toBe(403);
  });

  it("requires a reason when an admin rejects a submission", async () => {
    const token = await seedUser(adminId, "admin");
    const response = await worker.fetch(
      new Request("https://studio.example/api/tasks/task/assignees/member/review", {
        method: "POST",
        headers: { Cookie: `${SESSION_COOKIE}=${token}`, "content-type": "application/json" },
        body: JSON.stringify({ decision: "reject" }),
      }),
      env,
    );
    expect(response.status).toBe(422);
  });
});
