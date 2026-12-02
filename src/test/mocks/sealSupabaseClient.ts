type MockCredential = { id: string; recoveryId: string; position: string; pin: string; token: string; createdAt: string };
const state: { credentials: MockCredential[]; sequence: number } = { credentials: [], sequence: 0 };

export function resetSealMock() {
  state.credentials = [];
  state.sequence = 0;
}

export const mockSealSupabase = {
  functions: {
    invoke: async (_name: string, { body }: { body: Record<string, any> }) => {
      if (body.action === "create") {
        if (state.credentials.length && !state.credentials.some((c) => c.token === body.token)) {
          return { data: { error: "Sign in as an existing administrator to create another Admin ID." }, error: null };
        }
        const n = ++state.sequence;
        const credential: MockCredential = {
          id: `SM-MOCK-${n}`,
          recoveryId: `RC-MOCK-${n}`,
          position: body.position || "System Administrator",
          pin: body.pin,
          token: `mock-token-${n}`,
          createdAt: new Date(0).toISOString(),
        };
        state.credentials.push(credential);
        return { data: { token: credential.token, credential: { id: credential.id, recoveryId: credential.recoveryId, position: credential.position, createdAt: credential.createdAt } }, error: null };
      }
      if (body.action === "login") {
        const credential = state.credentials.find((c) => c.id === String(body.id).toUpperCase() || c.recoveryId === String(body.id).toUpperCase());
        if (!credential) return { data: { error: "Unrecognised Admin ID or PIN." }, error: null };
        if (credential.pin !== body.pin) return { data: { error: "Incorrect PIN." }, error: null };
        return { data: { token: credential.token, credential: { id: credential.id, recoveryId: credential.recoveryId, position: credential.position, createdAt: credential.createdAt } }, error: null };
      }
      if (body.action === "session") {
        const credential = state.credentials.find((c) => c.token === body.token);
        return { data: { valid: Boolean(credential), ...(credential ? { id: credential.id, position: credential.position } : {}) }, error: null };
      }
      return { data: { setupOpen: state.credentials.length === 0 }, error: null };
    },
  },
};
