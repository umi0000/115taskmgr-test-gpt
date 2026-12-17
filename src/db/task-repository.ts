import { effectiveSubsidy } from "./task-state";
import type {
  AssignmentSource,
  AssignmentStatus,
  TaskAssignment,
  TaskPriority,
  TaskStatus,
  TaskSummary,
} from "../shared/types";
import { newId, nowIso } from "../shared/ids";
import { ApiError } from "../worker/errors";

export interface CreateTaskInput {
  title: string;
  description: string;
  priority: TaskPriority;
  dueAt: string | null;
  baseSubsidyCents: number;
  claimable: boolean;
  assignees: Array<{ userId: string; memberSubsidyCents: number | null }>;
}

export interface UpdateTaskInput {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  dueAt?: string | null;
  baseSubsidyCents?: number;
  claimable?: boolean;
}

interface TaskDbRow {
  id: string;
  title: string;
  description: string;
  priority: TaskPriority;
  status: TaskStatus;
  claimable: number;
  due_at: string | null;
  base_subsidy_cents: number;
  created_by: string;
  updated_by: string;
  published_at: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  assignee_count: number;
}

interface AssignmentDbRow {
  task_id: string;
  user_id: string;
  display_name: string;
  email: string;
  source: AssignmentSource;
  status: AssignmentStatus;
  member_subsidy_cents: number | null;
  approved_subsidy_cents: number | null;
  review_note: string | null;
  assigned_at: string;
  started_at: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
}

function mapAssignment(row: AssignmentDbRow, baseSubsidyCents: number): TaskAssignment {
  return {
    taskId: row.task_id,
    userId: row.user_id,
    displayName: row.display_name,
    email: row.email,
    source: row.source,
    status: row.status,
    memberSubsidyCents: row.member_subsidy_cents,
    effectiveSubsidyCents: effectiveSubsidy(baseSubsidyCents, row.member_subsidy_cents),
    approvedSubsidyCents: row.approved_subsidy_cents,
    reviewNote: row.review_note,
    assignedAt: row.assigned_at,
    startedAt: row.started_at,
    submittedAt: row.submitted_at,
    reviewedAt: row.reviewed_at,
  };
}

function mapSummary(row: TaskDbRow): TaskSummary {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    priority: row.priority,
    status: row.status,
    claimable: row.claimable === 1,
    dueAt: row.due_at,
    baseSubsidyCents: row.base_subsidy_cents,
    assigneeCount: row.assignee_count,
    assignees: [],
    updatedAt: row.updated_at,
  };
}

function taskStatusUpdate(db: D1Database, taskId: string, updatedAt: string) {
  return db
    .prepare(
      `UPDATE tasks
       SET status = CASE
         WHEN archived_at IS NOT NULL THEN 'archived'
         WHEN published_at IS NULL THEN 'draft'
         WHEN NOT EXISTS (SELECT 1 FROM task_assignees WHERE task_id = ?1) THEN 'open'
         WHEN NOT EXISTS (SELECT 1 FROM task_assignees WHERE task_id = ?1 AND status <> 'approved') THEN 'completed'
         WHEN EXISTS (SELECT 1 FROM task_assignees WHERE task_id = ?1 AND status = 'submitted') THEN 'in_review'
         ELSE 'in_progress'
       END,
       updated_at = ?2
       WHERE id = ?1`,
    )
    .bind(taskId, updatedAt);
}

function eventStatement(
  db: D1Database,
  taskId: string,
  actorUserId: string,
  eventType: string,
  payload: Record<string, unknown> = {},
) {
  return db
    .prepare(
      `INSERT INTO task_events (id, task_id, actor_user_id, event_type, payload_json)
       VALUES (?1, ?2, ?3, ?4, ?5)`,
    )
    .bind(newId(), taskId, actorUserId, eventType, JSON.stringify(payload));
}

