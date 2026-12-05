import { expect, it } from "vitest";
import { cn } from "./utils";
it("keeps text color alongside custom font sizes", () => {
  expect(cn("bg-ink text-white", "text-body-sm")).toBe("bg-ink text-white text-body-sm");
  expect(cn("text-body", "text-caption")).toBe("text-body text-caption");
  expect(cn("text-body", "text-ink")).toBe("text-ink");
  expect(cn("shadow-2", "shadow-4")).toBe("shadow-4");
});
