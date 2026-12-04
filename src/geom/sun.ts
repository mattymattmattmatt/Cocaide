// Where the sun is: from a site (latitude, longitude, its clock's offset from
// UTC) and a date and clock time, the sun's compass bearing and height above
// the horizon (NOAA's solar position equations, good to a fraction of a
// degree between 1901 and 2099), and from those, the direction to the sun in
// the model, given which way north is in plan. Pure.

import type { Vec3 } from "../doc/types";

export interface Site {
  /** Degrees, north positive. */
  latitude: number;
  /** Degrees, east positive. */
  longitude: number;
  /** The clock's hours ahead of UTC (10 for Sydney in winter, -5 for New York); whole or half hours. */
  utcOffset: number;
  /** Which way true north points in plan: degrees counter-clockwise from the model's +X (90: +Y is north). */
  north: number;
}

/** A moment at the site: its date and its clock time. */
export interface SunTime {
  year: number;
  /** 1–12. */
  month: number;
  day: number;
  /** Minutes after midnight, on the site's clock. */
  minutes: number;
}

const rad = Math.PI / 180;

/** The sun's compass bearing (degrees clockwise from true north) and height above the horizon (degrees, negative below it). */
export function sunPosition(site: Pick<Site, "latitude" | "longitude" | "utcOffset">, t: SunTime): { azimuth: number; elevation: number } {
  // Julian day of the moment, in UTC.
  const utcMinutes = t.minutes - site.utcOffset * 60;
  const jd0 = Date.UTC(t.year, t.month - 1, t.day) / 86400000 + 2440587.5;
  const jd = jd0 + utcMinutes / 1440;
  const T = (jd - 2451545) / 36525;
  const L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C = Math.sin(M * rad) * (1.914602 - T * (0.004817 + 0.000014 * T)) + Math.sin(2 * M * rad) * (0.019993 - 0.000101 * T) + Math.sin(3 * M * rad) * 0.000289;
  const trueLong = L0 + C;
  const omega = 125.04 - 1934.136 * T;
  const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * rad);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * rad);
  const decl = Math.asin(Math.sin(eps * rad) * Math.sin(lambda * rad));
  const y = Math.tan((eps / 2) * rad) ** 2;
  // Equation of time, minutes.
  const eqTime =
    4 / rad *
    (y * Math.sin(2 * L0 * rad) - 2 * e * Math.sin(M * rad) + 4 * e * y * Math.sin(M * rad) * Math.cos(2 * L0 * rad) - 0.5 * y * y * Math.sin(4 * L0 * rad) - 1.25 * e * e * Math.sin(2 * M * rad));
  const solarMinutes = (((utcMinutes + eqTime + 4 * site.longitude) % 1440) + 1440) % 1440;
  const hourAngle = (solarMinutes / 4 - 180) * rad;
  const lat = site.latitude * rad;
  const cosZen = Math.min(1, Math.max(-1, Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle)));
  const zen = Math.acos(cosZen);
  const elevation = 90 - zen / rad;
  // Bearing from north, clockwise.
  const az = Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat)) / rad + 180;
  return { azimuth: ((az % 360) + 360) % 360, elevation };
}

/** The unit direction from the model toward the sun (Z up), its bearing turned into plan by where north is. */
export function sunDirection(azimuth: number, elevation: number, north: number): Vec3 {
  const a = (north - azimuth) * rad;
  const el = elevation * rad;
  return [Math.cos(el) * Math.cos(a), Math.cos(el) * Math.sin(a), Math.sin(el)];
}

const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
/** A bearing as a compass point: 0 → "N", 225 → "SW". */
export function compassPoint(bearing: number): string {
  return COMPASS[Math.round((((bearing % 360) + 360) % 360) / 22.5) % 16];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "21 Jun 15:00". */
export function sunTimeText(t: SunTime): string {
  const m = ((Math.round(t.minutes) % 1440) + 1440) % 1440;
  return `${t.day} ${MONTHS[t.month - 1]} ${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

const daysIn = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** The time moved by `minutes` (across midnight into the next or last day) and `months` (the day kept, or the month's last). */
export function shiftTime(t: SunTime, by: { minutes?: number; months?: number; days?: number }): SunTime {
  let { year, month, day, minutes } = t;
  if (by.months) {
    const m = month - 1 + by.months;
    year += Math.floor(m / 12);
    month = (((m % 12) + 12) % 12) + 1;
    day = Math.min(day, daysIn(year, month));
  }
  const total = minutes + (by.minutes ?? 0);
  const dayShift = Math.floor(total / 1440) + (by.days ?? 0);
  minutes = ((total % 1440) + 1440) % 1440;
  if (dayShift) {
    const d = new Date(Date.UTC(year, month - 1, day + dayShift));
    year = d.getUTCFullYear();
    month = d.getUTCMonth() + 1;
    day = d.getUTCDate();
  }
  return { year, month, day, minutes };
}

/** Midsummer, midwinter or the March equinox at the site (its hemisphere decides which solstice is summer). */
export function keyDate(_year: number, latitude: number, which: "summer" | "winter" | "equinox"): { month: number; day: number } {
  if (which === "equinox") return { month: 3, day: 20 };
  const june = (latitude >= 0) === (which === "summer");
  return june ? { month: 6, day: 21 } : { month: 12, day: 21 };
}

/** Sunrise and sunset on the site's clock (minutes), found by stepping the day; null on a day the sun doesn't rise or set. */
export function sunriseSunset(site: Pick<Site, "latitude" | "longitude" | "utcOffset">, t: Omit<SunTime, "minutes">): { rise: number; set: number } | null {
  const up = (m: number) => sunPosition(site, { ...t, minutes: m }).elevation > -0.833;
  let rise: number | null = null;
  let set: number | null = null;
  for (let m = 0; m < 1440; m += 5) {
    const a = up(m);
    const b = up(m + 5);
    if (!a && b && rise === null) rise = m + 2.5;
    if (a && !b) set = m + 2.5;
  }
  return rise !== null && set !== null ? { rise, set } : null;
}
