// Settings: the units, the mouse, the keyboard shortcuts, and which model
// answers right-click asks. The mouse and keys apply as you change them and
// are kept in this browser; the assistant's settings apply on Save.

import { useEffect, useState } from "react";
import { MODELS, type Effort } from "../../ask/models";
import { Icon } from "../icons";
import { bindKey, COMMAND_GROUPS, COMMANDS, keyFor, keyOf, resetInputPrefs, setInputPrefs, useInputPrefs, type MouseScheme } from "../input";
import { logText, readLog } from "./log";
import { loadSpin, saveSpin } from "../sketcher/modify";
import { MAX_ROTATE_SPEED, MIN_ROTATE_SPEED, resetViewPrefs, setViewPrefs, useViewPrefs } from "../viewport/viewPrefs";
import { HAS_PROXY, type AskSettings, type Provider } from "./settings";
import { setVrPrefs, useVrPrefs, vrSupported, type VrQuality, type WristMapMode } from "../vr/vrPrefs";
import type { VrSite, VrStart, VrSun, VrView } from "../../doc/vr";
import { OllamaSettingsPanel } from "./OllamaSettings";
import { ClaudeCodeSettingsPanel } from "./ClaudeCodeSettings";

export type SettingsTab = "units" | "mouse" | "keyboard" | "vr" | "assistant";
const TABS: [SettingsTab, string][] = [
  ["units", "Units"],
  ["mouse", "Mouse"],
  ["keyboard", "Keyboard"],
  ["vr", "VR"],
  ["assistant", "Assistant"],
];

interface Props {
  settings: AskSettings;
  onSave(s: AskSettings): void;
  onClose(): void;
  tab?: SettingsTab;
  /** The VR walkthrough's start point in this document, and placing or clearing it. */
  vr?: {
    start: VrStart | null;
    onPlace(): void;
    onClear(): void;
    /** The site (for the sun in VR) and the date and time VR starts at; null clears one. */
    site?: VrSite | null;
    sun?: VrSun | null;
    onSun?(patch: { site?: VrSite | null; sun?: VrSun | null }): void;
    /** Places saved in VR (Go to > Save this spot): renamed or removed here. */
    views?: VrView[];
    onViews?(views: VrView[]): void;
  };
  /** Live link: follow a part file through the bridge (the settings as typed, not yet saved). */
  onFollow?(path: string, bridge: AskSettings["bridge"]): void;
}

