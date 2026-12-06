import { afterEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { PUBLIC_AUTH_PAUSED, publicEntryPath, TEMPORARY_WORKSPACE_SCOPE } from "@/lib/auth/availability";
import { WorkspaceGate, useWorkspaceSession } from "@/components/workspace/WorkspaceGate";
import { getWorkspaceUser, setWorkspaceUser } from "@/lib/workspace/scope";
import { isWorkspaceOfflineMode } from "@/lib/workspace/localAccess";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => { throw new Error("Public access must not request authentication"); } }));

afterEach(() => { document.body.innerHTML = ""; });

describe("temporary public access", () => {
  it("requires sign-in now that the temporary pause is lifted", () => {
    expect(PUBLIC_AUTH_PAUSED).toBe(false);
  });

  it("bypasses sign-in links without permitting external or admin redirects", () => {
    expect(publicEntryPath("/workspace/docs")).toBe("/workspace/docs");
    expect(publicEntryPath("/workspace")).toBe("/workspace");
    expect(publicEntryPath("https://example.com")).toBe("/info-discovery");
    expect(publicEntryPath("/suite/console")).toBe("/info-discovery");
  });
});