export async function getTask(db: D1Database, taskId: string) {
  const task = await db
    .prepare(
      `SELECT t.*, COUNT(ta.user_id) AS assignee_count
       FROM tasks t LEFT JOIN task_assignees ta ON ta.task_id = t.id
       WHERE t.id = ?1 GROUP BY t.id`,
    )
    .bind(taskId)
    .first<TaskDbRow>();
  if (!task) return null;

  const assignments = await db
    .prepare(
      `SELECT ta.task_id, ta.user_id, u.display_name, u.email, ta.source, ta.status,
              ta.member_subsidy_cents, ta.approved_subsidy_cents, ta.review_note,
              ta.assigned_at, ta.started_at, ta.submitted_at, ta.reviewed_at
       FROM task_assignees ta JOIN users u ON u.id = ta.user_id
       WHERE ta.task_id = ?1 ORDER BY ta.assigned_at ASC`,
    )
    .bind(taskId)
    .all<AssignmentDbRow>();

  return {
    ...mapSummary(task),
    publishedAt: task.published_at,
    archivedAt: task.archived_at,
    createdBy: task.created_by,
    updatedBy: task.updated_by,
    createdAt: task.created_at,
    assignments: assignments.results.map((row) => mapAssignment(row, task.base_subsidy_cents)),
  };
}

export async function listTasks(
  db: D1Database,
  input: {
    userId: string;
    isAdmin: boolean;
    view: "all" | "mine" | "available";
    status?: TaskStatus;
    priority?: TaskPriority;
    assignee?: string;
    q?: string;
    dueBefore?: string;
    dueAfter?: string;
    limit: number;
  },
): Promise<TaskSummary[]> {
  const conditions = ["t.status <> 'archived'"];
  const values: Array<string | number> = [];
  if (input.view === "available") {
    conditions.push("t.claimable = 1");
    conditions.push("NOT EXISTS (SELECT 1 FROM task_assignees mine WHERE mine.task_id = t.id AND mine.user_id = ?)");
    values.push(input.userId);
  } else if (!input.isAdmin || input.view === "mine") {
    conditions.push("EXISTS (SELECT 1 FROM task_assignees mine WHERE mine.task_id = t.id AND mine.user_id = ?)");
    values.push(input.userId);
  }
  if (input.status) {
    conditions.push("t.status = ?");
    values.push(input.status);
  }
  if (input.priority) {
    conditions.push("t.priority = ?");
    values.push(input.priority);
  }
  if (input.assignee) {
    conditions.push("EXISTS (SELECT 1 FROM task_assignees filter_assignee WHERE filter_assignee.task_id = t.id AND filter_assignee.user_id = ?)");
    values.push(input.assignee);
  }
  if (input.q) {
    conditions.push("(t.title LIKE ? OR t.description LIKE ?)");
    values.push(`%${input.q}%`, `%${input.q}%`);
  }
  if (input.dueBefore) {
    conditions.push("t.due_at IS NOT NULL AND t.due_at <= ?");
    values.push(input.dueBefore);
  }
  if (input.dueAfter) {
    conditions.push("t.due_at IS NOT NULL AND t.due_at >= ?");
    values.push(input.dueAfter);
  }
  values.push(input.limit);
  const rows = await db
    .prepare(
      `SELECT t.*, COUNT(ta.user_id) AS assignee_count
       FROM tasks t LEFT JOIN task_assignees ta ON ta.task_id = t.id
       WHERE ${conditions.join(" AND ")}
       GROUP BY t.id ORDER BY t.updated_at DESC LIMIT ?`,
    )
    .bind(...values)
    .all<TaskDbRow>();
  return rows.results.map(mapSummary);
}

export async function listMembers(db: D1Database, search = "", limit = 50) {
  const pattern = `%${search}%`;
  const rows = await db
    .prepare(
      `SELECT id, email, display_name, role, last_login_at
       FROM users WHERE status = 'active' AND (display_name LIKE ?1 OR email LIKE ?1)
       ORDER BY display_name ASC LIMIT ?2`,
    )
    .bind(pattern, limit)
    .all<{ id: string; email: string; display_name: string; role: string; last_login_at: string | null }>();
  return rows.results;
}