export function AskSettingsDialog({ settings, onSave, onClose, onFollow, vr, tab: initial = "assistant" }: Props) {
  const [s, setS] = useState(settings);
  const [tab, setTab] = useState<SettingsTab>(initial);
  const effort = MODELS.find((m) => m.id === s.model)?.effort ?? false;
  const entries = readLog().length;
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        className="modal settings"
        role="dialog"
        aria-label="Settings"
        data-testid="ask-settings"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(s);
          onClose();
        }}
      >
        <h2>Settings</h2>
        <div className="tabs settings-tabs" role="tablist">
          {TABS.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} data-testid={`settings-tab-${id}`}>
              {label}
            </button>
          ))}
        </div>
        <div className="settings-body">
          {tab === "units" && <UnitsTab />}
          {tab === "mouse" && <MouseTab />}
          {tab === "keyboard" && <KeyboardTab />}
          {tab === "vr" && <VrTab vr={vr} />}
          {tab === "assistant" && (
            <>
              <p className="muted small">
                Right-click anything (a feature, face, edge, sketch entity, failed rebuild) and choose Ask AI… to ask about it or change it. The ask sends what
                you right-clicked to the model, with an outline of the part when it may change the whole part. Every change is a proposal you accept or discard.
                Modelling and STEP export work without any of this.
              </p>
              <label className="field">
                <span className="field-label">May change</span>
                <select value={s.reach} onChange={(e) => setS({ ...s, reach: e.target.value as AskSettings["reach"] })} data-testid="ask-reach-default">
                  <option value="part">The whole part (what you right-click is the focus)</option>
                  <option value="target">Only what you right-click</option>
                </select>
              </label>
              <label className="field">
                <span className="field-label">AI provider</span>
                <select value={s.provider} onChange={(e) => setS({ ...s, provider: e.target.value as Provider })} data-testid="ask-provider">
                  <option value="anthropic">Anthropic Claude</option>
                  <option value="ollama">Ollama (local)</option>
                  <option value="claude-code">Your subscription: Claude Code or Grok (local bridge)</option>
                </select>
              </label>
              {s.provider === "ollama" && <OllamaSettingsPanel value={s.ollama} onChange={(ollama) => setS({ ...s, ollama })} />}
              {s.provider === "claude-code" && <ClaudeCodeSettingsPanel value={s.bridge} onChange={(bridge) => setS({ ...s, bridge })} onFollow={onFollow} />}
              {s.provider === "anthropic" && (
                <>
                  <label className="field">
                    <span className="field-label">Model</span>
                    <select value={s.model} onChange={(e) => setS({ ...s, model: e.target.value })} data-testid="ask-model">
                      {MODELS.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {effort && (
                    <label className="field">
                      <span className="field-label">Effort</span>
                      <select value={s.effort} onChange={(e) => setS({ ...s, effort: e.target.value as Effort })}>
                        <option value="low">Low (fastest)</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                      </select>
                    </label>
                  )}
                  <label className="field">
                    <span className="field-label">API key</span>
                    <input
                      type="password"
                      autoComplete="off"
                      placeholder={HAS_PROXY ? "Not needed: the dev server adds it" : "sk-ant-…"}
                      value={s.apiKey}
                      onChange={(e) => setS({ ...s, apiKey: e.target.value })}
                      data-testid="ask-api-key"
                    />
                  </label>
                  <p className="muted small">
                    {HAS_PROXY
                      ? "The dev server holds ANTHROPIC_API_KEY and forwards asks to the Anthropic API, so this page never sees a key. A key typed here is used instead."
                      : "The key is kept in this browser only and sent only to api.anthropic.com. To keep it out of the page, start the dev server with ANTHROPIC_API_KEY set instead."}
                  </p>
                </>
              )}
            </>
          )}
        </div>
        <div className="modal-buttons">
          {tab === "assistant" && (
            <button
              type="button"
              disabled={entries === 0}
              onClick={() => {
                const url = URL.createObjectURL(new Blob([logText()], { type: "application/jsonl" }));
                const a = document.createElement("a");
                a.href = url;
                a.download = "cocaide-asks.jsonl";
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
            >
              Download ask log ({entries})
            </button>
          )}
          {(tab === "mouse" || tab === "keyboard") && (
            <button
              type="button"
              onClick={() => {
                resetInputPrefs();
                resetViewPrefs();
              }}
              data-testid="settings-reset-input"
              title="The mouse, the view's rotation and every key back to their defaults"
            >
              Reset to defaults
            </button>
          )}
          <span className="sep" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" data-testid="ask-settings-save">
            Save
          </button>
        </div>
      </form>
    </div>
  );
}

/** Settings > VR: what the walkthrough is, where it starts, how you move. */
function VrTab({ vr }: { vr?: Props["vr"] }) {
  const p = useVrPrefs();
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => {
    void vrSupported().then(setOk);
  }, []);
  return (
    <>
      <p className="muted small">
        Walk around your design at full size in a VR headset. Open Cocaide in the headset&apos;s browser (on a Meta Quest: the Browser app), open the file, and an{" "}
        <strong>VR</strong> button appears in the view&apos;s bar at the bottom; on a computer it stays hidden. To get a project onto the headset, use <strong>Share</strong> in the top bar: get a code on your computer, type it on the headset.
      </p>
      <ul className="muted small vr-help">
        <li>A part (the Model tab) is held to inspect: grip to pick it up (point at it, or reach into it); let go and it stays in the air; both grips turn it and stretch it bigger or smaller (measures stay true size); A back to true size, B bring it back, Y undo; the menu&apos;s Walk in it stands you in it instead (as a part with a start point does). An assembly is walked through:</li>
        <li>Left trigger: aim the arc, let go to teleport (onto floors). Left stick: walk. Right stick: turn.</li>
        <li>X: the menu (point with the right hand, pull the trigger): tools, snapping, the kind of pin, roof off, the dollhouse, the next pin, leave VR.</li>
        <li>Right trigger: the tool in use. Measure: point to point (snaps to corners and edges unless switched off). Pin: a note where you point. Move: drag furniture along the floor.</li>
        <li>Either grip: pick up furniture; the right stick turns it while you hold it. A: undo. B: roof off. Y: back to the start.</li>
        <li>Pins and moved furniture are saved to the file as proposals when you leave VR: the VR notes at the top of the view list them, the moves shown as orange ghosts, to accept or reject.</li>
      </ul>
      <p className="small" data-testid="vr-support">
        {ok === null ? "Checking this browser…" : ok ? "This browser can do VR: the button is in the view's bar." : "This browser can't do VR (it is not a headset's browser)."}
      </p>
      <div className="field">
        <span className="field-label">Start point</span>
        <span className="vr-start">
          <span data-testid="vr-start-readout">{vr?.start ? `X ${Math.round(vr.start.at[0])}, Y ${Math.round(vr.start.at[1])}, Z ${Math.round(vr.start.at[2])}, facing ${Math.round(vr.start.heading)}°` : "Not set: in front of the model, facing it"}</span>
          <span className="row">
            <button type="button" onClick={() => vr?.onPlace()} disabled={!vr} data-testid="vr-start-place">
              Set the start point in the view…
            </button>
            {vr?.start && (
              <button type="button" className="link" onClick={() => vr.onClear()} data-testid="vr-start-clear">
                Clear it
              </button>
            )}
          </span>
          <span className="muted small">Click the floor where you want to stand, then the way to face. It is saved in the file, so whoever opens it in a headset starts there.</span>
        </span>
      </div>
      {vr?.onViews && (vr.views?.length ?? 0) > 0 && <VrViewFields views={vr.views ?? []} onViews={vr.onViews} />}
      {vr?.onSun && <VrSunFields site={vr.site ?? null} sun={vr.sun ?? null} onSun={vr.onSun} />}
      <label className="field">
        <span className="field-label">Show the start</span>
        <span className="check-line">
          <input type="checkbox" checked={p.showStart} onChange={(e) => setVrPrefs({ ...p, showStart: e.target.checked })} data-testid="vr-show-start" />
          <span>a figure where you will stand, in the 3D view</span>
        </span>
      </label>
      <label className="field">
        <span className="field-label">VR button</span>
        <span className="check-line">
          <input type="checkbox" checked={p.button} onChange={(e) => setVrPrefs({ ...p, button: e.target.checked })} data-testid="vr-button-pref" />
          <span>show it on a headset</span>
        </span>
      </label>
      <label className="field">
        <span className="field-label">Walk with the stick</span>
        <span className="check-line">
          <input type="checkbox" checked={p.smooth} onChange={(e) => setVrPrefs({ ...p, smooth: e.target.checked })} data-testid="vr-smooth" />
          <span>as well as teleporting (off if it makes you queasy)</span>
        </span>
      </label>
      <label className="field">
        <span className="field-label">Comfort vignette</span>
        <span className="check-line">
          <input type="checkbox" checked={p.vignette} onChange={(e) => setVrPrefs({ ...p, vignette: e.target.checked })} data-testid="vr-vignette" />
          <span>darken the edges while walking with the stick</span>
        </span>
      </label>
      <label className="field">
        <span className="field-label">Walking speed</span>
        <select value={p.speed} onChange={(e) => setVrPrefs({ ...p, speed: Number(e.target.value) })} data-testid="vr-speed">
          <option value={1}>Slow (1 m/s)</option>
          <option value={1.4}>Walking (1.4 m/s)</option>
          <option value={2}>Brisk (2 m/s)</option>
        </select>
      </label>
      <label className="field">
        <span className="field-label">Snap turn</span>
        <select value={p.snapTurn} onChange={(e) => setVrPrefs({ ...p, snapTurn: Number(e.target.value) as 30 | 45 | 90 })} data-testid="vr-snap">
          <option value={30}>30°</option>
          <option value={45}>45°</option>
          <option value={90}>90°</option>
        </select>
      </label>
      <label className="field">
        <span className="field-label">Roof off above</span>
        <select value={p.cutAbove} onChange={(e) => setVrPrefs({ ...p, cutAbove: Number(e.target.value) })} data-testid="vr-cut">
          <option value={2100}>2100 mm</option>
          <option value={2300}>2300 mm</option>
          <option value={2600}>2600 mm</option>
        </select>
      </label>
      <label className="field">
        <span className="field-label">Menu</span>
        <span className="check-line">
          <input type="checkbox" checked={p.menuOnHand} onChange={(e) => setVrPrefs({ ...p, menuOnHand: e.target.checked })} data-testid="vr-menu-hand" />
          <span>held on the left hand (point at it with the right), instead of floating in front of you</span>
        </span>
      </label>
      <label className="field">
        <span className="field-label">Hand labels</span>
        <span className="check-line">
          <input type="checkbox" checked={p.hints} onChange={(e) => setVrPrefs({ ...p, hints: e.target.checked })} data-testid="vr-hints" />
          <span>small labels on the controllers saying what the buttons do</span>
        </span>
      </label>
      <label className="field">
        <span className="field-label">Wrist map</span>
        <select value={p.wristMap} onChange={(e) => setVrPrefs({ ...p, wristMap: e.target.value as WristMapMode })} data-testid="vr-wrist-map">
          <option value="auto">When you look at your left wrist</option>
          <option value="always">Always on the left wrist</option>
          <option value="off">Off</option>
        </select>
      </label>
      <label className="field">
        <span className="field-label">Picture</span>
        <select value={p.quality} onChange={(e) => setVrPrefs({ ...p, quality: e.target.value as VrQuality })} data-testid="vr-quality">
          <option value="smooth">Smoother (fewer pixels: big models)</option>
          <option value="standard">Standard</option>
          <option value="sharp">Sharper (crisper writing, harder work)</option>
        </select>
      </label>
    </>
  );
}

