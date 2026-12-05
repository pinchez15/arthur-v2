import { describe, expect, it } from "vitest";
import { displayName, humaniseLabel } from "./display-name";

describe("display names", () => {
  it("turns identifiers into words and units", () => {
    expect(displayName("hours_studied")).toBe("hours studied");
    expect(displayName("body_mass_g")).toBe("body mass (g)");
    expect(displayName("attendance_pct")).toBe("attendance (%)");
    expect(displayName("flipperLengthMm")).toBe("flipper length (mm)");
    expect(displayName("GDP_per_capita_usd")).toBe("GDP per capita ($)");
    expect(displayName("major")).toBe("major");
    expect(displayName("g")).toBe("g");
  });
  it("replaces whole-word field names only and capitalises", () => {
    const fields = ["hours_studied", "major", "hours"];
    expect(humaniseLabel("Average hours_studied by major", fields)).toBe("Average hours studied by major");
    expect(humaniseLabel("major", fields)).toBe("Major");
    expect(humaniseLabel("my_hours_studied_x", fields)).toBe("My_hours_studied_x");
  });
});
