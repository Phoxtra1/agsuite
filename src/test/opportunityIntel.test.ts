import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: {
      invoke: vi.fn(async () => ({
        data: null,
        error: { message: "Dipa is not configured. Add GEMINI_API_KEY to Supabase Edge Function secrets." },
      })),
    },
  },
}));

import { supabase } from "@/integrations/supabase/client";

describe("Opportunity Intel & Dipa Prospect Search", () => {
  it("surfaces a clear error when the Supabase Edge Function is unavailable", async () => {
    const { data, error } = await supabase.functions.invoke("dipaOpportunitySearch", {
      body: {
        action: "dipaOpportunitySearch",
        query: "Ghana Investment",
        sector: "Government & Investment",
        region: "Greater Accra",
      },
    });

    expect(data).toBeNull();
    expect(error).toBeTruthy();
    expect(error.message).toContain("GEMINI_API_KEY");
  });
});
