import { describe, expect, it } from "vitest";
import { getProductRedirectUrl } from "@/lib/productRouting";

describe("DataLens product routing", () => {
  it("opens the current DataLens application using its canonical product ID", () => {
    expect(getProductRedirectUrl("datalens")).toBe("https://dl.amineva.com/dashboard");
  });
});
