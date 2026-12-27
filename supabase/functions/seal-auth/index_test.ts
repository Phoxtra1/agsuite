import { assertEquals } from "jsr:@std/assert@1";
import { handler } from "./handler.ts";

const TEST_CODE = "SuiteTestCode2026";
const TEST_SESSION_SECRET = "test-only-session-signing-key-not-a-deployed-secret";

Deno.test("browser preflight allows the Suite client identification header", async () => {
  const response = await handler(new Request("http://localhost/seal-auth", {
    method: "OPTIONS",
    headers: {
      Origin: "http://localhost:8080",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "x-amineva-client, content-type, apikey, authorization",
    },
  }));
  assertEquals(response.status, 200);
  const allowed = response.headers.get("Access-Control-Allow-Headers")?.toLowerCase().split(",").map(value => value.trim());
  for (const header of ["x-amineva-client", "content-type", "apikey", "authorization"]) {
    assertEquals(allowed?.includes(header), true);
  }
});

async function request(body: unknown) {
  return await handler(new Request("http://localhost/seal-auth", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }));
}

async function withTestSecrets(run: () => Promise<void>) {
  const originalCode = Deno.env.get("SUITE_ACCESS_CODE");
  const originalSecret = Deno.env.get("SEAL_SESSION_SECRET");
  Deno.env.set("SUITE_ACCESS_CODE", TEST_CODE);
  Deno.env.set("SEAL_SESSION_SECRET", TEST_SESSION_SECRET);
  try {
    await run();
  } finally {
    if (originalCode === undefined) Deno.env.delete("SUITE_ACCESS_CODE");
    else Deno.env.set("SUITE_ACCESS_CODE", originalCode);
    if (originalSecret === undefined) Deno.env.delete("SEAL_SESSION_SECRET");
    else Deno.env.set("SEAL_SESSION_SECRET", originalSecret);
  }
}

Deno.test("correct access code issues a session accepted by server validation", async () => {
  await withTestSecrets(async () => {
    const accessResponse = await request({ action: "login", code: TEST_CODE });
    assertEquals(accessResponse.status, 200);
    const access = await accessResponse.json();
    assertEquals(typeof access.token, "string");

    const sessionResponse = await request({ action: "session", token: access.token });
    assertEquals(sessionResponse.status, 200);
    assertEquals(await sessionResponse.json(), {
      valid: true,
      id: "suite-manager",
      position: "System Administrator",
    });
  });
});

Deno.test("incorrect and malformed codes are rejected without a session", async () => {
  await withTestSecrets(async () => {
    const incorrect = await request({ action: "login", code: "DefinitelyWrong123!" });
    assertEquals(incorrect.status, 401);
    assertEquals((await incorrect.json()).token, undefined);

    const malformed = await request({ action: "login", code: "" });
    assertEquals(malformed.status, 400);
    assertEquals((await malformed.json()).token, undefined);
  });
});

Deno.test("uses the uppercase SUITE_ACCESS_CODE secret and supports punctuation", async () => {
  const originalUpper = Deno.env.get("SUITE_ACCESS_CODE");
  const originalMixed = Deno.env.get("Suite_Access_Code");
  const originalAlias = Deno.env.get("SEAL_ACCESS_CODE");
  const originalSecret = Deno.env.get("SEAL_SESSION_SECRET");
  Deno.env.delete("Suite_Access_Code");
  Deno.env.delete("SEAL_ACCESS_CODE");
  Deno.env.set("SUITE_ACCESS_CODE", "Suite-Code!2026#");
  Deno.env.set("SEAL_SESSION_SECRET", TEST_SESSION_SECRET);
  try {
    const response = await request({ action: "login", code: "Suite-Code!2026#" });
    assertEquals(response.status, 200);
    assertEquals(typeof (await response.json()).token, "string");
  } finally {
    if (originalUpper === undefined) Deno.env.delete("SUITE_ACCESS_CODE");
    else Deno.env.set("SUITE_ACCESS_CODE", originalUpper);
    if (originalMixed === undefined) Deno.env.delete("Suite_Access_Code");
    else Deno.env.set("Suite_Access_Code", originalMixed);
    if (originalAlias === undefined) Deno.env.delete("SEAL_ACCESS_CODE");
    else Deno.env.set("SEAL_ACCESS_CODE", originalAlias);
    if (originalSecret === undefined) Deno.env.delete("SEAL_SESSION_SECRET");
    else Deno.env.set("SEAL_SESSION_SECRET", originalSecret);
  }
});

Deno.test("administrative writes reject an invalid session", async () => {
  await withTestSecrets(async () => {
    const response = await request({ action: "product_delete", token: "invalid.token", id: "test-product" });
    assertEquals(response.status, 401);
    assertEquals((await response.json()).ok, undefined);
  });
});

Deno.test("verification fails closed when access-code configuration is missing", async () => {
  const originalCode = Deno.env.get("SUITE_ACCESS_CODE");
  const originalSecret = Deno.env.get("SEAL_SESSION_SECRET");
  Deno.env.delete("SUITE_ACCESS_CODE");
  Deno.env.set("SEAL_SESSION_SECRET", TEST_SESSION_SECRET);
  try {
    const response = await request({ action: "login", code: TEST_CODE });
    assertEquals(response.status, 503);
    assertEquals((await response.json()).token, undefined);
  } finally {
    if (originalCode === undefined) Deno.env.delete("SUITE_ACCESS_CODE");
    else Deno.env.set("SUITE_ACCESS_CODE", originalCode);
    if (originalSecret === undefined) Deno.env.delete("SEAL_SESSION_SECRET");
    else Deno.env.set("SEAL_SESSION_SECRET", originalSecret);
  }
});
