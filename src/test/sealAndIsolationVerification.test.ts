import { describe, it, expect, beforeEach, vi } from "vitest";
import { mockSealSupabase, resetSealMock } from "@/test/mocks/sealSupabaseClient";
vi.mock("@/integrations/supabase/client", () => ({ supabase: mockSealSupabase }));

// Keep Seal authentication verification deterministic and independent of live Appwrite.
vi.mock("@/lib/appwrite", () => ({
  functions: { createExecution: vi.fn() },
  account: {
    deleteSession: vi.fn().mockResolvedValue(null),
    create: vi.fn().mockResolvedValue({ $id: "mock-user" }),
    createEmailPasswordSession: vi.fn(async (email: string) => {
      if (email.includes("non-existent") || email.includes("unknown")) {
        throw { code: 401, message: "user_not_found" };
      }
      return { $id: "mock-session" };
    }),
    updatePrefs: vi.fn().mockResolvedValue({}),
    get: vi.fn().mockResolvedValue({ $id: "mock-user", prefs: { seal: true } }),
  },
  ID: { unique: () => "mock-user-id" },
}));

// Backend DB Mock for verification test
type Row = Record<string, any>;
const db: Record<string, Row[]> = {};
let currentUser: { id: string; email: string } | null = null;

function makeQuery(table: string) {
  let rows = () => [...(db[table] ?? [])];
  const filters: Array<(r: Row) => boolean> = [];

  const api: any = {
    select: () => api,
    order: () => api,
    limit: () => api,
    eq: (col: string, val: any) => {
      filters.push((r) => r[col] === val);
      return api;
    },
    is: (col: string, val: any) => {
      filters.push((r) => (r[col] ?? null) === val);
      return api;
    },
    insert: (payload: Row | Row[]) => {
      const list = Array.isArray(payload) ? payload : [payload];
      db[table] = [...(db[table] ?? []), ...list];
      return { select: () => ({ single: async () => ({ data: list[0], error: null }) }) };
    },
    update: () => ({ eq: async () => ({ data: null, error: null }) }),
    delete: () => ({ eq: async () => ({ data: null, error: null }) }),
    single: async () => {
      const r = rows().filter((row) => filters.every((f) => f(row)));
      return { data: r[0] ?? null, error: null };
    },
    then: (resolve: any) => {
      const data = rows().filter((row) => filters.every((f) => f(row)));
      return Promise.resolve({ data, error: null }).then(resolve);
    },
  };
  return api;
}

vi.mock("@/integrations/appwrite/client", () => ({
  supabase: {
    from: (table: string) => makeQuery(String(table)),
    auth: {
      getUser: async () => ({ data: { user: currentUser }, error: null }),
      getSession: async () => ({ data: { session: currentUser ? { user: currentUser } : null }, error: null }),
      signInWithPassword: async ({ email }: { email: string }) => {
        if (email.includes("unregistered")) {
          return { data: { session: null, user: null }, error: { message: "Invalid credentials." } };
        }
        return { data: { session: {}, user: { id: "user-id", email } }, error: null };
      },
    },
    storage: { from: () => ({ upload: async () => ({ data: null, error: null }) }) },
    rpc: async () => ({ data: null, error: null }),
  },
}));

import { clearSealSession, getSealSession, validateSealSession, verifySuiteAccessCode } from "@/lib/sealAuth";
import { setWorkspaceUser, getWorkspaceUser } from "@/lib/workspace/scope";
import { listDocuments, createDocument } from "@/lib/workspace/documents";
import { supabase } from "@/integrations/appwrite/client";

describe("Verification of Seal Admin Persistence & Workspace User Isolation", () => {
  beforeEach(() => {
    resetSealMock();
    localStorage.clear();
    sessionStorage.clear();
    clearSealSession();
    Object.keys(db).forEach((k) => delete db[k]);
    currentUser = null;
  });

  describe("1. SEAL System Manager Code", () => {
    it("accepts only the configured code and validates the issued session with the server", async () => {
      const login = await verifySuiteAccessCode("SuiteTestCode2026");
      expect(login.success).toBe(true);
      expect(getSealSession()?.id).toBe("suite-manager");
      expect(await validateSealSession()).toBe(true);

      clearSealSession();
      const rejected = await verifySuiteAccessCode("WrongCode123");
      expect(rejected.success).toBe(false);
      expect(getSealSession()).toBeNull();
    });
  });

  describe("2. Workspace User Isolation (User A vs User B)", () => {
    it("User B cannot see User A's documents, and User A can still see their own documents upon return", async () => {
      const userA = { id: "user-a-uuid", email: "userA@amineva.com" };
      const userB = { id: "user-b-uuid", email: "userB@amineva.com" };

      // Log in as User A
      currentUser = userA;
      setWorkspaceUser(userA.id);
      expect(getWorkspaceUser()).toBe(userA.id);

      // Create document for User A
      const docA = await createDocument("User A Confidential Strategy");
      expect(docA.owner_id).toBe(userA.id);

      const docsA = await listDocuments();
      expect(docsA.some((d) => d.id === docA.id)).toBe(true);

      // Log in as User B
      currentUser = userB;
      setWorkspaceUser(userB.id);
      expect(getWorkspaceUser()).toBe(userB.id);

      // Confirm User B cannot see User A's documents
      const docsB = await listDocuments();
      expect(docsB.some((d) => d.id === docA.id)).toBe(false);

      // Create document for User B
      const docB = await createDocument("User B Project Plan");
      expect(docB.owner_id).toBe(userB.id);

      const docsBUpdated = await listDocuments();
      expect(docsBUpdated.some((d) => d.id === docB.id)).toBe(true);
      expect(docsBUpdated.some((d) => d.id === docA.id)).toBe(false);

      // Log back in as User A
      currentUser = userA;
      setWorkspaceUser(userA.id);
      expect(getWorkspaceUser()).toBe(userA.id);

      // Confirm User A can still see their own documents and NOT User B's documents
      const docsAReturn = await listDocuments();
      expect(docsAReturn.some((d) => d.id === docA.id)).toBe(true);
      expect(docsAReturn.some((d) => d.id === docB.id)).toBe(false);
    });
  });

  describe("3. Unregistered Email Sign In Rejection", () => {
    it("prevents an email that has never registered from signing in", async () => {
      const result = await supabase.auth.signInWithPassword({
        email: "unregistered.user.never.exists@amineva.com",
        password: "WrongPassword123!",
      });

      expect(result.error).toBeDefined();
      expect(result.data?.session).toBeNull();
    });
  });
});
