import { Hono } from "hono";
import type { Context } from "hono";
import { zValidator } from "@hono/zod-validator";
import type { Env } from "../index";
import { loadUser, verifyOrigin } from "../auth/middleware";
import { requireAdmin, requireUnlockedUser, requireUser } from "../auth/session";
import type { DbUser } from "../../db/auth-repository";
import {
  archiveTask,
  assignMember,
  claimTask,
  createTask,
  getTask,
  listMembers,
  listTasks,
  overview,
  publishTask,
  removeAssignment,
  reviewAssignment,
  startAssignment,
  submitAssignment,
  unclaimTask,
  updateAssignmentSubsidy,
  updateTask,
} from "../../db/task-repository";
import {
  assigneeInputSchema,
  createTaskSchema,
  listTaskQuerySchema,
  reviewSchema,
  submitSchema,
  updateTaskSchema,
} from "../../shared/schemas";
import { changePasswordSchema } from "../../shared/auth-schemas";
import { changeLocalPassword } from "../auth/password";
import { ApiError, jsonError } from "../errors";

export type ApiEnv = { Bindings: Env; Variables: { user: DbUser } };
export const apiRoutes = new Hono<ApiEnv>();

function assertOrigin(c: { req: { raw: Request }; env: Env }) {
  if (!verifyOrigin(c.req.raw, c.env.PUBLIC_ORIGIN)) {
    throw new ApiError(403, "invalid_origin", "请求来源不受信任");
  }
}

async function visibleTask(c: Context<ApiEnv>, taskId: string) {
  const user = await requireUnlockedUser(c);
  const task = await getTask(c.env.DB, taskId);
  if (!task) throw new ApiError(404, "task_not_found", "任务不存在");
  if (user.role === "admin") return task;
  const isAssigned = task.assignments.some((assignment) => assignment.userId === user.id);
  if (!isAssigned && !(task.claimable && task.status !== "completed" && task.status !== "archived")) {
    throw new ApiError(404, "task_not_found", "任务不存在");
  }
  return task;
}

apiRoutes.use("*", loadUser);
apiRoutes.use("/tasks/*", async (c, next) => {
  if (["POST", "PATCH", "DELETE", "PUT"].includes(c.req.method)) assertOrigin(c);
  await next();
});

apiRoutes.get("/me", async (c) => {
  const user = await requireUser(c);
  return c.json({
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
  });
});

apiRoutes.post("/auth/password/change", zValidator("json", changePasswordSchema), async (c) => {
  assertOrigin(c);
  const user = await requireUser(c);
  const input = c.req.valid("json");
  await changeLocalPassword(c.env.DB, user, input.currentPassword, input.newPassword);
  return c.json({ ok: true });
});

apiRoutes.get("/overview", async (c) => {
  const user = await requireUnlockedUser(c);
  return c.json(await overview(c.env.DB, user.id, user.role === "admin"));
});

apiRoutes.get("/members", async (c) => {
  await requireAdmin(c);
  const query = c.req.query("q") ?? "";
  return c.json({ members: await listMembers(c.env.DB, query) });
});

apiRoutes.get("/tasks", async (c) => {
  const user = await requireUnlockedUser(c);
  const parsed = listTaskQuerySchema.safeParse(Object.fromEntries(new URL(c.req.url).searchParams.entries()));
  if (!parsed.success) throw new ApiError(422, "invalid_query", "任务筛选条件无效");
  const tasks = await listTasks(c.env.DB, {
    ...parsed.data,
    userId: user.id,
    isAdmin: user.role === "admin",
  });
  return c.json({ tasks });
});

apiRoutes.get("/tasks/:id", async (c) => c.json(await visibleTask(c, c.req.param("id"))));

apiRoutes.post("/tasks", zValidator("json", createTaskSchema), async (c) => {
  assertOrigin(c);
  const user = await requireAdmin(c);
  const taskId = await createTask(c.env.DB, user.id, c.req.valid("json"));
  return c.json({ taskId }, 201);
});

