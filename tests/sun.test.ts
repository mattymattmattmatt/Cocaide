// The sun's place from a site and a clock time, checked against what is
// known: its height at midday on the solstices (90° − latitude ± 23.44°), due
// south (north) at midday north (south) of the tropics, sunrise times, and
// the direction in the model turned by where north is.

import { describe, expect, it } from "vitest";
import { compassPoint, keyDate, shiftTime, sunDirection, sunPosition, sunriseSunset, sunTimeText } from "../src/geom/sun";

const london = { latitude: 51.5, longitude: -0.13, utcOffset: 1 };
const sydney = { latitude: -33.87, longitude: 151.21, utcOffset: 10 };

/** The highest the sun gets on a day, and when (minutes on the site's clock). */
function noon(site: typeof london, month: number, day: number) {
  let best = { minutes: 0, elevation: -90, azimuth: 0 };
  for (let m = 0; m < 1440; m += 1) {
    const p = sunPosition(site, { year: 2024, month, day, minutes: m });
    if (p.elevation > best.elevation) best = { minutes: m, ...p };
  }
  return best;
}

describe("the sun's place", () => {
  it("stands 90° − latitude + 23.4° up at midsummer midday, due south in London, near 1 pm on summer time", () => {
    const n = noon(london, 6, 21);
    expect(n.elevation).toBeCloseTo(90 - 51.5 + 23.44, 0);
    expect(Math.abs(n.azimuth - 180)).toBeLessThan(1);
    expect(Math.abs(n.minutes - (13 * 60 + 2))).toBeLessThan(5);
  });

  it("stands 90° − latitude − 23.4° up at midwinter midday in Sydney, due north, a little before noon", () => {
    const n = noon(sydney, 6, 21);
    expect(n.elevation).toBeCloseTo(90 - 33.87 - 23.44, 0);
    expect(Math.min(n.azimuth, 360 - n.azimuth)).toBeLessThan(1);
    expect(Math.abs(n.minutes - (11 * 60 + 57))).toBeLessThan(5);
  });

  it("rises in the east-ish morning, sets in the west-ish evening, and is down at midnight", () => {
    const am = sunPosition(sydney, { year: 2024, month: 3, day: 20, minutes: 8 * 60 });
    const pm = sunPosition(sydney, { year: 2024, month: 3, day: 20, minutes: 17 * 60 });
    expect(am.azimuth).toBeGreaterThan(45);
    expect(am.azimuth).toBeLessThan(135);
    expect(pm.azimuth).toBeGreaterThan(225);
    expect(pm.azimuth).toBeLessThan(315);
    expect(sunPosition(sydney, { year: 2024, month: 3, day: 20, minutes: 0 }).elevation).toBeLessThan(-30);
  });

  it("gives sunrise and sunset close to the almanac's", () => {
    const l = sunriseSunset(london, { year: 2024, month: 6, day: 21 })!;
    expect(Math.abs(l.rise - (4 * 60 + 43))).toBeLessThan(6);
    expect(Math.abs(l.set - (21 * 60 + 21))).toBeLessThan(6);
    const s = sunriseSunset(sydney, { year: 2024, month: 6, day: 21 })!;
    expect(Math.abs(s.rise - (7 * 60))).toBeLessThan(6);
    expect(Math.abs(s.set - (16 * 60 + 54))).toBeLessThan(6);
    // Midsummer in the far north: it never sets.
    expect(sunriseSunset({ latitude: 78, longitude: 15, utcOffset: 2 }, { year: 2024, month: 6, day: 21 })).toBeNull();
  });

  it("turns into the model by where north is", () => {
    // +Y north (90): the sun due north and level is +Y; due east is +X.
    const n = sunDirection(0, 0, 90);
    expect(n[0]).toBeCloseTo(0, 9);
    expect(n[1]).toBeCloseTo(1, 9);
    const e = sunDirection(90, 0, 90);
    expect(e[0]).toBeCloseTo(1, 9);
    expect(e[1]).toBeCloseTo(0, 9);
    // North along +X (0): due north is +X; overhead is +Z.
    expect(sunDirection(0, 0, 0)[0]).toBeCloseTo(1, 9);
    expect(sunDirection(123, 90, 40)[2]).toBeCloseTo(1, 9);
  });

  it("steps the time and dates, and words them", () => {
    const t = { year: 2024, month: 12, day: 31, minutes: 23 * 60 + 30 };
    expect(shiftTime(t, { minutes: 60 })).toEqual({ year: 2025, month: 1, day: 1, minutes: 30 });
    expect(shiftTime({ year: 2024, month: 1, day: 31, minutes: 0 }, { months: 1 })).toEqual({ year: 2024, month: 2, day: 29, minutes: 0 });
    expect(shiftTime({ year: 2024, month: 1, day: 1, minutes: 10 }, { minutes: -20 })).toEqual({ year: 2023, month: 12, day: 31, minutes: 1430 });
    expect(sunTimeText({ year: 2024, month: 6, day: 21, minutes: 15 * 60 })).toBe("21 Jun 15:00");
    expect(compassPoint(0)).toBe("N");
    expect(compassPoint(225)).toBe("SW");
    expect(compassPoint(359)).toBe("N");
    expect(keyDate(2024, -33, "summer")).toEqual({ month: 12, day: 21 });
    expect(keyDate(2024, 51, "summer")).toEqual({ month: 6, day: 21 });
    expect(keyDate(2024, -33, "winter")).toEqual({ month: 6, day: 21 });
  });
});

