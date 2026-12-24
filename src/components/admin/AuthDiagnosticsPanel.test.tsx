import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { AuthDiagnosticsPanel } from "./AuthDiagnosticsPanel";

const mocks = vi.hoisted(() => ({
  read: vi.fn(async () => ({ data: [], error: null })),
  subscribe: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: () => ({ select: () => ({ limit: mocks.read }) }),
  auth: {
    getSession: async () => ({ data: { session: null }, error: null }),
    onAuthStateChange: mocks.subscribe,
  },
  storage: { from: () => ({ list: mocks.read }) },
} }));
vi.mock("@/lib/sealAuth", () => ({ getSealToken: () => null }));

afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); });
describe("Supabase diagnostic polling", () => {
  it("keeps one auth subscription while polling and stops after unmount", async () => {
    const view = render(<AuthDiagnosticsPanel />);
    await waitFor(() => expect(mocks.read).toHaveBeenCalledTimes(4));
    expect(screen.getByText("Product read succeeded")).toBeInTheDocument();
    vi.useFakeTimers();
    // The first interval was created under real timers; toggle polling to recreate it.
    act(() => { screen.getByRole("switch").click(); });
    act(() => { screen.getByRole("switch").click(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(mocks.read).toHaveBeenCalledTimes(8);
    expect(mocks.subscribe).toHaveBeenCalledTimes(1);
    view.unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(10000); });
    expect(mocks.read).toHaveBeenCalledTimes(12);
  });
});