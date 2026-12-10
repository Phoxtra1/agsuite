import { describe, expect, it } from "vitest";
import { formatAuthError } from "../auth";

describe("registration security errors", () => {
  it("recognizes the backend weak-password code without hiding rejection", () => {
    expect(formatAuthError({ code: "weak_password", message: "Password rejected" })).toContain("Choose a different, unique password");
  });

  it("recognizes the reported weak-password error without a code", () => {
    expect(formatAuthError({ message: "Password is known to be weak and easy to guess, please choose a different one" })).toContain("Do not reuse your System Manager Code");
  });

  it("keeps unrelated registration failures visible", () => {
    expect(formatAuthError({ message: "Signup is unavailable" })).toBe("Signup is unavailable");
  });
});