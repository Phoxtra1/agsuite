import { describe, expect, it } from "vitest";
import { probeSucceeded } from "../auth/diagnostics";

describe("diagnostic read checks", () => {
  it("does not report a failed request as healthy", () => {
    expect(probeSucceeded({ data: [], error: { message: "Network unavailable" } })).toBe(false);
  });
  it("does not treat a generated URL as a storage read", () => {
    expect(probeSucceeded({ data: { publicUrl: "https://example.test/file" }, error: null })).toBe(false);
  });
  it("accepts a completed permitted empty read", () => {
    expect(probeSucceeded({ data: [], error: null })).toBe(true);
  });
});