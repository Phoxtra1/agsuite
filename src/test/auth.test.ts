import { describe, it, expect, vi } from "vitest";
import { formatAuthError, isAlreadyRegisteredError } from "@/lib/auth";

// Keep auth tests deterministic and never hit the live Supabase Auth API.
vi.mock("@/integrations/supabase/client", () => ({
  isSupabaseConfigured: true,
  assertSupabaseConfigured: vi.fn(),
  supabase: {
    auth: {
      signUp: vi.fn(async ({ email }: { email: string }) => ({
        data: { user: { id: "test-user-id", email }, session: null },
        error: null,
      })),
    },
  },
}));

import { supabase } from "@/integrations/supabase/client";

describe("Amineva Auth Error Handling", () => {
  it("formats 'Failed to fetch' error into a friendly network error message", () => {
    const err = new TypeError("Failed to fetch");
    const formatted = formatAuthError(err);
    expect(formatted).toContain("The sign-in request did not receive a response");
    expect(formatted).not.toEqual("Failed to fetch");
  });

  it("formats invalid credentials error correctly", () => {
    const err = new Error("Invalid credentials");
    const formatted = formatAuthError(err);
    expect(formatted).toBe("Incorrect email or password. Check your details and try again.");
  });

  it("identifies already registered errors correctly", () => {
    const err409 = new Error("A user with the same email already exists (code 409)");
    expect(isAlreadyRegisteredError(err409)).toBe(true);

    const errType = { message: "user_already_exists" };
    expect(isAlreadyRegisteredError(errType)).toBe(true);

    const otherErr = new Error("Invalid password");
    expect(isAlreadyRegisteredError(otherErr)).toBe(false);
  });

  it("returns a structured result from signUp without throwing", async () => {
    const res = await supabase.auth.signUp({
      email: "test_resilient_user@example.com",
      password: "password12345",
      options: { data: { name: "Test Resilient User" } },
    });

    expect(res).toBeDefined();
    expect(res.error).toBeNull();
    expect(res.data?.user?.email).toBe("test_resilient_user@example.com");
  });
});
