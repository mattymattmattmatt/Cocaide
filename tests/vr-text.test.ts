import { describe, expect, it } from "vitest";
import { fitLabel } from "../src/ui/vr/vrText";
import { toastMs } from "../src/ui/vr/xrWalk";

// Text 0.5 px wide per character per px of font size: "abcd" at 20 px is 40 wide.
const font = (px: number) => (t: string) => t.length * px * 0.5;

describe("VR writing that fits", () => {
  it("a button's label: its own size if it fits, smaller if that does, else cut short", () => {
    expect(fitLabel("Undo", 200, font)).toEqual({ text: "Undo", px: 29 });
    // 15 characters: 217 wide at 29 px, 180 at 24.
    expect(fitLabel("Put camera away", 190, font)).toEqual({ text: "Put camera away", px: 25 });
    const cut = fitLabel("Pins and measures: in the photo", 200, font);
    expect(cut.px).toBe(22);
    expect(cut.text.endsWith("…")).toBe(true);
    expect(font(22)(cut.text)).toBeLessThanOrEqual(200);
  });

  it("a message stays up long enough to read it", () => {
    expect(toastMs("Roof off")).toBe(1800);
    expect(toastMs("Dollhouse: grip to pick it up, both grips to turn and size it · trigger on a floor to stand there")).toBeGreaterThan(5000);
    expect(toastMs("x".repeat(400))).toBe(7000);
  });
});
