const state: { tokens: Set<string>; sequence: number } = { tokens: new Set(), sequence: 0 };

export function resetSealMock() {
  state.tokens = new Set();
  state.sequence = 0;
}

export const mockSealSupabase = {
  functions: {
    invoke: async (_name: string, { body }: { body: Record<string, any> }) => {
      if (body.action === "access") {
        if (body.code !== "SuiteTestCode2026") {
          return { data: { error: "Incorrect System Manager Code." }, error: null };
        }
        const token = `mock-token-${++state.sequence}`;
        state.tokens.add(token);
        return { data: { token }, error: null };
      }
      if (body.action === "session") {
        const valid = state.tokens.has(body.token);
        return {
          data: valid
            ? { valid: true, id: "suite-manager", position: "System Administrator" }
            : { valid: false },
          error: null,
        };
      }
      return { data: { error: "Unsupported test action." }, error: null };
    },
  },
};
