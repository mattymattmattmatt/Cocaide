import { describe, expect, it } from "vitest";
import { cameraPage, keysPage, NOTE_MAX, showPage, sunPage, typeKey, type Typing } from "../src/ui/vr/vrMenus";

describe("VR menu pages", () => {
  it("the keyboard capitalises a new sentence, shift does the next letter the other way, and stops at the longest note", () => {
    const t: Typing = { pin: "p", text: "", shift: false };
    for (const k of ["h", "i", ".", "space", "o", "k"]) typeKey(t, k);
    expect(t.text).toBe("Hi. Ok");
    typeKey(t, "shift");
    typeKey(t, "a");
    expect(t.text).toBe("Hi. OkA");
    typeKey(t, "back");
    typeKey(t, "space");
    typeKey(t, "space");
    expect(t.text).toBe("Hi. Ok ");
    t.text = "x".repeat(NOTE_MAX);
    typeKey(t, "y");
    expect(t.text.length).toBe(NOTE_MAX);
    expect(keysPage({ pin: "p", text: "", shift: false }).buttons.find((b) => b.id === "key:q")?.label).toBe("Q");
  });

  it("the Sun page leaves out sunrise and sunset where the sun doesn't set, and says why soft shading is off", () => {
    const base = { siteGuessed: false, playing: 0, shadows: true, ao: { on: true, failure: null } };
    const polar = sunPage({ ...base, site: { latitude: 80, longitude: 0, utcOffset: 0, north: 90 }, when: { year: 2026, month: 6, day: 21, minutes: 720 } });
    expect(polar.buttons.some((b) => b.id === "sun:rise")).toBe(false);
    const sydney = sunPage({ ...base, site: { latitude: -33.9, longitude: 151.2, utcOffset: 10, north: 90 }, when: { year: 2026, month: 6, day: 21, minutes: 720 }, ao: { on: false, failure: "no float textures" } });
    expect(sydney.buttons.some((b) => b.id === "sun:rise")).toBe(true);
    expect(sydney.buttons.find((b) => b.id === "sun:ao")?.label).toBe("Soft shading: n/a");
    expect(sydney.lines.at(-1)).toContain("no float textures");
  });

  it("the Camera page marks the lens in use; Show / hide pages twelve at a time", () => {
    const c = cameraPage({ focal: 35, shape: "16:9", level: "upright", notes: false, grid: true, photos: 1, when: { year: 2026, month: 1, day: 1, minutes: 600 }, playing: 0 });
    expect(c.buttons.filter((b) => b.on).map((b) => b.id)).toEqual(["camera:lens:35", "camera:shape:16:9", "camera:level:upright", "camera:grid"]);
    expect(c.lines[0]).toBe("1 photo this visit · right trigger takes one · right stick up and down zooms (14–85 mm)");
    const names = Array.from({ length: 30 }, (_, i) => `n${i}`);
    const pg = showPage(names, new Set(["n0", "zzz"]), 9, false, (n) => n.toUpperCase());
    expect(pg.page).toBe(2);
    expect(pg.title).toBe("Show / hide (29 of 30 shown)");
    expect(pg.buttons.filter((b) => /^show:n\d/.test(b.id)).length).toBe(6);
  });
});

import { keysPage as keysPage2 } from "../src/ui/vr/vrMenus";

describe("the keyboard's microphone", () => {
  const t = { pin: "p", text: "", shift: false };
  it("is left off where the browser can't record; Speak, then Stop with the clock, then Again", () => {
    expect(keysPage2(t).buttons.map((b) => b.id)).not.toContain("key:voice");
    const label = (v: Parameters<typeof keysPage2>[1]) => keysPage2(t, v).buttons.find((b) => b.id === "key:voice")?.label;
    expect(label({ recording: false, seconds: 0, has: false })).toBe("● Speak");
    expect(label({ recording: true, seconds: 7.4, has: false })).toBe("■ Stop 0:07");
    expect(label({ recording: false, seconds: 0, has: true })).toBe("● Again");
  });
});
