// The pages of VR's menu panel that stand on their own (the note keyboard, the Sun page, the Camera page, Show / hide):
// what each shows (its title, buttons and the lines under them) from a little state. Pure; the panel draws them
// (./vrText) and VR does what their buttons say (./xrWalk).

import type { VrSite } from "../../doc/vr";
import { sameAppearance, SWATCH_GROUPS, type Appearance, type Swatch } from "../../appearance";
import { sunriseSunset, sunTimeText, type SunTime } from "../../geom/sun";
import { FOCAL_MAX, FOCAL_MIN, LENSES, LEVEL_WORDS, lensText, SHAPES, type Level, type Shape } from "./vrCamera";
import type { PanelButton } from "./vrText";
import { sunLines } from "./vrSun";

/** A page of the menu: what the panel draws. */
export interface MenuPage {
  title: string;
  /** A text box under the title (typing a note); null: none. */
  field: string | null;
  buttons: PanelButton[];
  lines: string[];
}

/** A button: its id, its words, and its box on the panel (0–1 across and down; 0.1 tall unless said). */
export const btn = (id: string, label: string, x: number, y: number, w: number, on?: boolean, color?: string, h = 0.1): PanelButton => ({ id, label, x, y, w, h, ...(on ? { on } : {}), ...(color ? { color } : {}) });

/** Four buttons to a row, as the Sun and Camera pages lay them out. */
const W4 = 0.22;
const x4 = (i: number) => 0.035 + i * 0.235;

// ------------------------------------------------------------------ the note keyboard

/** The longest note typed on a pin (the file allows 500). */
export const NOTE_MAX = 200;

export interface Typing {
  pin: string;
  text: string;
  shift: boolean;
}

/** Whether the next letter typed is a capital: at the start of a sentence, unless shift says otherwise (and the other way). */
export const upperNext = (t: Typing): boolean => (!t.text.trim() || /[.!?]\s$/.test(t.text)) !== t.shift;

/** A key pressed: a letter (capitalised at the start of a sentence, or after shift), space, backspace, clear, shift. */
export function typeKey(t: Typing, key: string): void {
  if (key === "shift") t.shift = !t.shift;
  else if (key === "back") t.text = t.text.slice(0, -1);
  else if (key === "space") {
    if (t.text && !t.text.endsWith(" ")) t.text += " ";
  } else if (key === "clear") t.text = "";
  else if (t.text.length < NOTE_MAX) {
    t.text += upperNext(t) ? key.toUpperCase() : key;
    t.shift = false;
  }
}

/** The keyboard's microphone: null where the browser can't record; else whether it is recording, for how long, and whether the pin has a recording. */
export type VoiceState = { recording: boolean; seconds: number; has: boolean } | null;

export function keysPage(t: Typing, voice: VoiceState = null): MenuPage {
  const up = upperNext(t);
  const secs = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const rows = ["1234567890", "qwertyuiop", "asdfghjkl'", "zxcvbnm,.?"];
  return {
    title: "Note on the pin",
    field: t.text,
    buttons: [
      ...rows.flatMap((r, j) => [...r].map((ch, i) => btn(`key:${ch}`, up ? ch.toUpperCase() : ch, 0.035 + i * 0.094, 0.24 + j * 0.118, 0.086))),
      btn("key:shift", "⇧ Shift", 0.035, 0.715, 0.17, t.shift),
      ...(voice
        ? [btn("key:space", "Space", 0.215, 0.715, 0.2), btn("key:voice", voice.recording ? `■ Stop ${secs(voice.seconds)}` : voice.has ? "● Again" : "● Speak", 0.425, 0.715, 0.15, voice.recording, "#e5484d")]
        : [btn("key:space", "Space", 0.215, 0.715, 0.36)]),
      btn("key:back", "⌫", 0.585, 0.715, 0.12),
      btn("key:clear", "Clear", 0.715, 0.715, 0.12),
      btn("key:done", "Done", 0.845, 0.715, 0.12, true),
    ],
    lines: [
      voice?.recording
        ? "Recording: say the note · Stop (or Done) keeps it on the pin, played back at the desk"
        : `${t.text.length} / ${NOTE_MAX} · point and pull the trigger${voice ? " · Speak records it" : ""}${voice?.has ? " (recorded)" : ""} · X or Done when finished`,
    ],
  };
}

// ------------------------------------------------------------------ the Sun page

