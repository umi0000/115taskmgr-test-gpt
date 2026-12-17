import type { TaskStatus } from "../shared/types";

interface AssignmentState {
  status: "assigned" | "in_progress" | "submitted" | "approved" | "rejected";
}

export function deriveTaskStatus(
  publishedAt: string | null,
  archivedAt: string | null,
  assignments: AssignmentState[],
): TaskStatus {
  if (archivedAt) return "archived";
  if (!publishedAt) return "draft";
  if (assignments.length === 0) return "open";
  if (assignments.every((assignment) => assignment.status === "approved")) return "completed";
  if (assignments.some((assignment) => assignment.status === "submitted")) return "in_review";
  return "in_progress";
}

export function effectiveSubsidy(baseSubsidyCents: number, memberSubsidyCents: number | null): number {
  return memberSubsidyCents ?? baseSubsidyCents;
}
