import { describe, expect, it } from "vitest";
import { planPoint, planRect, planUv } from "../src/ui/vr/wristMap";
import { parseVrPrefs } from "../src/ui/vr/vrPrefs";

describe("the plan on the wrist", () => {
  it("frames the model square with a margin, and goes from the model to the plan and back", () => {
    const r = planRect([0, 0], [10000, 6000]);
    expect(r).toEqual({ x0: -1000, y0: -3000, size: 12000 });
    const [u, v] = planUv(r, 7500, 8000);
    expect(u).toBeCloseTo(8500 / 12000);
    expect(planPoint(r, u, v)).toEqual([7500, 8000]);
    expect(planUv(r, 5000, 3000)).toEqual([0.5, 0.5]);
  });
  it("its setting and the menu's on the hand are kept as chosen (anything else: shown when you look, menu floating)", () => {
    expect(parseVrPrefs({}).wristMap).toBe("auto");
    expect(parseVrPrefs({ wristMap: "always", menuOnHand: true })).toMatchObject({ wristMap: "always", menuOnHand: true });
    expect(parseVrPrefs({ wristMap: "x", menuOnHand: "yes" })).toMatchObject({ wristMap: "auto", menuOnHand: false });
  });
});