export interface SunPageState {
  site: VrSite;
  siteGuessed: boolean;
  when: SunTime;
  playing: number;
  shadows: boolean;
  ao: { on: boolean; failure: string | null };
  /** The torch in the left hand is on. */
  torch?: boolean;
}

/** The clock on a menu's Sun button: "Sun · 10:30am". */
export const sunButtonLabel = (when: SunTime): string => `Sun · ${sunTimeText(when).split(" ").pop()}`;

export function sunPage(s: SunPageState): MenuPage {
  const rs = sunriseSunset(s.site, s.when);
  const buttons = [
    btn("sun:month-", "◀ Month", x4(0), 0.14, W4),
    btn("sun:month+", "Month ▶", x4(1), 0.14, W4),
    btn("sun:week-", "◀ Week", x4(2), 0.14, W4),
    btn("sun:week+", "Week ▶", x4(3), 0.14, W4),
    btn("sun:hour-", "−1 hour", x4(0), 0.27, W4),
    btn("sun:min-", "−15 min", x4(1), 0.27, W4),
    btn("sun:min+", "+15 min", x4(2), 0.27, W4),
    btn("sun:hour+", "+1 hour", x4(3), 0.27, W4),
    btn("sun:summer", "Midsummer", x4(0), 0.4, W4),
    btn("sun:winter", "Midwinter", x4(1), 0.4, W4),
    btn("sun:equinox", "Equinox", x4(2), 0.4, W4),
    btn("sun:now", "Now", x4(3), 0.4, W4),
    ...(rs ? [btn("sun:rise", "Sunrise", x4(0), 0.53, W4), btn("sun:set", "Sunset", x4(1), 0.53, W4)] : []),
    btn("sun:play", s.playing ? "Stop the day" : "Play the day", x4(2), 0.53, W4, s.playing !== 0),
    btn("sun:shadows", s.shadows ? "Shadows: on" : "Shadows: off", x4(3), 0.53, W4, s.shadows),
    btn("sun:ao", s.ao.failure ? "Soft shading: n/a" : s.ao.on ? "Soft shading: on" : "Soft shading: off", x4(0), 0.66, W4, s.ao.on && !s.ao.failure),
    btn("sun:torch", s.torch ? "Torch: on" : "Torch: off", x4(1), 0.66, W4, !!s.torch),
    btn("sun:back", "Back", x4(3), 0.66, W4),
  ];
  const lines = sunLines(s.site, s.siteGuessed, s.when);
  if (s.ao.failure) lines.push(`Soft shading failed here: ${s.ao.failure.slice(0, 70)}`);
  return { title: "Sun and shadows", field: null, buttons, lines };
}

// ------------------------------------------------------------------ the Camera page

export interface CameraPageState {
  focal: number;
  shape: Shape;
  level: Level;
  notes: boolean;
  grid: boolean;
  photos: number;
  when: SunTime;
  playing: number;
  /** A 360° photo is taken next (not one through the lens). */
  pano?: boolean;
}

export function cameraPage(c: CameraPageState): MenuPage {
  return {
    title: `Camera · ${c.pano ? "360° panorama" : lensText(c.focal, c.shape, c.level)}`,
    field: null,
    buttons: [
      ...LENSES.map((f, i) => btn(`camera:lens:${f}`, `${f} mm${f === 16 ? " wide" : f === 50 ? " close" : ""}`, x4(i), 0.14, W4, !c.pano && Math.round(c.focal) === f)),
      ...(Object.keys(SHAPES) as Shape[]).map((k, i) => btn(`camera:shape:${k}`, SHAPES[k].label, x4(i), 0.27, W4, !c.pano && c.shape === k)),
      ...(["free", "level", "upright"] as Level[]).map((l, i) => btn(`camera:level:${l}`, LEVEL_WORDS[l], 0.035 + i * 0.235, 0.4, W4, !c.pano && c.level === l)),
      ...(c.pano !== undefined ? [btn("camera:pano", "360° photo", x4(3), 0.4, W4, c.pano)] : []),
      btn("camera:notes", c.notes ? "Pins and measures: in the photo" : "Pins and measures: left out", 0.035, 0.53, 0.455, c.notes),
      btn("camera:grid", c.grid ? "Grid on the screen: on" : "Grid on the screen: off", 0.51, 0.53, 0.455, c.grid),
      btn("camera:menu", "◀ Menu", x4(0), 0.66, W4),
      btn("sun", sunButtonLabel(c.when), x4(1), 0.66, W4, c.playing !== 0),
      btn("camera:away", "Put camera away", x4(2), 0.66, W4),
    ],
    lines: [
      `${c.photos} photo${c.photos === 1 ? "" : "s"} this visit · right trigger takes one · right stick up and down zooms (${FOCAL_MIN}–${FOCAL_MAX} mm)`,
      c.pano
        ? "360°: the whole view round where you stand, at eye height (shared as a panorama)"
        : c.level === "upright"
          ? "Upright: the camera stays level and the frame shifts, so walls stay straight up"
          : "Kept in this browser: open Photos at the desk to download or share them",
    ],
  };
}