import { lightFor, siteFor, startTime, sunLines } from "../src/ui/vr/vrSun";
import { vrProblems, vrSunOf } from "../src/doc/vr";
import { parseLatLon } from "../src/ui/ask/AskSettingsDialog";

describe("the sun in VR", () => {
  it("uses the document's site, else guesses one from the clock's time zone", () => {
    const site = { latitude: -33.87, longitude: 151.21, utcOffset: 10, north: 90 };
    expect(siteFor(site, "Europe/London", 0)).toEqual({ site, guessed: false });
    expect(siteFor(null, "Australia/Sydney", 11).site).toMatchObject({ latitude: -35, longitude: 165, utcOffset: 11, north: 90 });
    expect(siteFor(null, "Europe/Berlin", 1)).toMatchObject({ site: { latitude: 35, longitude: 15 }, guessed: true });
  });

  it("starts at the document's date and time, else now on the site's clock", () => {
    const now = new Date(Date.UTC(2026, 11, 4, 23, 30));
    expect(startTime({ month: 6, day: 21, minutes: 900 }, now, 10)).toEqual({ year: 2026, month: 6, day: 21, minutes: 900 });
    // 23:30 UTC is 09:30 the next morning ten hours ahead.
    expect(startTime(null, now, 10)).toEqual({ year: 2026, month: 12, day: 5, minutes: 570 });
  });

  it("lights a high sun white and strong, a low one warm, and none at night under a dark sky", () => {
    const noon = lightFor(60);
    const dawn = lightFor(3);
    const night = lightFor(-20);
    expect(noon.sun).toBeGreaterThan(dawn.sun);
    expect(dawn.sun).toBeGreaterThan(0);
    expect(night.sun).toBe(0);
    expect(night.ambient).toBeLessThan(noon.ambient);
    expect(noon.sky).toBe(0xbfd9ef);
    expect(night.sky).toBe(0x18233a);
    // Warm: more red than blue at dawn.
    expect(dawn.sunColor >> 16).toBeGreaterThan(dawn.sunColor & 255);
  });

  it("words the sun, the day and the site for the menu", () => {
    const site = { latitude: -33.87, longitude: 151.21, utcOffset: 10, north: 90 };
    const [when, where] = sunLines(site, false, { year: 2024, month: 6, day: 21, minutes: 12 * 60 });
    expect(when).toMatch(/^21 Jun 12:00 · sun 33° up in the N · up 07:0\d, down 16:5\d$/);
    expect(where).toBe("Site 33.9° S 151.2° E, UTC+10, north 90° from +X");
    expect(sunLines(site, true, { year: 2024, month: 6, day: 21, minutes: 0 })[0]).toMatch(/the sun is down/);
    expect(sunLines(site, true, { year: 2024, month: 6, day: 21, minutes: 0 })[1]).toMatch(/No site set/);
  });

  it("keeps the site and starting sun in the file, checked", () => {
    expect(vrProblems({ site: { latitude: -33.9, longitude: 151.2, utcOffset: 10, north: 90 }, sun: { month: 12, day: 21, minutes: 900, shadows: false } })).toEqual([]);
    const bad = vrProblems({ site: { latitude: 95, longitude: 151.2, utcOffset: 20, north: "up" }, sun: { month: 13, day: 0, minutes: 1440, colour: 1 } }).map(([p]) => p);
    expect(bad).toEqual(expect.arrayContaining(["vr.site.latitude", "vr.site.utcOffset", "vr.site.north", "vr.sun.month", "vr.sun.day", "vr.sun.minutes", "vr.sun"]));
    expect(vrSunOf({ vr: { sun: { month: 3, day: 20, minutes: 480 } } })).toEqual({ site: null, sun: { month: 3, day: 20, minutes: 480 } });
  });

  it("reads coordinates as a map gives them", () => {
    expect(parseLatLon("-33.8688, 151.2093")).toEqual([-33.8688, 151.2093]);
    expect(parseLatLon("51.5 N, 0.13 W")).toEqual([51.5, -0.13]);
    expect(parseLatLon("33.87° S 151.21° E")).toEqual([-33.87, 151.21]);
    expect(parseLatLon("somewhere")).toBeNull();
    expect(parseLatLon("95, 10")).toBeNull();
  });
});
