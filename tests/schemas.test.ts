import { describe, expect, it } from "vitest";
import { createTaskSchema, reviewSchema } from "../src/shared/schemas";

describe("request schemas", () => {
  it("defaults a task to a claimable normal-priority draft", () => {
    const result = createTaskSchema.parse({ title: "品牌手册" });
    expect(result.priority).toBe("normal");
    expect(result.claimable).toBe(true);
    expect(result.baseSubsidyCents).toBe(0);
    expect(result.assignees).toEqual([]);
  });

  it("requires a reason for rejected reviews at the route boundary", () => {
    expect(reviewSchema.parse({ decision: "approve" }).note).toBe("");
    expect(reviewSchema.parse({ decision: "reject", note: "需要补充交付物" }).note).toBe("需要补充交付物");
  });
});