// ------------------------------------------------------------------ Finishes

/** The finishes VR offers, a group to a tab: house paints first, then the picker's neutrals, metals, timbers and colours (not glass: a see-through finish can't be shown over the surface it replaces). */
export const VR_FINISHES: { name: string; swatches: Swatch[] }[] = [
  {
    name: "Paint",
    swatches: [
      { name: "Warm white", appearance: { color: "#f1ece1", finish: "matte" } },
      { name: "Off white", appearance: { color: "#e6e1d3", finish: "matte" } },
      { name: "Greige", appearance: { color: "#b9b0a1", finish: "matte" } },
      { name: "Sage", appearance: { color: "#9caf88", finish: "matte" } },
      { name: "Eucalypt", appearance: { color: "#6f8f7d", finish: "matte" } },
      { name: "Terracotta", appearance: { color: "#c0694a", finish: "matte" } },
      { name: "Dusty blue", appearance: { color: "#7d98ad", finish: "matte" } },
      { name: "Charcoal", appearance: { color: "#3d3f43", finish: "matte" } },
      { name: "Concrete", appearance: { color: "#a3a29d", finish: "matte" } },
      { name: "Brick", appearance: { color: "#9a4f3a", finish: "matte" } },
    ],
  },
  ...SWATCH_GROUPS.filter((g) => g.name !== "Clear").map((g) => ({ name: g.name, swatches: g.swatches.slice(0, 10) })),
];

export interface FinishPageState {
  group: number;
  /** The finish the trigger puts on; null: the trigger takes one off. */
  look: Appearance | null;
  /** Finishes tried on this visit. */
  count: number;
}

/** The Finish page: a tab a group, its swatches (two rows of five, each in its colour), taking one off, back to the menu. */
export function finishPage(f: FinishPageState): MenuPage {
  const g = VR_FINISHES[Math.min(f.group, VR_FINISHES.length - 1)];
  const name = f.look ? (VR_FINISHES.flatMap((x) => x.swatches).find((w) => sameAppearance(w.appearance, f.look))?.name ?? f.look.color) : null;
  const x5 = (i: number) => 0.035 + i * 0.188;
  return {
    title: `Finish · ${name ?? "taking finishes off"}`,
    field: null,
    buttons: [
      ...VR_FINISHES.map((x, i) => btn(`finish:group:${i}`, x.name, x5(i), 0.13, 0.178, i === f.group)),
      ...g.swatches.map((w, i) => btn(`finish:look:${f.group}:${i}`, w.name, x5(i % 5), 0.27 + Math.floor(i / 5) * 0.12, 0.178, !!f.look && sameAppearance(w.appearance, f.look), w.appearance.color)),
      btn("finish:off", "Take a finish off", 0.035, 0.53, 0.455, !f.look),
      btn("undo", "Undo", 0.51, 0.53, 0.455),
      btn("finish:menu", "◀ Menu", x4(0), 0.66, W4),
      btn("finish:away", "Done", x4(3), 0.66, W4),
    ],
    lines: [
      f.look ? `Trigger on a wall, a floor or a piece: ${name} on all of it` : "Trigger on something finished this visit: back as it was",
      `${f.count} finished · kept for the desk when you leave, to accept or reject`,
    ],
  };
}

// ------------------------------------------------------------------ Go to

