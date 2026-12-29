import { describe, expect, it } from "vitest";
import { classifyAuthError, formatAuthError } from "../auth";

describe("authentication error classification", () => {
  it("identifies an incorrect email/password response from Supabase", () => {
    expect(classifyAuthError({
      name: "AuthApiError",
      code: "invalid_credentials",
      status: 400,
      message: "Invalid login credentials",
    })).toBe("invalid-credentials");
    expect(formatAuthError({ code: "invalid_credentials", status: 400, message: "Invalid login credentials" }))
      .toBe("Incorrect email or password. Check your details and try again.");
  });

  it("identifies rate limiting from the HTTP status", () => {
    expect(classifyAuthError({ name: "AuthApiError", status: 429, message: "Too many requests" }))
      .toBe("rate-limited");
  });

  it("identifies an Auth backend server error from the HTTP status", () => {
    expect(classifyAuthError({ name: "AuthRetryableFetchError", status: 503, message: "Service unavailable" }))
      .toBe("server-unavailable");
    expect(formatAuthError({ status: 503, message: "Service unavailable" }))
      .toContain("HTTP 503");
  });

  it("identifies a browser-level fetch failure separately from bad credentials", () => {
    expect(classifyAuthError({ name: "AuthRetryableFetchError", status: 0, message: "Failed to fetch" }))
      .toBe("network");
  });

  it("keeps duplicate-account registration feedback understandable", () => {
    expect(formatAuthError({
      name: "AuthApiError",
      code: "user_already_exists",
      status: 422,
      message: "User already registered",
    })).toContain("already registered");
  });

  it("recognizes the backend weak-password code without hiding rejection", () => {
    expect(formatAuthError({ code: "weak_password", message: "Password rejected" }))
      .toContain("Choose a different, unique password");
  });

  it("recognizes the reported weak-password error without a code", () => {
    expect(formatAuthError({ message: "Password is known to be weak and easy to guess, please choose a different one" }))
      .toContain("Do not reuse your System Manager Code");
  });

  it("keeps unrelated registration failures visible", () => {
    expect(formatAuthError({ message: "Signup is unavailable" })).toBe("Signup is unavailable");
  });
});
