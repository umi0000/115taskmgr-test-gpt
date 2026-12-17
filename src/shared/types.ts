export type Role = "admin" | "member";
export type UserStatus = "active" | "disabled";
export type TaskPriority = "low" | "normal" | "high" | "urgent";
export type TaskStatus = "draft" | "open" | "in_progress" | "in_review" | "completed" | "archived";
export type AssignmentSource = "admin" | "self_claim";
export type AssignmentStatus = "assigned" | "in_progress" | "submitted" | "approved" | "rejected";

export interface CurrentUser {
  id: string;
  keycloakSub: string;
  email: string;
  displayName: string;
  role: Role;
  mustChangePassword: boolean;
}

export interface TaskAssignment {
  taskId: string;
  userId: string;
  displayName: string;
  email: string;
  source: AssignmentSource;
  status: AssignmentStatus;
  memberSubsidyCents: number | null;
  effectiveSubsidyCents: number;
  approvedSubsidyCents: number | null;
  reviewNote: string | null;
  assignedAt: string;
  startedAt: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
}

export interface TaskSummary {
  id: string;
  title: string;
  description: string;
  priority: TaskPriority;
  status: TaskStatus;
  claimable: boolean;
  dueAt: string | null;
  baseSubsidyCents: number;
  assigneeCount: number;
  assignees: Array<Pick<TaskAssignment, "userId" | "displayName" | "status" | "source">>;
  updatedAt: string;
}
