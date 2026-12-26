import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockSealSupabase, resetSealMock } from "@/test/mocks/sealSupabaseClient";

vi.mock("@/integrations/supabase/client", () => ({ supabase: mockSealSupabase }));

import {
  clearSealSession,
  getSealSession,
  validateSealSession,
  verifySuiteAccessCode,
} from "../sealAuth";

describe("SEAL System Manager Code authentication", () => {
  beforeEach(() => {
    resetSealMock();
    localStorage.clear();
    sessionStorage.clear();
    clearSealSession();
  });

  it("accepts the correct code and creates a server-validated session", async () => {
    const result = await verifySuiteAccessCode("SuiteTestCode2026");
    expect(result.success).toBe(true);
    expect(getSealSession()?.id).toBe("suite-manager");
    expect(localStorage.getItem("__s_tk")).toBeNull();
    expect(await validateSealSession()).toBe(true);
  });

  it("rejects an incorrect code without creating a session", async () => {
    const result = await verifySuiteAccessCode("WrongCode123");
    expect(result.success).toBe(false);
    expect(result.error).toBe("Incorrect System Manager Code.");
    expect(getSealSession()).toBeNull();
    expect(await validateSealSession()).toBe(false);
  });

  it("sends access codes containing punctuation to the service", async () => {
    const invoke = vi.spyOn(mockSealSupabase.functions, "invoke");
    const result = await verifySuiteAccessCode("not-valid!");
    expect(result.success).toBe(false);
    expect(result.error).toBe("Incorrect System Manager Code.");
    expect(invoke).toHaveBeenCalledWith("seal-auth", {
      body: { action: "login", code: "not-valid!" },
    });
    expect(getSealSession()).toBeNull();
  });

  it("clears a stored session when the server no longer accepts it", async () => {
    await verifySuiteAccessCode("SuiteTestCode2026");
    resetSealMock();
    expect(await validateSealSession()).toBe(false);
    expect(getSealSession()).toBeNull();
  });
});