export async function overview(db: D1Database, userId: string, isAdmin: boolean) {
  const scope = isAdmin ? "1 = 1" : "EXISTS (SELECT 1 FROM task_assignees mine WHERE mine.task_id = tasks.id AND mine.user_id = ?1)";
  const params = isAdmin ? [] : [userId];
  const counts = await db
    .prepare(
      `SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'open' AND claimable = 1 THEN 1 ELSE 0 END) AS available,
        SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) AS in_progress,
        SUM(CASE WHEN status = 'in_review' THEN 1 ELSE 0 END) AS in_review,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed
       FROM tasks WHERE status <> 'archived' AND ${scope}`,
    )
    .bind(...params)
    .first<{ total: number; available: number; in_progress: number; in_review: number; completed: number }>();
  const subsidy = await db
    .prepare(
      `SELECT COALESCE(SUM(COALESCE(ta.approved_subsidy_cents, ta.member_subsidy_cents, t.base_subsidy_cents)), 0) AS approved_subsidy_cents
       FROM task_assignees ta JOIN tasks t ON t.id = ta.task_id
       WHERE ta.status = 'approved' AND ${isAdmin ? "1 = 1" : "ta.user_id = ?1"}`,
    )
    .bind(...params)
    .first<{ approved_subsidy_cents: number }>();
  return {
    total: counts?.total ?? 0,
    available: counts?.available ?? 0,
    inProgress: counts?.in_progress ?? 0,
    inReview: counts?.in_review ?? 0,
    completed: counts?.completed ?? 0,
    approvedSubsidyCents: subsidy?.approved_subsidy_cents ?? 0,
  };
}

export async function createTask(db: D1Database, actorUserId: string, input: CreateTaskInput) {
  const taskId = newId();
  const timestamp = nowIso();
  const statements = [
    db
      .prepare(
        `INSERT INTO tasks (id, title, description, priority, status, claimable, due_at, base_subsidy_cents, created_by, updated_by, updated_at)
         VALUES (?1, ?2, ?3, ?4, 'draft', ?5, ?6, ?7, ?8, ?8, ?9)`,
      )
      .bind(
        taskId,
        input.title,
        input.description,
        input.priority,
        input.claimable ? 1 : 0,
        input.dueAt,
        input.baseSubsidyCents,
        actorUserId,
        timestamp,
      ),
    ...input.assignees.map((assignee) =>
      db
        .prepare(
          `INSERT INTO task_assignees (task_id, user_id, source, member_subsidy_cents)
           VALUES (?1, ?2, 'admin', ?3)`,
        )
        .bind(taskId, assignee.userId, assignee.memberSubsidyCents),
    ),
    eventStatement(db, taskId, actorUserId, "created", { assigneeCount: input.assignees.length }),
  ];
  await db.batch(statements);
  return taskId;
}

export async function updateTask(db: D1Database, actorUserId: string, taskId: string, input: UpdateTaskInput) {
  const fields: string[] = [];
  const values: Array<string | number | null> = [];
  if (input.title !== undefined) {
    fields.push("title = ?");
    values.push(input.title);
  }
  if (input.description !== undefined) {
    fields.push("description = ?");
    values.push(input.description);
  }
  if (input.priority !== undefined) {
    fields.push("priority = ?");
    values.push(input.priority);
  }
  if (input.dueAt !== undefined) {
    fields.push("due_at = ?");
    values.push(input.dueAt);
  }
  if (input.baseSubsidyCents !== undefined) {
    fields.push("base_subsidy_cents = ?");
    values.push(input.baseSubsidyCents);
  }
  if (input.claimable !== undefined) {
    fields.push("claimable = ?");
    values.push(input.claimable ? 1 : 0);
  }
  if (fields.length === 0) return;
  const timestamp = nowIso();
  const result = await db
    .prepare(
      `UPDATE tasks SET ${fields.join(", ")}, updated_by = ?, updated_at = ?
       WHERE id = ? AND status NOT IN ('completed', 'archived')`,
    )
    .bind(...values, actorUserId, timestamp, taskId)
    .run();
  if (result.meta.changes !== 1) throw new ApiError(409, "task_not_editable", "任务当前状态不允许编辑");
  await db
    .prepare(
      `INSERT INTO task_events (id, task_id, actor_user_id, event_type, payload_json)
       VALUES (?1, ?2, ?3, 'updated', ?4)`,
    )
    .bind(newId(), taskId, actorUserId, JSON.stringify(input))
    .run();
}

