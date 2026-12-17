import { beforeEach, describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { createTask, assignMember, getTask, publishTask, reviewAssignment, submitAssignment } from "../src/db/task-repository";


const adminId = "user-admin";
const memberAId = "user-member-a";
const memberBId = "user-member-b";

async function seedUsers() {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id, keycloak_sub, email, display_name, role) VALUES (?, ?, ?, ?, 'admin')").bind(adminId, "sub-admin", "admin@example.com", "管理员"),
    env.DB.prepare("INSERT INTO users (id, keycloak_sub, email, display_name) VALUES (?, ?, ?, ?)").bind(memberAId, "sub-a", "a@example.com", "成员 A"),
    env.DB.prepare("INSERT INTO users (id, keycloak_sub, email, display_name) VALUES (?, ?, ?, ?)").bind(memberBId, "sub-b", "b@example.com", "成员 B"),
  ]);
}

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM task_events"),
    env.DB.prepare("DELETE FROM task_assignees"),
    env.DB.prepare("DELETE FROM tasks"),
    env.DB.prepare("DELETE FROM sessions"),
    env.DB.prepare("DELETE FROM users"),
  ]);
  await seedUsers();
});

describe("task repository", () => {
  it("freezes member override amounts only when each member is approved", async () => {
    const taskId = await createTask(env.DB, adminId, {
      title: "品牌手册初稿",
      description: "",
      priority: "normal",
      dueAt: null,
      baseSubsidyCents: 10_000,
      claimable: true,
      assignees: [],
    });
    await publishTask(env.DB, adminId, taskId);
    await assignMember(env.DB, adminId, taskId, memberAId, 12_000);
    await assignMember(env.DB, adminId, taskId, memberBId, null);
    await submitAssignment(env.DB, memberAId, taskId, "A 已提交");
    await submitAssignment(env.DB, memberBId, taskId, "B 已提交");

    await reviewAssignment(env.DB, adminId, taskId, memberAId, "approve", "通过");
    let detail = await getTask(env.DB, taskId);
    expect(detail?.status).toBe("in_review");
    expect(detail?.assignments.find((item) => item.userId === memberAId)?.approvedSubsidyCents).toBe(12_000);

    await reviewAssignment(env.DB, adminId, taskId, memberBId, "approve", "通过");
    detail = await getTask(env.DB, taskId);
    expect(detail?.status).toBe("completed");
    expect(detail?.assignments.find((item) => item.userId === memberBId)?.approvedSubsidyCents).toBe(10_000);
  });

  it("rejects a second submission review", async () => {
    const taskId = await createTask(env.DB, adminId, {
      title: "单人任务",
      description: "",
      priority: "normal",
      dueAt: null,
      baseSubsidyCents: 5_000,
      claimable: true,
      assignees: [{ userId: memberAId, memberSubsidyCents: null }],
    });
    await publishTask(env.DB, adminId, taskId);
    await submitAssignment(env.DB, memberAId, taskId, "完成");
    await reviewAssignment(env.DB, adminId, taskId, memberAId, "approve", "通过");
    await expect(reviewAssignment(env.DB, adminId, taskId, memberAId, "approve", "重复")).rejects.toMatchObject({ status: 409 });
  });
});
