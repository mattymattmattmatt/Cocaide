// The VR notes on the desktop: what someone pinned and moved in VR, to go
// through at a desk. A pin's note can be written or changed, or the pin taken
// away; a moved piece of furniture (drawn as a ghost where it was put) is
// accepted (it becomes a Move feature of its part: the model changes, one undo
// step) or rejected. Collapsed it is a chip at the top of the view.

import { useState } from "react";
import { niceName, PIN_COLORS, PIN_WORDS, type VrFinish, type VrMeasure, type VrMove, type VrPin } from "../../doc/vr";
import { swatchName } from "../../appearance";
import { VR_FINISHES } from "./vrMenus";
import type { Vec3 } from "../../doc/types";
import { Icon } from "../icons";

const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
const mm = (v: number) => Math.round(v).toLocaleString("en-AU");

export interface VrReviewProps {
  pins: VrPin[];
  moves: VrMove[];
  hidden: boolean;
  onHidden(h: boolean): void;
  onAccept(id: string): void;
  onReject(id: string): void;
  /** Every move at once, in one change (one undo step). */
  onAcceptAll(): void;
  onRejectAll(): void;
  onPinText(id: string, text: string): void;
  onPinDelete(id: string): void;
  /** A pin ticked off (dealt with) or back on. */
  onPinDone(id: string, done: boolean): void;
  /** Measures kept from VR. */
  measures: VrMeasure[];
  onMeasureDelete(id: string): void;
  onMeasuresClear(): void;
  /** Look at a note in the view: a point (mm) and how much round it to show. */
  onFocus(at: Vec3, radius: number): void;
  /** Finishes tried on in VR: accepted (the body's appearance) or rejected, one or all. */
  finishes: VrFinish[];
  onFinishAccept(id: string): void;
  onFinishReject(id: string): void;
  onFinishesAccept(): void;
  onFinishesReject(): void;
  /** Open from the start (the phone viewer's VR notes sheet). */
  startOpen?: boolean;
}

/** A finish's name: VR's swatch or the picker's, else its colour. */
function finishName(f: VrFinish): string {
  const vr = VR_FINISHES.flatMap((g) => g.swatches).find((w) => w.appearance.color === f.look.color && (w.appearance.finish ?? "satin") === (f.look.finish ?? "satin"));
  return vr?.name ?? swatchName(f.look) ?? f.look.color;
}