export async function publishTask(db: D1Database, actorUserId: string, taskId: string) {
  const timestamp = nowIso();
  const result = await db
    .prepare(
      `UPDATE tasks SET published_at = COALESCE(published_at, ?1), updated_by = ?2, updated_at = ?1
       WHERE id = ?3 AND status = 'draft'`,
    )
    .bind(timestamp, actorUserId, taskId)
    .run();
  if (result.meta.changes !== 1) throw new ApiError(409, "task_not_publishable", "任务当前状态不能发布");
  await db.batch([
    taskStatusUpdate(db, taskId, timestamp),
    eventStatement(db, taskId, actorUserId, "published"),
  ]);
}

export async function archiveTask(db: D1Database, actorUserId: string, taskId: string) {
  const timestamp = nowIso();
  const result = await db
    .prepare(
      `UPDATE tasks SET archived_at = ?1, status = 'archived', updated_by = ?2, updated_at = ?1
       WHERE id = ?3 AND status <> 'archived'`,
    )
    .bind(timestamp, actorUserId, taskId)
    .run();
  if (result.meta.changes !== 1) throw new ApiError(409, "task_already_archived", "任务已经归档");
  await db
    .prepare(
      `INSERT INTO task_events (id, task_id, actor_user_id, event_type)
       VALUES (?1, ?2, ?3, 'archived')`,
    )
    .bind(newId(), taskId, actorUserId)
    .run();
}

export async function assignMember(
  db: D1Database,
  actorUserId: string,
  taskId: string,
  userId: string,
  memberSubsidyCents: number | null,
) {
  const timestamp = nowIso();
  try {
    const result = await db
      .prepare(
        `INSERT INTO task_assignees (task_id, user_id, source, member_subsidy_cents)
         SELECT ?1, ?2, 'admin', ?3
         WHERE EXISTS (SELECT 1 FROM tasks WHERE id = ?1 AND status NOT IN ('completed', 'archived'))`,
      )
      .bind(taskId, userId, memberSubsidyCents)
      .run();
    if (result.meta.changes !== 1) throw new ApiError(409, "assignee_conflict", "成员已经在该任务中或任务不可分配");
    await db.batch([
      taskStatusUpdate(db, taskId, timestamp),
      eventStatement(db, taskId, actorUserId, "assigned", { userId, memberSubsidyCents }),
    ]);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(409, "assignee_conflict", "成员已经在该任务中或任务不可分配");
  }
}

export async function updateAssignmentSubsidy(
  db: D1Database,
  actorUserId: string,
  taskId: string,
  userId: string,
  memberSubsidyCents: number | null,
) {
  const result = await db
    .prepare(
      `UPDATE task_assignees SET member_subsidy_cents = ?1
       WHERE task_id = ?2 AND user_id = ?3 AND status NOT IN ('submitted', 'approved')`,
    )
    .bind(memberSubsidyCents, taskId, userId)
    .run();
  if (result.meta.changes !== 1) throw new ApiError(409, "assignment_not_editable", "该成员的补助已进入审核或已冻结");
  await db
    .prepare(
      `INSERT INTO task_events (id, task_id, actor_user_id, event_type, payload_json)
       VALUES (?1, ?2, ?3, 'subsidy_updated', ?4)`,
    )
    .bind(newId(), taskId, actorUserId, JSON.stringify({ userId, memberSubsidyCents }))
    .run();
}

export async function removeAssignment(db: D1Database, actorUserId: string, taskId: string, userId: string) {
  const result = await db
    .prepare(
      `DELETE FROM task_assignees WHERE task_id = ?1 AND user_id = ?2 AND status IN ('assigned', 'rejected')`,
    )
    .bind(taskId, userId)
    .run();
  if (result.meta.changes !== 1) throw new ApiError(409, "assignment_not_removable", "该成员当前状态不能移除");
  await db.batch([
    taskStatusUpdate(db, taskId, nowIso()),
    eventStatement(db, taskId, actorUserId, "unassigned", { userId }),
  ]);
}

