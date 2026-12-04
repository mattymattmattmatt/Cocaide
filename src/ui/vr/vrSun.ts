// The sun in VR, apart from drawing it: the site to use (the document's, or a
// guess from this computer's clock until one is set), the moment VR starts at
// (the document's, or now), and the light and sky for the sun's height (warm
// and low at sunrise, a dark sky at night). Pure.

import type { VrSite, VrSun } from "../../doc/vr";
import { compassPoint, sunPosition, sunriseSunset, sunTimeText, type SunTime } from "../../geom/sun";

/** Time zones of the southern hemisphere's people, by their IANA names' starts. */
const SOUTH = ["Australia/", "Antarctica/", "Pacific/Auckland", "Pacific/Chatham", "Pacific/Fiji", "Pacific/Noumea", "Pacific/Tongatapu", "America/Argentina", "America/Santiago", "America/Sao_Paulo", "America/Montevideo", "America/Asuncion", "America/La_Paz", "America/Lima", "Africa/Johannesburg", "Africa/Maputo", "Africa/Harare", "Africa/Windhoek", "Indian/Mauritius", "Indian/Reunion"];

/**
 * The site to use: the document's; without one, a guess from the clock: 35° into this computer's hemisphere (by its
 * time zone's name), the longitude its UTC offset suggests, north along +Y.
 */
export function siteFor(site: VrSite | null, timeZone: string, utcOffset: number): { site: VrSite; guessed: boolean } {
  if (site) return { site, guessed: false };
  const south = SOUTH.some((s) => timeZone.startsWith(s));
  return { site: { latitude: south ? -35 : 35, longitude: Math.max(-180, Math.min(180, utcOffset * 15)), utcOffset, north: 90 }, guessed: true };
}

/** Where VR's sun starts: the document's date and time (this year), else now on the site's clock. */
export function startTime(sun: VrSun | null, now: Date, utcOffset: number): SunTime {
  if (sun) return { year: now.getUTCFullYear(), month: sun.month, day: sun.day, minutes: sun.minutes };
  const local = new Date(now.getTime() + utcOffset * 3600000);
  return { year: local.getUTCFullYear(), month: local.getUTCMonth() + 1, day: local.getUTCDate(), minutes: local.getUTCHours() * 60 + local.getUTCMinutes() };
}

const mix = (a: number, b: number, t: number) => {
  const k = Math.max(0, Math.min(1, t));
  const ch = (c: number, s: number) => (c >> s) & 255;
  return [16, 8, 0].reduce((out, s) => out | (Math.round(ch(a, s) + (ch(b, s) - ch(a, s)) * k) << s), 0);
};

/** The light for a sun this high (degrees): its colour and strength, the fill (ambient and back light) and the sky. */
export function lightFor(elevation: number): { sun: number; sunColor: number; ambient: number; back: number; sky: number } {
  const day = Math.max(0, Math.min(1, elevation / 12));
  const night = 0x18233a;
  const dawn = 0xf0b48c;
  const noon = 0xbfd9ef;
  const sky = elevation <= -6 ? night : elevation < 0 ? mix(night, dawn, (elevation + 6) / 6) : elevation < 10 ? mix(dawn, noon, elevation / 10) : noon;
  return {
    sun: elevation <= 0 ? 0 : 0.4 + 1.6 * day,
    sunColor: mix(0xffa766, 0xfff6ea, elevation / 25),
    ambient: 0.22 + 0.43 * Math.max(0, Math.min(1, (elevation + 6) / 18)),
    back: 0.08 + 0.27 * day,
    sky,
  };
}

/** The menu's lines about the sun: when, where it is, sunrise and sunset; and the site, or that it is a guess. */
export function sunLines(site: VrSite, guessed: boolean, t: SunTime): string[] {
  const p = sunPosition(site, t);
  const rs = sunriseSunset(site, t);
  const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(Math.round(m % 60)).padStart(2, "0")}`.replace(":60", ":59");
  const where = p.elevation > 0 ? `sun ${Math.round(p.elevation)}° up in the ${compassPoint(p.azimuth)}` : "the sun is down";
  const day = rs ? ` · up ${clock(rs.rise)}, down ${clock(rs.set)}` : "";
  const lat = `${Math.abs(site.latitude).toFixed(1)}° ${site.latitude < 0 ? "S" : "N"}`;
  const lon = `${Math.abs(site.longitude).toFixed(1)}° ${site.longitude < 0 ? "W" : "E"}`;
  const utc = `UTC${site.utcOffset >= 0 ? "+" : ""}${site.utcOffset}`;
  return [
    `${sunTimeText(t)} · ${where}${day}`,
    guessed ? `No site set: a guess, ${lat} (set it on the desktop: Settings > VR)` : `Site ${lat} ${lon}, ${utc}, north ${Math.round(site.north)}° from +X`,
  ];
}
