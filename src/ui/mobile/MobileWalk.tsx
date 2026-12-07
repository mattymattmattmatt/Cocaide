// The phone walkthrough's controls, over the view (src/ui/mobile/phoneWalk
// draws it). The whole screen is the walking surface: a finger held down walks
// you the way you look (a ring under it says so), two fingers walk you back, a
// drag turns you, a double tap on a floor jumps there. Round buttons down the
// right: how you look (the phone's motion, or dragging), walls (solid, or walk
// through them), the sun (the day's time slider, the date, shadows) and back
// to the start; Done at the top left; the shutter at the bottom, the last
// photo beside it opening the photos. The first time, a card says how it
// works.

import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "../icons";
import { keyDate, shiftTime, sunPosition, sunriseSunset, sunTimeText, type SunTime } from "../../geom/sun";
import { startTime } from "../vr/vrSun";
import { savePhoto, type Photo } from "../photos/store";
import type { LookMode, PhoneWalk } from "./phoneWalk";

const HINT_KEY = "cocaide.walk.hinted";
const clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(Math.round(m % 60) % 60).padStart(2, "0")}`;

export interface MobileWalkProps {
  walk: PhoneWalk;
  project: string;
  /** The photos kept (newest first): the last one shown by the shutter. */
  photos: Photo[];
  /** Said by the viewer on the way in ("Motion not allowed: drag to look around"). */
  firstSay?: string | null;
  onExit(): void;
  onPhotos(): void;
}

export function MobileWalk({ walk, project, photos, firstSay, onExit, onPhotos }: MobileWalkProps) {
  const [mode, setModeState] = useState<LookMode>(walk.mode);
  const [ghost, setGhost] = useState(walk.ghost);
  const [shadows, setShadows] = useState(walk.shadows);
  const [ao, setAo] = useState(walk.ao);
  const [edges, setEdges] = useState(walk.edges);
  const [sunOpen, setSunOpen] = useState(false);
  const [when, setWhen] = useState<SunTime>(walk.when);
  const [toast, setToast] = useState<string | null>(firstSay ?? null);
  const [hint, setHint] = useState(() => {
    try {
      return localStorage.getItem(HINT_KEY) !== "1";
    } catch {
      return true;
    }
  });
  const [ring, setRing] = useState<{ x: number; y: number; dir: -1 | 0 | 1 } | null>(null);
  const [flash, setFlash] = useState(false);
  const [saving, setSaving] = useState(false);
  const toastTimer = useRef(0);
  const say = (text: string) => {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  };
  useEffect(() => {
    if (firstSay) say(firstSay);
    walk.onSay = say;
    walk.onMode = (m) => setModeState(m);
    walk.onLook = () => setAo(walk.ao);
    return () => {
      walk.onSay = null;
      walk.onLook = null;
      walk.onMode = null;
      clearTimeout(toastTimer.current);
    };
  }, [walk]); // eslint-disable-line react-hooks/exhaustive-deps

  // The thumbnail of the last photo, by the shutter.
  const last = photos[0];
  const [thumb, setThumb] = useState<string | null>(null);
  useEffect(() => {
    if (!last) return setThumb(null);
    const u = URL.createObjectURL(last.thumb);
    setThumb(u);
    return () => URL.revokeObjectURL(u);
  }, [last]);

  // ---------------------------------------------------------------- touch
  const fingers = useRef(new Map<number, { x: number; y: number; sx: number; sy: number; t0: number; moved: boolean }>());
  const holdTimer = useRef(0);
  const lastTap = useRef<{ x: number; y: number; t: number } | null>(null);
  const walkDir = (dir: -1 | 0 | 1, at?: { x: number; y: number }) => {
    walk.setWalk(dir);
    setRing(dir && at ? { ...at, dir } : null);
  };
  const local = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* a pointer the browser no longer has */
    }
    const f = fingers.current;
    f.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t0: e.timeStamp, moved: false });
    clearTimeout(holdTimer.current);
    if (hint) dismissHint();
    if (f.size >= 2) return walkDir(-1, local(e));
    const at = local(e);
    // With the phone's motion, holding walks at once; dragging to look, a finger held still for a moment does.
    if (mode === "motion") walkDir(1, at);
    else
      holdTimer.current = window.setTimeout(() => {
        const p = fingers.current.get(e.pointerId);
        if (p && !p.moved && fingers.current.size === 1) walkDir(1, at);
      }, 280);
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = fingers.current.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) > 10) p.moved = true;
    // The first finger turns you (the second is only there to walk back).
    if ([...fingers.current.keys()][0] === e.pointerId && p.moved) walk.look(dx, dy);
    if (ring) setRing({ ...local(e), dir: ring.dir });
  };
  const up = (e: React.PointerEvent<HTMLDivElement>) => {
    const f = fingers.current;
    const p = f.get(e.pointerId);
    f.delete(e.pointerId);
    clearTimeout(holdTimer.current);
    if (f.size === 0) walkDir(0);
    else if (f.size === 1) walkDir(0);
    // A tap twice on a floor: jump there.
    // Timed by the events' own clock: a busy frame can hand them over late.
    if (p && !p.moved && e.timeStamp - p.t0 < 280 && f.size === 0) {
      const t = lastTap.current;
      const now = e.timeStamp;
      if (t && now - t.t < 350 && Math.hypot(t.x - e.clientX, t.y - e.clientY) < 40) {
        lastTap.current = null;
        const r = walk.jumpTo(e.clientX, e.clientY);
        if (r === "not-floor") say("Double-tap a floor to go there");
        else if (r === "miss") say("Double-tap the floor or the ground to go there");
      } else lastTap.current = { x: e.clientX, y: e.clientY, t: now };
    }
  };

  const dismissHint = () => {
    setHint(false);
    try {
      localStorage.setItem(HINT_KEY, "1");
    } catch {
      /* shown again next time */
    }
  };

  // ---------------------------------------------------------------- buttons
  const setMode = (m: LookMode) => {
    walk.setMode(m);
    setModeState(m);
    say(m === "motion" ? "Look around by moving the phone" : "Drag to look around");
  };
  const toTime = (t: SunTime) => {
    walk.setTime(t);
    setWhen(t);
  };
  const shoot = async () => {
    if (saving) return;
    setSaving(true);
    setFlash(true);
    setTimeout(() => setFlash(false), 140);
    try {
      const shot = await walk.takePhoto();
      await savePhoto({ project, taken: new Date().toISOString(), width: shot.width, height: shot.height, from: "phone", caption: shot.caption, blob: shot.blob });
      say("Saved to Photos");
    } catch (err) {
      say(`The photo didn't work: ${(err as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const sun = sunPosition(walk.site, when);
  const rs = sunriseSunset(walk.site, when);
  const side = (id: string, icon: IconName, label: string, on: boolean, onClick: () => void, title: string) => (
    <button type="button" className={`mw-round${on ? " on" : ""}`} onClick={onClick} aria-pressed={on} aria-label={title} title={title} data-testid={`walk-${id}`}>
      <Icon name={icon} size={22} />
      <span>{label}</span>
    </button>
  );
  const stop = (e: React.PointerEvent) => e.stopPropagation();

  return (
    <div className="mw" data-testid="walk">
      <div
        className="mw-touch"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onContextMenu={(e) => e.preventDefault()}
        data-testid="walk-surface"
      >
        {ring && <span className={`mw-ring${ring.dir < 0 ? " back" : ""}`} style={{ left: ring.x, top: ring.y }} data-testid="walk-ring" />}
      </div>
      {flash && <div className="mw-flash" />}
      <div className="mw-top" onPointerDown={stop}>
        <button type="button" className="mw-done" onClick={onExit} data-testid="walk-done">
          <Icon name="x" size={18} /> Done
        </button>
        {toast && (
          <div className="mw-toast" role="status" data-testid="walk-toast">
            {toast}
          </div>
        )}
      </div>
      <div className="mw-side" onPointerDown={stop}>
        {side("look", mode === "motion" ? "phoneMotion" : "dragLook", mode === "motion" ? "Motion" : "Drag", mode === "motion", () => setMode(mode === "motion" ? "drag" : "motion"), mode === "motion" ? "Looking with the phone's motion: tap to drag to look instead" : "Dragging to look: tap to look with the phone's motion")}
        {side("walls", ghost ? "ghost" : "walls", ghost ? "Ghost" : "Walls", ghost, () => {
          walk.setGhost(!ghost);
          setGhost(!ghost);
          say(!ghost ? "Walking through walls" : "Walls stop you again");
        }, ghost ? "Walking through walls: tap to have walls stop you" : "Walls stop you: tap to walk through them")}
        {side("sun", "sun", clock(when.minutes), sunOpen, () => setSunOpen(!sunOpen), "The sun: time of day, date and shadows")}
        {side("start", "compass", "Start", false, () => {
          walk.toStart();
          say("Back at the start");
        }, "Back to the start")}
      </div>
      {sunOpen && (
        <div className="mw-sun" onPointerDown={stop} data-testid="walk-sun-panel">
          <div className="mw-sun-row">
            <button type="button" onClick={() => toTime(shiftTime(when, { months: -1 }))} aria-label="A month earlier" data-testid="walk-month-">
              <Icon name="chevronLeft" size={18} />
            </button>
            <b data-testid="walk-when">{sunTimeText(when)}</b>
            <button type="button" onClick={() => toTime(shiftTime(when, { months: 1 }))} aria-label="A month later" data-testid="walk-month+">
              <Icon name="chevronRight" size={18} />
            </button>
            <span className="sep" />
            <span className="mw-sun-where">{sun.elevation > 0 ? `sun ${Math.round(sun.elevation)}° up` : "sun down"}</span>
          </div>
          <input
            type="range"
            min={0}
            max={1435}
            step={5}
            value={Math.round(when.minutes)}
            onChange={(e) => toTime({ ...when, minutes: Number(e.target.value) })}
            aria-label="Time of day"
            data-testid="walk-time"
          />
          <div className="mw-sun-scale">
            <span>{rs ? `up ${clock(rs.rise)}` : "00:00"}</span>
            <span>12:00</span>
            <span>{rs ? `down ${clock(rs.set)}` : "24:00"}</span>
          </div>
          <div className="mw-sun-keys">
            {(["summer", "winter", "equinox"] as const).map((k) => (
              <button type="button" key={k} onClick={() => toTime({ ...when, ...keyDate(when.year, walk.site.latitude, k) })} data-testid={`walk-${k}`}>
                {k === "summer" ? "Midsummer" : k === "winter" ? "Midwinter" : "Equinox"}
              </button>
            ))}
            <button type="button" onClick={() => toTime(startTime(null, new Date(), walk.site.utcOffset))} data-testid="walk-now">
              Now
            </button>
          </div>
          <div className="mw-look" role="group" aria-label="How it looks">
            {(
              [
                ["shadows", "Shadows", shadows, (on: boolean) => (walk.setShadows(on), setShadows(on))],
                ["ao", "Soft shading", ao, (on: boolean) => (walk.setAo(on), setAo(on))],
                ["edges", "Edges", edges, (on: boolean) => (walk.setEdges(on), setEdges(on))],
              ] as const
            ).map(([k, label, on, set]) => (
              <button type="button" key={k} className={on ? "on" : ""} aria-pressed={on} onClick={() => set(!on)} data-testid={`walk-${k}`}>
                <span className="mw-look-dot" />
                {label}
              </button>
            ))}
          </div>
          {walk.siteGuessed && <p className="mw-sun-note">No site set, so this is a guess from the phone's clock. Set the site on a computer: Settings → VR.</p>}
        </div>
      )}
      <div className="mw-bottom" onPointerDown={stop}>
        <button type="button" className="mw-thumb" onClick={onPhotos} disabled={!photos.length} aria-label={`Photos (${photos.length})`} data-testid="walk-photos">
          {thumb ? <img src={thumb} alt="" /> : <Icon name="photos" size={22} />}
          {photos.length > 0 && <span className="mw-count">{photos.length}</span>}
        </button>
        <button type="button" className="mw-shutter" onClick={shoot} disabled={saving} aria-label="Take a photo" data-testid="walk-shutter">
          <span />
        </button>
        <span className="mw-thumb-spacer" />
      </div>
      {hint && (
        <div className="mw-hint" role="dialog" aria-label="How to walk" onPointerDown={stop} data-testid="walk-hint">
          <h3>Walk through it</h3>
          <ul>
            <li>
              <Icon name={mode === "motion" ? "phoneMotion" : "dragLook"} size={22} />
              {mode === "motion" ? "Move the phone to look around; drag to turn" : "Drag to look around"}
            </li>
            <li>
              <Icon name="walk" size={22} />
              {mode === "motion" ? "Hold a finger on the screen to walk" : "Hold a finger still to walk"}; two fingers step back
            </li>
            <li>
              <Icon name="compass" size={22} />
              Double-tap a floor to jump there
            </li>
          </ul>
          <button type="button" onClick={dismissHint} data-testid="walk-hint-ok">
            Got it
          </button>
        </div>
      )}
    </div>
  );
}
