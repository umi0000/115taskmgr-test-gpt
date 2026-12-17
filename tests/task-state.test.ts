import { describe, expect, it } from "vitest";
import { deriveTaskStatus, effectiveSubsidy } from "../src/db/task-state";

describe("task state", () => {
  it("derives the lifecycle from publication and assignments", () => {
    expect(deriveTaskStatus(null, null, [])).toBe("draft");
    expect(deriveTaskStatus("2026-01-01T00:00:00.000Z", null, [])).toBe("open");
    expect(deriveTaskStatus("2026-01-01T00:00:00.000Z", null, [{ status: "in_progress" }])).toBe("in_progress");
    expect(deriveTaskStatus("2026-01-01T00:00:00.000Z", null, [{ status: "submitted" }, { status: "approved" }])).toBe("in_review");
    expect(deriveTaskStatus("2026-01-01T00:00:00.000Z", null, [{ status: "approved" }, { status: "approved" }])).toBe("completed");
    expect(deriveTaskStatus("2026-01-01T00:00:00.000Z", "2026-01-02T00:00:00.000Z", [])).toBe("archived");
  });

  it("uses a member override when present", () => {
    expect(effectiveSubsidy(10_000, null)).toBe(10_000);
    expect(effectiveSubsidy(10_000, 12_000)).toBe(12_000);
  });
});