export async function claimTask(db: D1Database, userId: string, taskId: string) {
  const timestamp = nowIso();
  try {
    const result = await db
      .prepare(
        `INSERT INTO task_assignees (task_id, user_id, source, status)
         SELECT ?1, ?2, 'self_claim', 'assigned'
         FROM tasks WHERE id = ?1 AND claimable = 1 AND status NOT IN ('completed', 'archived')`,
      )
      .bind(taskId, userId)
      .run();
    if (result.meta.changes !== 1) throw new ApiError(409, "claim_conflict", "任务已被你认领或当前不可认领");
    await db.batch([
      taskStatusUpdate(db, taskId, timestamp),
      eventStatement(db, taskId, userId, "claimed"),
    ]);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(409, "claim_conflict", "任务已被你认领或当前不可认领");
  }
}

export async function unclaimTask(db: D1Database, userId: string, taskId: string) {
  const result = await db
    .prepare(
      `DELETE FROM task_assignees WHERE task_id = ?1 AND user_id = ?2 AND status = 'assigned' AND source = 'self_claim'`,
    )
    .bind(taskId, userId)
    .run();
  if (result.meta.changes !== 1) throw new ApiError(409, "claim_not_removable", "当前状态不能取消认领");
  await db.batch([
    taskStatusUpdate(db, taskId, nowIso()),
    eventStatement(db, taskId, userId, "unclaimed"),
  ]);
}

export async function startAssignment(db: D1Database, userId: string, taskId: string) {
  const timestamp = nowIso();
  const result = await db
    .prepare(
      `UPDATE task_assignees SET status = 'in_progress', started_at = COALESCE(started_at, ?1)
       WHERE task_id = ?2 AND user_id = ?3 AND status IN ('assigned', 'rejected')`,
    )
    .bind(timestamp, taskId, userId)
    .run();
  if (result.meta.changes !== 1) throw new ApiError(409, "assignment_not_startable", "当前状态不能开始处理");
  await db.batch([
    taskStatusUpdate(db, taskId, timestamp),
    eventStatement(db, taskId, userId, "started"),
  ]);
}

export async function submitAssignment(db: D1Database, userId: string, taskId: string, note: string) {
  const timestamp = nowIso();
  const result = await db
    .prepare(
      `UPDATE task_assignees SET status = 'submitted', submitted_at = ?1, review_note = ?2
       WHERE task_id = ?3 AND user_id = ?4 AND status IN ('assigned', 'in_progress', 'rejected')`,
    )
    .bind(timestamp, note || null, taskId, userId)
    .run();
  if (result.meta.changes !== 1) throw new ApiError(409, "assignment_not_submittable", "当前状态不能提交完成");
  await db.batch([
    taskStatusUpdate(db, taskId, timestamp),
    eventStatement(db, taskId, userId, "submitted", { note }),
  ]);
}

export async function reviewAssignment(
  db: D1Database,
  actorUserId: string,
  taskId: string,
  userId: string,
  decision: "approve" | "reject",
  note: string,
) {
  const timestamp = nowIso();
  const approvedAmount = decision === "approve" ? "COALESCE(member_subsidy_cents, (SELECT base_subsidy_cents FROM tasks WHERE id = ?2))" : "approved_subsidy_cents";
  const result = await db
    .prepare(
      `UPDATE task_assignees SET
         status = ?1,
         approved_subsidy_cents = ${approvedAmount},
         reviewed_at = ?3,
         reviewed_by = ?4,
         review_note = ?5
       WHERE task_id = ?2 AND user_id = ?6 AND status = 'submitted'`,
    )
    .bind(decision === "approve" ? "approved" : "rejected", taskId, timestamp, actorUserId, note || null, userId)
    .run();
  if (result.meta.changes !== 1) throw new ApiError(409, "assignment_not_reviewable", "该成员当前没有待审核提交");
  await db.batch([
    taskStatusUpdate(db, taskId, timestamp),
    eventStatement(db, taskId, actorUserId, decision === "approve" ? "approved" : "rejected", { userId, note }),
  ]);
}