apiRoutes.patch("/tasks/:id", zValidator("json", updateTaskSchema), async (c) => {
  assertOrigin(c);
  const user = await requireAdmin(c);
  await updateTask(c.env.DB, user.id, c.req.param("id"), c.req.valid("json"));
  return c.json({ ok: true });
});

apiRoutes.post("/tasks/:id/publish", async (c) => {
  assertOrigin(c);
  const user = await requireAdmin(c);
  await publishTask(c.env.DB, user.id, c.req.param("id"));
  return c.json({ ok: true });
});

apiRoutes.post("/tasks/:id/archive", async (c) => {
  assertOrigin(c);
  const user = await requireAdmin(c);
  await archiveTask(c.env.DB, user.id, c.req.param("id"));
  return c.json({ ok: true });
});

apiRoutes.post("/tasks/:id/assignees", zValidator("json", assigneeInputSchema), async (c) => {
  assertOrigin(c);
  const user = await requireAdmin(c);
  const input = c.req.valid("json");
  await assignMember(c.env.DB, user.id, c.req.param("id"), input.userId, input.memberSubsidyCents);
  return c.json({ ok: true }, 201);
});

apiRoutes.patch("/tasks/:id/assignees/:userId", zValidator("json", assigneeInputSchema.pick({ memberSubsidyCents: true })), async (c) => {
  assertOrigin(c);
  const user = await requireAdmin(c);
  const input = c.req.valid("json");
  await updateAssignmentSubsidy(
    c.env.DB,
    user.id,
    c.req.param("id"),
    c.req.param("userId"),
    input.memberSubsidyCents ?? null,
  );
  return c.json({ ok: true });
});

apiRoutes.delete("/tasks/:id/assignees/:userId", async (c) => {
  assertOrigin(c);
  const user = await requireAdmin(c);
  await removeAssignment(c.env.DB, user.id, c.req.param("id"), c.req.param("userId"));
  return c.json({ ok: true });
});

apiRoutes.post("/tasks/:id/claim", async (c) => {
  assertOrigin(c);
  const user = await requireUnlockedUser(c);
  if (user.role !== "member") throw new ApiError(403, "forbidden", "管理员不需要认领任务");
  await claimTask(c.env.DB, user.id, c.req.param("id"));
  return c.json({ ok: true }, 201);
});

apiRoutes.post("/tasks/:id/unclaim", async (c) => {
  assertOrigin(c);
  const user = await requireUnlockedUser(c);
  await unclaimTask(c.env.DB, user.id, c.req.param("id"));
  return c.json({ ok: true });
});

apiRoutes.post("/tasks/:id/assignees/me/start", async (c) => {
  assertOrigin(c);
  const user = await requireUnlockedUser(c);
  await startAssignment(c.env.DB, user.id, c.req.param("id"));
  return c.json({ ok: true });
});

apiRoutes.post("/tasks/:id/assignees/me/submit", zValidator("json", submitSchema), async (c) => {
  assertOrigin(c);
  const user = await requireUnlockedUser(c);
  await submitAssignment(c.env.DB, user.id, c.req.param("id"), c.req.valid("json").note);
  return c.json({ ok: true });
});

apiRoutes.post("/tasks/:id/assignees/:userId/review", zValidator("json", reviewSchema), async (c) => {
  assertOrigin(c);
  const user = await requireAdmin(c);
  const input = c.req.valid("json");
  if (input.decision === "reject" && !input.note) {
    throw new ApiError(422, "review_note_required", "驳回时必须填写原因");
  }
  await reviewAssignment(
    c.env.DB,
    user.id,
    c.req.param("id"),
    c.req.param("userId"),
    input.decision,
    input.note,
  );
  return c.json({ ok: true });
});

apiRoutes.onError((error) => jsonError(error));