/** "-33.8688, 151.2093" (as a map's "copy the coordinates" gives them) → [latitude, longitude]; null when it isn't that. */
export function parseLatLon(text: string): [number, number] | null {
  const m = text.trim().match(/^(-?\d+(?:\.\d+)?)\s*°?\s*([NS])?[\s,;]+(-?\d+(?:\.\d+)?)\s*°?\s*([EW])?$/i);
  if (!m) return null;
  const lat = Number(m[1]) * (m[2] && m[2].toUpperCase() === "S" ? -1 : 1);
  const lon = Number(m[3]) * (m[4] && m[4].toUpperCase() === "W" ? -1 : 1);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The site (where the design stands, which way north is) and the sun VR starts with: saved in the file. */
function VrSunFields({ site, sun, onSun }: { site: VrSite | null; sun: VrSun | null; onSun(patch: { site?: VrSite | null; sun?: VrSun | null }): void }) {
  const [where, setWhere] = useState(site ? `${site.latitude}, ${site.longitude}` : "");
  useEffect(() => setWhere(site ? `${site.latitude}, ${site.longitude}` : ""), [site]);
  const offsetNow = -new Date().getTimezoneOffset() / 60;
  const base: VrSite = site ?? { latitude: 0, longitude: 0, utcOffset: offsetNow, north: 90 };
  const setSite = (patch: Partial<VrSite>) => onSun({ site: { ...base, ...patch } });
  const bad = where.trim() !== "" && !parseLatLon(where);
  const year = new Date().getFullYear();
  return (
    <>
      <div className="field">
        <span className="field-label">Site</span>
        <span className="vr-site">
          <input
            type="text"
            value={where}
            placeholder="latitude, longitude (e.g. -33.87, 151.21)"
            onChange={(e) => setWhere(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            onBlur={() => {
              const ll = parseLatLon(where);
              if (ll) setSite({ latitude: ll[0], longitude: ll[1], ...(site ? {} : { utcOffset: Math.round((ll[1] / 15) * 2) / 2 }) });
              else if (!where.trim() && site) onSun({ site: null });
            }}
            aria-invalid={bad}
            data-testid="vr-site-latlon"
          />
          {bad && <span className="error small">Type the latitude and longitude, e.g. -33.87, 151.21 (south and west negative)</span>}
          {site && (
            <span className="row">
              <label>
                UTC{" "}
                <input type="number" step={0.5} min={-12} max={14} value={site.utcOffset} onChange={(e) => e.target.value !== "" && setSite({ utcOffset: Number(e.target.value) })} data-testid="vr-site-utc" style={{ width: "4.5em" }} />
              </label>
              <label>
                North at{" "}
                <input type="number" step={1} value={site.north} onChange={(e) => e.target.value !== "" && setSite({ north: Number(e.target.value) })} data-testid="vr-site-north" style={{ width: "4.5em" }} />°
              </label>
            </span>
          )}
          <span className="muted small">
            Where the design stands, for the sun in VR: paste the coordinates from a map. UTC is the site&apos;s clock ahead of UTC (add 1 for summer time). North is the way north points in plan, degrees counter-clockwise from +X: 90 if +Y is north, 0 if +X is.
          </span>
        </span>
      </div>
      <div className="field">
        <span className="field-label">Sun</span>
        <span className="vr-sun">
          <span className="row">
            <input
              type="date"
              value={sun ? `${year}-${pad(sun.month)}-${pad(sun.day)}` : ""}
              onChange={(e) => {
                const m = e.target.value.match(/^\d{4}-(\d{2})-(\d{2})$/);
                if (m) onSun({ sun: { ...(sun ?? { minutes: 720 }), month: Number(m[1]), day: Number(m[2]) } });
              }}
              data-testid="vr-sun-date"
            />
            <input
              type="time"
              value={sun ? `${pad(Math.floor(sun.minutes / 60))}:${pad(sun.minutes % 60)}` : ""}
              onChange={(e) => {
                const m = e.target.value.match(/^(\d{2}):(\d{2})/);
                const now = new Date();
                if (m) onSun({ sun: { ...(sun ?? { month: now.getMonth() + 1, day: now.getDate() }), minutes: Number(m[1]) * 60 + Number(m[2]) } });
              }}
              data-testid="vr-sun-time"
            />
            {sun && (
              <button type="button" className="link" onClick={() => onSun({ sun: null })} data-testid="vr-sun-now">
                Now instead
              </button>
            )}
          </span>
          <label className="check-line">
            <input type="checkbox" checked={sun?.shadows !== false} onChange={(e) => sun && onSun({ sun: { ...sun, ...(e.target.checked ? { shadows: undefined } : { shadows: false }) } })} disabled={!sun} data-testid="vr-sun-shadows" />
            <span>shadows (turn off for a big model on an older headset)</span>
          </label>
          <span className="muted small">The date and time VR starts at; empty: now. In VR the menu&apos;s Sun page changes it: month, week, hour, midsummer, midwinter, sunrise, sunset, play the day, shadows on or off.</span>
        </span>
      </div>
    </>
  );
}

function UnitsTab() {
  return (
    <>
      <div className="field">
        <span className="field-label">Lengths</span>
        <span className="units-readout" data-testid="settings-units">
          Millimetres (mm), metric
        </span>
      </div>
      <p className="muted small">Every length is in millimetres, angles in degrees and mass in kilograms. Parts are saved in millimetres.</p>
      <SpinSteps />
    </>
  );
}

/** The Modify box's spin buttons (and ↑/↓): how far one step goes, kept in this browser. */
function SpinSteps() {
  const [text, setText] = useState(() => {
    const s = loadSpin();
    return { length: String(s.length), angle: String(s.angle) };
  });
  const field = (key: keyof typeof text, label: string, unit: string) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <span className="row">
        <input
          type="number"
          min={0}
          step="any"
          value={text[key]}
          aria-invalid={!(Number(text[key]) > 0) || undefined}
          onChange={(e) => {
            const next = { ...text, [key]: e.target.value };
            setText(next);
            // Saved once both are steps above zero; a field being retyped waits.
            const length = Number(next.length);
            const angle = Number(next.angle);
            if (length > 0 && angle > 0 && Number.isFinite(length + angle)) saveSpin({ length, angle });
          }}
          data-testid={`settings-spin-${key}`}
        />
        <span className="unit">{unit}</span>
      </span>
    </label>
  );
  return (
    <fieldset className="spin-steps">
      <legend>Spin box increments (the Modify box's ▲▼ and arrow keys)</legend>
      {field("length", "Length", "mm")}
      {field("angle", "Angle", "°")}
    </fieldset>
  );
}

/** What each mouse action does, by scheme: the reference beside the choice. */
const MOUSE_ROWS: Record<MouseScheme, [string, string][]> = {
  standard: [
    ["Middle-drag", "Rotate: the part spins in place, about its middle (zoomed in, about the part in the middle of the view)"],
    ["Ctrl + middle-drag", "Pan"],
    ["Shift + middle-drag", "Zoom"],
    ["Alt + middle-drag", "Roll in the screen"],
    ["Middle-click the part", "Pin the rotation centre there (a marker shows it); middle-click empty space or Esc to clear it"],
    ["Middle double-click", "Zoom to fit"],
    ["Drag the view cube", "Turn the view, as a middle-drag does; click a face, an edge or a corner to look from there"],
    ["Wheel", "Zoom at the pointer: toward you zooms in"],
    ["Left-click", "Select; Ctrl- or Shift-click adds"],
    ["Alt + left-click", "Select the face behind the one under the pointer (again: the next one behind)"],
    ["Left-drag", "Box select: left to right takes what is inside, right to left what it touches"],
    ["Right-click", "The menu for what is under the pointer: Select other…, Ask AI…"],
    ["Right-drag", "Pan"],
  ],
  trackpad: [
    ["Drag", "Rotate the part in place (in a sketch: dragging empty space; pan in a drawing)"],
    ["Shift + drag", "Pan"],
    ["Two-finger scroll or pinch", "Zoom at the pointer"],
    ["Click", "Select; Ctrl- or Shift-click adds"],
    ["Alt + click", "Select the face behind the one under the pointer"],
    ["Right-click (two-finger click)", "The menu for what is under the pointer: Select other…, Ask AI…"],
    ["Right-drag", "Pan"],
    ["Middle button", "As in the standard scheme, if there is one: middle-click the part pins the rotation centre"],
  ],
};

function MouseTab() {
  const prefs = useInputPrefs();
  const view = useViewPrefs();
  const speed = Math.round(view.rotateSpeed * 100);
  return (
    <>
      <div className="field">
        <span className="field-label">Mouse</span>
        <select value={prefs.mouse} onChange={(e) => setInputPrefs({ ...prefs, mouse: e.target.value as MouseScheme })} data-testid="settings-mouse">
          <option value="standard">Standard (middle button rotates)</option>
          <option value="trackpad">Trackpad (left-drag rotates)</option>
        </select>
      </div>
      <label className="check settings-check">
        <input
          type="checkbox"
          checked={prefs.reverseWheel}
          onChange={(e) => setInputPrefs({ ...prefs, reverseWheel: e.target.checked })}
          data-testid="settings-reverse-wheel"
        />
        Reverse the wheel's zoom direction
      </label>
      <div className="field">
        <span className="field-label">Rotation speed</span>
        <span className="row settings-speed">
          <input
            type="range"
            min={MIN_ROTATE_SPEED * 100}
            max={MAX_ROTATE_SPEED * 100}
            step={10}
            value={speed}
            onChange={(e) => setViewPrefs({ ...view, rotateSpeed: Number(e.target.value) / 100 })}
            aria-label="Rotation speed, per cent"
            aria-valuetext={`${speed} %`}
            title="At 100 %, dragging across the view's height turns the part half a turn"
            data-testid="settings-rotate-speed"
          />
          <output data-testid="settings-rotate-speed-value">{speed} %</output>
        </span>
      </div>
      <label className="check settings-check" title="Rotating turns about the vertical (Z) and tips up and down, never rolling the part over: like a turntable">
        <input
          type="checkbox"
          checked={view.turntable}
          onChange={(e) => setViewPrefs({ ...view, turntable: e.target.checked })}
          data-testid="settings-turntable"
        />
        Keep Z up while rotating
      </label>
      <label
        className="check settings-check"
        title="Standard views, Fit, the view cube, named views and Previous view glide over a quarter of a second (never with the system's reduce motion)"
      >
        <input type="checkbox" checked={view.animate} onChange={(e) => setViewPrefs({ ...view, animate: e.target.checked })} data-testid="settings-animate" />
        Animate view changes
      </label>
      <label className="check settings-check" title="Opening a sketch (a new one, or one you edit) turns the view square onto its plane, its x to the right">
        <input
          type="checkbox"
          checked={view.sketchFace}
          onChange={(e) => setViewPrefs({ ...view, sketchFace: e.target.checked })}
          data-testid="settings-sketch-face"
        />
        Turn to face the sketch when it opens
      </label>
      <label className="check settings-check" title="Finishing or cancelling a sketch turns the view back to where it was before the sketch opened">
        <input
          type="checkbox"
          checked={view.sketchReturn}
          onChange={(e) => setViewPrefs({ ...view, sketchReturn: e.target.checked })}
          data-testid="settings-sketch-return"
        />
        Return to the previous view after a sketch
      </label>
      <table className="settings-table" data-testid="mouse-table">
        <tbody>
          {MOUSE_ROWS[prefs.mouse].map(([how, what]) => (
            <tr key={how}>
              <th>{how}</th>
              <td>{how === "Wheel" && prefs.reverseWheel ? "Zoom at the pointer: away from you zooms in" : what}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">Changes apply at once and are kept in this browser.</p>
    </>
  );
}

function KeyboardTab() {
  const prefs = useInputPrefs();
  const [recording, setRecording] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // While recording, the next key press is the new key: Escape keeps the old one, Backspace clears it.
  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return setRecording(null);
      const key = e.key === "Backspace" ? null : keyOf(e);
      // A modifier on its own: wait for the key it goes with.
      if (key === null && e.key !== "Backspace") return;
      const label = COMMANDS.find((c) => c.id === recording)?.label ?? recording;
      if (key && /^Ctrl\+(N|T|W)$/.test(key)) {
        setNote(`${key} belongs to the browser and can't be used. Pick another.`);
        return;
      }
      const lost = bindKey(recording, key);
      setNote(key ? `${label}: ${key}${lost ? `, taken from ${lost}` : ""}.` : `${label}: no key.`);
      setRecording(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording]);
  return (
    <>
      <p className="muted small">
        Click a key to change it, then press the new one. Backspace clears it, Escape keeps it. The defaults are the standard CAD ones; Ctrl+N, Ctrl+T and
        Ctrl+W belong to the browser.
      </p>
      {note && (
        <p className="small settings-note" role="status" data-testid="keys-note">
          {note}
        </p>
      )}
      <div className="keys-scroll">
        <table className="settings-table keys" data-testid="keys-table">
          {COMMAND_GROUPS.map((g) => (
            <tbody key={g}>
              <tr>
                <th colSpan={2} className="keys-group">
                  {g}
                </th>
              </tr>
              {COMMANDS.filter((c) => c.group === g && !c.planned).map((c) => {
                const k = keyFor(c.id, prefs);
                const changed = c.id in prefs.keys;
                return (
                  <tr key={c.id}>
                    <td>{c.label}</td>
                    <td className="key-cell">
                      <button
                        type="button"
                        className={`key-chip${recording === c.id ? " recording" : ""}${k ? "" : " none"}${changed ? " changed" : ""}`}
                        onClick={() => {
                          setNote(null);
                          setRecording(recording === c.id ? null : c.id);
                        }}
                        title={changed ? `Changed from ${c.key ?? "none"}` : "Click, then press a key"}
                        data-testid={`key-${c.id}`}
                      >
                        {recording === c.id ? (
                          "Press a key…"
                        ) : k ? (
                          <kbd>{k}</kbd>
                        ) : (
                          <>
                            <Icon name="plus" size={12} />
                            add
                          </>
                        )}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
    </>
  );
}

/** The places saved in VR: rename (on leaving the box) or remove each. */
function VrViewFields({ views, onViews }: { views: VrView[]; onViews(views: VrView[]): void }) {
  return (
    <div className="field">
      <span className="field-label">Places</span>
      <span className="vr-start">
        {views.map((v) => (
          <span className="row" key={v.id}>
            <input
              type="text"
              defaultValue={v.name}
              maxLength={60}
              aria-label={`Name of ${v.name}`}
              data-testid={`vr-view-name-${v.id}`}
              onBlur={(e) => {
                const name = e.target.value.trim();
                if (name && name !== v.name) onViews(views.map((x) => (x.id === v.id ? { ...x, name } : x)));
                else e.target.value = v.name;
              }}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault(); // not the dialog's Save
                (e.target as HTMLInputElement).blur();
              }}
            />
            <button type="button" className="link" onClick={() => onViews(views.filter((x) => x.id !== v.id))} data-testid={`vr-view-delete-${v.id}`}>
              Remove
            </button>
          </span>
        ))}
        <span className="muted small">Saved in VR with the menu&apos;s Go to &gt; Save this spot; the headset&apos;s Go to page lists them to stand at.</span>
      </span>
    </div>
  );
}