/** The Go to page: the start and the places saved (ten to a page), and saving where you stand as another. */
export function gotoPage(places: { id: string; name: string }[], page: number, map?: "auto" | "always" | "off"): { page: number } & MenuPage {
  const per = 10;
  const all = [{ id: "start", name: "The start" }, ...places];
  const pages = Math.max(1, Math.ceil(all.length / per));
  const at = Math.min(page, pages - 1);
  const shown = all.slice(at * per, at * per + per);
  return {
    page: at,
    title: `Go to (${places.length} place${places.length === 1 ? "" : "s"} saved)`,
    field: null,
    buttons: [
      ...shown.map((p, i) => btn(`goto:${p.id === "start" ? "start" : `view:${p.id}`}`, p.name, 0.035 + (i % 2) * 0.475, 0.13 + Math.floor(i / 2) * 0.1, 0.455, false, undefined, 0.088)),
      ...(pages > 1 ? [btn("goto:prev", "◀", 0.035, 0.68, 0.1), btn("goto:next", `▶ ${at + 1}/${pages}`, 0.145, 0.68, 0.16)] : []),
      btn("goto:save", "Save this spot", 0.32, 0.68, 0.3),
      ...(map ? [btn("goto:map", `Map: ${map === "auto" ? "look at wrist" : map === "always" ? "always" : "off"}`, 0.635, 0.68, 0.145, map !== "off")] : []),
      btn("goto:back", "Back", 0.79, 0.68, 0.175),
    ],
    lines: ["Click a place to stand there · Save this spot keeps where you stand, the way you face (name it at the desk)", "The plan on your left wrist: point at it and pull the trigger to stand there"],
  };
}

// ------------------------------------------------------------------ Settings

/** The settings that make sense to change in the headset (the rest, and these too, are in Settings → VR at the desk). */
export interface VrSettingsNow {
  wristMap: "auto" | "always" | "off";
  menuOnHand: boolean;
  hints: boolean;
  snapTurn: 30 | 45 | 90;
  smooth: boolean;
  vignette: boolean;
}

/** The Settings page: a row to each setting, its choices side by side, the one in use lit. */
export function settingsPage(s: VrSettingsNow): MenuPage {
  const x3 = (i: number) => 0.035 + i * 0.315;
  const W3 = 0.3;
  return {
    title: "Settings",
    field: null,
    buttons: [
      btn("set:map:auto", "Wrist map: when I look", x3(0), 0.14, W3, s.wristMap === "auto"),
      btn("set:map:always", "Wrist map: always", x3(1), 0.14, W3, s.wristMap === "always"),
      btn("set:map:off", "Wrist map: off", x3(2), 0.14, W3, s.wristMap === "off"),
      btn("set:menu:float", "Menu floats", x3(0), 0.27, W3, !s.menuOnHand),
      btn("set:menu:hand", "Menu on my hand", x3(1), 0.27, W3, s.menuOnHand),
      btn("set:hints", s.hints ? "Hand labels: on" : "Hand labels: off", x3(2), 0.27, W3, s.hints),
      ...([30, 45, 90] as const).map((d, i) => btn(`set:turn:${d}`, `Turn ${d}°`, x3(i), 0.4, W3, s.snapTurn === d)),
      btn("set:smooth", s.smooth ? "Stick walks: on" : "Stick walks: off", x3(0), 0.53, W3, s.smooth),
      btn("set:vignette", s.vignette ? "Dim edges walking: on" : "Dim edges walking: off", x3(1), 0.53, W3, s.vignette),
      btn("settings:back", "Back", x3(2), 0.66, W3),
    ],
    lines: ["Kept in this browser, as in Settings → VR at the desk"],
  };
}

// ------------------------------------------------------------------ Show / hide

export function showPage(names: string[], hidden: Set<string>, page: number, roofOff: boolean, nice: (n: string) => string): { page: number } & MenuPage {
  const per = 12;
  const pages = Math.max(1, Math.ceil(names.length / per));
  const at = Math.min(page, pages - 1);
  const shown = names.slice(at * per, at * per + per);
  return {
    page: at,
    title: `Show / hide (${names.length - [...hidden].filter((n) => names.includes(n)).length} of ${names.length} shown)`,
    field: null,
    buttons: [
      ...shown.map((n, i) => btn(`show:${n}`, `${hidden.has(n) ? "○" : "●"} ${nice(n)}`.slice(0, 30), 0.035 + (i % 2) * 0.475, 0.13 + Math.floor(i / 2) * 0.088, 0.455, !hidden.has(n), undefined, 0.078)),
      btn("show:prev", "◀", 0.035, 0.68, 0.1),
      btn("show:next", `▶ ${at + 1}/${pages}`, 0.145, 0.68, 0.16),
      btn("show:all", "Show all", 0.32, 0.68, 0.2),
      btn("roof", roofOff ? "Cut above: on" : "Cut above: off", 0.535, 0.68, 0.24, roofOff),
      btn("show:back", "Back", 0.79, 0.68, 0.175),
    ],
    lines: ["Click to hide or show · B cuts away above head height"],
  };
}