export function VrReview(p: VrReviewProps) {
  const [open, setOpen] = useState(!!p.startOpen);
  const n = p.pins.length + p.moves.length + p.measures.length + p.finishes.length;
  if (!n) return null;
  const open_ = p.pins.filter((x) => !x.done).length;
  const count = (k: number, one: string) => (k ? `${k} ${one}${k === 1 ? "" : one.endsWith("sh") ? "es" : "s"}` : "");
  const pinWords = p.pins.length ? (open_ < p.pins.length ? `${open_} of ${p.pins.length} pins open` : count(p.pins.length, "pin")) : "";
  const summary = [count(p.moves.length, "move"), count(p.finishes.length, "finish"), pinWords, count(p.measures.length, "measure")].filter(Boolean).join(", ");
  // Open pins first, those dealt with after (each lot as dropped).
  const pins = [...p.pins.filter((x) => !x.done), ...p.pins.filter((x) => x.done)];
  const look = (at: Vec3, radius: number, label: string, testid: string) => (
    <button className="link vr-look" onClick={() => p.onFocus(at, radius)} title="Show it in the view" aria-label={`Show ${label} in the view`} data-testid={testid}>
      <Icon name="zoomSelection" size={12} />
    </button>
  );
  return (
    <div className={`vr-review${open ? " open" : ""}`} data-testid="vr-review">
      <button className="vr-review-chip" onClick={() => setOpen(!open)} title="What was pinned, moved and finished in VR: notes to read, moves and finishes to accept or reject" data-testid="vr-review-chip">
        <Icon name="perspective" size={13} />
        VR notes: {summary}
        <Icon name="chevronRight" size={11} className={open ? "open" : ""} />
      </button>
      {open && (
        <div className="vr-review-body">
          <div className="vr-review-bar">
            <label className="small">
              <input type="checkbox" checked={!p.hidden} onChange={(e) => p.onHidden(!e.target.checked)} data-testid="vr-review-show" /> show in the view
            </label>
            {p.moves.length > 1 && (
              <span>
                <button className="link" onClick={() => p.onAcceptAll()} data-testid="vr-accept-all">
                  Accept all moves
                </button>{" "}
                <button className="link" onClick={() => p.onRejectAll()} data-testid="vr-reject-all">
                  Reject all
                </button>
              </span>
            )}
          </div>
          {p.moves.length > 0 && <h3>Moved in VR (the orange ghosts)</h3>}
          <ul>
            {p.moves.map((m) => (
              <li key={m.id} className="vr-review-move" data-testid={`vr-move-${m.id}`}>
                <div>
                  {look([m.centre[0] + m.move[0], m.centre[1] + m.move[1], m.centre[2] + m.move[2]], 2500, niceName(m.body), `vr-look-${m.id}`)}
                  <strong title={m.body}>{niceName(m.body)}</strong>
                  {m.component && <span className="muted"> in {m.component}</span>}
                  <div className="muted small">
                    {mm(Math.hypot(m.move[0], m.move[1]))} mm{m.move[2] ? ` (${mm(m.move[2])} up)` : ""}
                    {m.turn ? `, turned ${Math.round(m.turn)}°` : ""}
                    {m.made ? ` · ${m.made.replace("T", " ")}` : ""}
                  </div>
                </div>
                <span className="vr-review-actions">
                  <button className="primary small" onClick={() => p.onAccept(m.id)} title="Move it in the model: a Move feature on its part" data-testid={`vr-accept-${m.id}`}>
                    Accept
                  </button>
                  <button className="small" onClick={() => p.onReject(m.id)} title="Leave it where it was" data-testid={`vr-reject-${m.id}`}>
                    Reject
                  </button>
                </span>
              </li>
            ))}
          </ul>
          {p.finishes.length > 0 && (
            <h3>
              Finishes tried in VR (shown in the view){" "}
              {p.finishes.length > 1 && (
                <>
                  <button className="link" onClick={p.onFinishesAccept} data-testid="vr-finishes-accept">
                    Accept all
                  </button>{" "}
                  <button className="link" onClick={p.onFinishesReject} data-testid="vr-finishes-reject">
                    Reject all
                  </button>
                </>
              )}
            </h3>
          )}
          <ul>
            {p.finishes.map((f) => (
              <li key={f.id} className="vr-review-move" data-testid={`vr-finish-${f.id}`}>
                <div>
                  {look(f.centre, 2500, niceName(f.body), `vr-look-${f.id}`)}
                  <span className="vr-pin-dot" style={{ background: f.look.color }} />
                  <strong title={f.body}>{niceName(f.body)}</strong>
                  {f.component && <span className="muted"> in {f.component}</span>}
                  <div className="muted small">
                    {finishName(f)}
                    {f.made ? ` · ${f.made.replace("T", " ")}` : ""}
                  </div>
                </div>
                <span className="vr-review-actions">
                  <button className="primary small" onClick={() => p.onFinishAccept(f.id)} title="Give it this finish in the model: its body's appearance" data-testid={`vr-finish-accept-${f.id}`}>
                    Accept
                  </button>
                  <button className="small" onClick={() => p.onFinishReject(f.id)} title="Leave it as it was" data-testid={`vr-finish-reject-${f.id}`}>
                    Reject
                  </button>
                </span>
              </li>
            ))}
          </ul>
          {p.pins.length > 0 && <h3>Pins</h3>}
          <ul>
            {pins.map((pin) => (
              <li key={pin.id} className={`vr-review-pin${pin.done ? " done" : ""}`} data-testid={`vr-pin-${pin.id}`}>
                <input type="checkbox" checked={!!pin.done} onChange={(e) => p.onPinDone(pin.id, e.target.checked)} title={pin.done ? "Dealt with: untick to open it again" : "Tick when it has been dealt with"} aria-label="Dealt with" data-testid={`vr-pin-done-${pin.id}`} />
                <span className="vr-pin-dot" style={{ background: hex(PIN_COLORS[pin.tag]) }} />
                <div className="vr-pin-body">
                  {look(pin.at, 1800, PIN_WORDS[pin.tag], `vr-look-${pin.id}`)}
                  <strong>{PIN_WORDS[pin.tag]}</strong>
                  <span className="muted small"> at {mm(pin.at[0])}, {mm(pin.at[1])}</span>
                  <input
                    type="text"
                    defaultValue={pin.text ?? ""}
                    placeholder="Add a note…"
                    onBlur={(e) => e.target.value !== (pin.text ?? "") && p.onPinText(pin.id, e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                    data-testid={`vr-pin-text-${pin.id}`}
                  />
                  {pin.audio && <audio className="vr-pin-audio" controls preload="none" src={pin.audio} aria-label="The spoken note" data-testid={`vr-pin-audio-${pin.id}`} />}
                </div>
                <button className="icon" aria-label="Take the pin away" onClick={() => p.onPinDelete(pin.id)} data-testid={`vr-pin-delete-${pin.id}`}>
                  <Icon name="x" size={12} />
                </button>
              </li>
            ))}
          </ul>
          {p.measures.length > 0 && (
            <h3>
              Measured in VR{" "}
              <button className="link" onClick={p.onMeasuresClear} data-testid="vr-measures-clear">
                Clear all
              </button>
            </h3>
          )}
          <ul>
            {p.measures.map((m) => {
              const len = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1], m.b[2] - m.a[2]);
              const mid: Vec3 = [(m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2, (m.a[2] + m.b[2]) / 2];
              return (
                <li key={m.id} className="vr-review-measure" data-testid={`vr-measure-${m.id}`}>
                  <div>
                    {look(mid, Math.max(1200, len * 0.8), "the measure", `vr-look-${m.id}`)}
                    <strong>{m.text ?? `${mm(len)} mm`}</strong>
                    {m.made && <div className="muted small">{m.made.replace("T", " ")}</div>}
                  </div>
                  <button className="icon" aria-label="Take the measure away" onClick={() => p.onMeasureDelete(m.id)} data-testid={`vr-measure-delete-${m.id}`}>
                    <Icon name="x" size={12} />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
