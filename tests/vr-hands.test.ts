import { describe, expect, it } from "vitest";
import { fistNow, HAND_BUTTONS, handAsController, pinchNow } from "../src/ui/vr/hands";

describe("bare hands as controllers", () => {
  it("a fist: fingertips near the wrist, let go only once they open well past it", () => {
    expect(fistNow(false, [0.17, 0.18, 0.17])).toBe(false);
    expect(fistNow(false, [0.08, 0.085, 0.08])).toBe(true);
    expect(fistNow(true, [0.1, 0.1, 0.1])).toBe(true); // between: stays as it was
    expect(fistNow(false, [0.1, 0.1, 0.1])).toBe(false);
    expect(fistNow(true, [0.13, 0.12, 0.13])).toBe(false);
    expect(fistNow(true, [])).toBe(false);
  });
  it("a pinch from the joints, with hysteresis, and none without the tips", () => {
    expect(pinchNow(false, 0.01)).toBe(true);
    expect(pinchNow(true, 0.025)).toBe(true);
    expect(pinchNow(false, 0.025)).toBe(false);
    expect(pinchNow(true, 0.04)).toBe(false);
    expect(pinchNow(true, null)).toBe(false);
  });
  it("the pinch is the trigger, a fist the grip (not while pinching), the left palm-up pinch the menu (not a trigger), a right swipe a turn", () => {
    const down = (...b: number[]) => (i: number) => b.includes(i);
    expect(handAsController("right", down(HAND_BUTTONS.pinch), false, false)).toMatchObject({ trigger: true, squeeze: false, a: false, sx: 0 });
    expect(handAsController("right", down(), true, false).trigger).toBe(true); // no gamepad: the joints' pinch
    expect(handAsController("left", down(), false, true).squeeze).toBe(true);
    expect(handAsController("left", down(HAND_BUTTONS.pinch), false, true).squeeze).toBe(false);
    expect(handAsController("left", down(HAND_BUTTONS.pinch, HAND_BUTTONS.menu), false, false)).toMatchObject({ trigger: false, a: true });
    expect(handAsController("right", down(HAND_BUTTONS.menu), false, false).a).toBe(false);
    expect(handAsController("right", down(HAND_BUTTONS.swipeRight), false, false).sx).toBe(1);
    expect(handAsController("right", down(HAND_BUTTONS.swipeLeft), false, false).sx).toBe(-1);
    expect(handAsController("left", down(HAND_BUTTONS.swipeLeft), false, false).sx).toBe(0);
  });
});
