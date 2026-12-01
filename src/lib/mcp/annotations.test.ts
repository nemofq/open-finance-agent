import { describe, expect, it } from "vitest";
import { declaresWrite } from "./annotations";

describe("declaresWrite", () => {
  it("reads a tool marked not read-only, or destructive, as a write", () => {
    expect(declaresWrite({ annotations: { readOnlyHint: false } })).toBe(true);
    expect(declaresWrite({ annotations: { destructiveHint: true } })).toBe(true);
    // Contradictory hints count as a write: the cautious reading.
    expect(declaresWrite({ annotations: { readOnlyHint: true, destructiveHint: true } })).toBe(true);
  });

  it("reads a read-only tool, and one that says nothing, as no write", () => {
    expect(declaresWrite({ annotations: { readOnlyHint: true, destructiveHint: false } })).toBe(false);
    expect(declaresWrite({ annotations: {} })).toBe(false);
    expect(declaresWrite({})).toBe(false);
  });
});
