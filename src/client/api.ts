import type { CurrentUser, TaskAssignment, TaskPriority, TaskStatus, TaskSummary } from "../shared/types";

export interface OverviewData {
  total: number;
  available: number;
  inProgress: number;
  inReview: number;
  completed: number;
  approvedSubsidyCents: number;
}

export interface TaskDetail extends TaskSummary {
  publishedAt: string | null;
  archivedAt: string | null;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  assignments: TaskAssignment[];
}

export interface Member {
  id: string;
  email: string;
  display_name: string;
  role: string;
  last_login_at: string | null;
}

export class ApiClientError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
    this.name = "ApiClientError";
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { ...(init?.body ? { "content-type": "application/json" } : {}), ...init?.headers },
  });
  const payload = (await response.json().catch(() => null)) as { code?: string; message?: string } | T | null;
  if (!response.ok) {
    const error = payload && typeof payload === "object" && "message" in payload ? payload : null;
    throw new ApiClientError(response.status, error?.code ?? "request_failed", error?.message ?? "请求失败");
  }
  return payload as T;
}

export function getMe(): Promise<CurrentUser> {
  return apiFetch<CurrentUser>("/api/me");
}

export function loginWithPassword(username: string, password: string): Promise<{ ok: true; mustChangePassword: boolean }> {
  return apiFetch<{ ok: true; mustChangePassword: boolean }>("/auth/password/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
}

export function changePassword(currentPassword: string, newPassword: string): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>("/api/auth/password/change", {
    method: "POST",
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export function getOverview(): Promise<OverviewData> {
  return apiFetch<OverviewData>("/api/overview");
}

export function getTasks(params: Record<string, string | undefined>): Promise<{ tasks: TaskSummary[] }> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  return apiFetch<{ tasks: TaskSummary[] }>(`/api/tasks?${query.toString()}`);
}

export function getTask(id: string): Promise<TaskDetail> {
  return apiFetch<TaskDetail>(`/api/tasks/${id}`);
}

export function getMembers(): Promise<{ members: Member[] }> {
  return apiFetch<{ members: Member[] }>("/api/members");
}

export interface CreateTaskPayload {
  title: string;
  description: string;
  priority: TaskPriority;
  dueAt: string | null;
  baseSubsidyCents: number;
  claimable: boolean;
  assignees: Array<{ userId: string; memberSubsidyCents: number | null }>;
}

export function createTask(payload: CreateTaskPayload): Promise<{ taskId: string }> {
  return apiFetch<{ taskId: string }>("/api/tasks", { method: "POST", body: JSON.stringify(payload) });
}

export function updateTask(id: string, payload: Partial<CreateTaskPayload>): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>(`/api/tasks/${id}`, { method: "PATCH", body: JSON.stringify(payload) });
}

export function taskAction(id: string, action: "publish" | "archive" | "claim" | "unclaim"): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>(`/api/tasks/${id}/${action}`, { method: "POST" });
}

export function assignmentAction(id: string, action: "start" | "submit", note = ""): Promise<{ ok: true }> {
  const path = action === "start" ? `/api/tasks/${id}/assignees/me/start` : `/api/tasks/${id}/assignees/me/submit`;
  return apiFetch<{ ok: true }>(path, { method: "POST", body: JSON.stringify({ note }) });
}

export function assignMember(
  taskId: string,
  userId: string,
  memberSubsidyCents: number | null,
): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>(`/api/tasks/${taskId}/assignees`, {
    method: "POST",
    body: JSON.stringify({ userId, memberSubsidyCents }),
  });
}

export function reviewAssignment(
  taskId: string,
  userId: string,
  decision: "approve" | "reject",
  note: string,
): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>(`/api/tasks/${taskId}/assignees/${userId}/review`, {
    method: "POST",
    body: JSON.stringify({ decision, note }),
  });
}

export function logout(): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>("/auth/logout", { method: "POST" });
}

export const statusLabels: Record<TaskStatus, string> = {
  draft: "草稿",
  open: "可认领",
  in_progress: "进行中",
  in_review: "待审核",
  completed: "已完成",
  archived: "已归档",
};

export const priorityLabels: Record<TaskPriority, string> = {
  low: "低",
  normal: "普通",
  high: "高",
  urgent: "紧急",
};
