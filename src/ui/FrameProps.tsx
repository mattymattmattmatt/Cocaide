// Properties of a frame's features (Phases I and J): members, joints, end caps
// and gussets. Each field commits one command; a change that touches several
// features (every member of a size) is one undo step.

import { CornerPanel, framesCorners } from "./weldment/CornerPanel";
import type { Command, RawDocument } from "../doc/commands";
import { nextId } from "../doc/commands";
import type { MemberFeature, ProfileDef, Vec3 } from "../doc/types";
import { memberFrame } from "../geom/member";
import { sectionAt } from "../geom/section";
import { memberAtNode, validateDocument } from "../doc/validate";
import { framesOf } from "../weldment/sketchNodes";
import type { RebuildView } from "../worker/protocol";
import { anglesText } from "../weldment/cutlist";
import { Field, NumberInput, Select, TextInput, Vec3Input, type NumberValue } from "./fields";

type Raw = Record<string, unknown>;

export interface FrameActions {
  /** Adds a feature and selects it. */
  onCreate(feature: Raw): void;
  /** Several commands as one undo step; the problem, or null. */
  onBatch(cmds: Command[]): string | null;
  /** Tells the user what went wrong. */
  onError?(text: string): void;
  /** A member under the pointer in a panel: lit up in the view (null: none). */
  onHoverMember?(id: string | null): void;
}

const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;

/** The members at a node, from the validated document: those that end there, and those that pass through. */
function membersAt(doc: RawDocument, node: string, view?: RebuildView | null): { ending: MemberFeature[]; passing: MemberFeature[] } {
  const v = validateDocument(doc, { sketchFrames: framesOf(view?.sketches) });
  const at = v.nodes[node];
  const members = v.features.flatMap((x) => (x.feature?.op === "member" ? [x.feature] : []));
  if (!at) return { ending: [], passing: [] };
  return {
    ending: members.filter((m) => memberAtNode(m, node, at) === "ends"),
    passing: members.filter((m) => memberAtNode(m, node, at) === "passes"),
  };
}

const bodyOf = (m: { id: string; newBody?: string }) => m.newBody ?? m.id;

/** The next free weld id: w1, w2, ... */
export function nextWeldId(doc: RawDocument): string {
  const taken = new Set((Array.isArray(doc.welds) ? doc.welds : []).map((w) => (w as { id?: unknown }).id));
  for (let k = 1; ; k++) if (!taken.has(`w${k}`)) return `w${k}`;
}

// ------------------------------------------------------------------ member

export function MemberProps({
  f,
  resolved,
  doc,
  view,
  update,
  rename,
  actions,
}: {
  f: Raw;
  resolved: Raw;
  doc: RawDocument;
  view: RebuildView | null;
  update(p: Raw): unknown;
  rename(from: string, to: string): unknown;
  actions?: FrameActions;
}) {
  const profiles = (doc.profiles ?? {}) as Record<string, ProfileDef>;
  const profile = profiles[String(f.profile)];
  const sizes = profile?.sizes.map((s) => s.designation) ?? [];
  const nodes = validateDocument(doc, { sketchFrames: framesOf(view?.sketches) }).nodes;
  const point = (end: unknown): Vec3 | null => (typeof end === "string" ? (nodes[end] ?? null) : (end as Vec3));
  const from = point(resolved.from);
  const to = point(resolved.to);
  const d = from && to ? (to.map((c, i) => c - from[i]) as Vec3) : null;
  const length = d ? Math.hypot(...d) : 0;
  const body = typeof f.newBody === "string" ? f.newBody : String(f.id);
  const measured = view?.measurements?.members.find((m) => m.id === f.id);
  const alike = doc.features.filter((g) => g.op === "member" && g.profile === f.profile && g.size === f.size);
  const onNodes = typeof f.from === "string" || typeof f.to === "string";
  /** An end cut set; a plane feature made after the member (just made for this cut) moves up above it first, in the same step. */
  const cutUpdate = (p: Raw) => {
    const cut = (p.cutStart ?? p.cutEnd) as Raw | null | undefined;
    const datum = (cut?.to as Raw | undefined)?.datum;
    const here = doc.features.findIndex((g) => g.id === f.id);
    const there = typeof datum === "string" ? doc.features.findIndex((g) => g.id === datum) : -1;
    if (actions && here >= 0 && there > here) {
      const problem = actions.onBatch([{ type: "reorderFeature", id: datum as string, index: here }, { type: "updateFeature", id: String(f.id), patch: p }]);
      if (problem) actions.onError?.(problem);
      return;
    }
    return update(p);
  };
  return (
    <>
      <Field label="Profile">
        <Select
          value={String(f.profile)}
          options={Object.keys(profiles).map((p): [string, string] => [p, p])}
          testId="prop-profile-name"
          onChange={(v) => update({ profile: v, size: profiles[v].sizes[0].designation })}
        />
      </Field>
      <Field label="Size">
        <Select value={String(f.size)} options={sizes.map((s): [string, string] => [s, s])} testId="prop-size" onChange={(v) => update({ size: v })} />
      </Field>
      {alike.length > 1 && actions && (
        <Field label="All like it" hint={`Every ${alike.length} members of ${String(f.size)}, as one change`}>
          <select
            value=""
            data-testid="prop-size-all"
            onChange={(e) => {
              const size = e.target.value;
              if (size) actions.onBatch(alike.map((g) => ({ type: "updateFeature", id: String(g.id), patch: { size } })));
            }}
          >
            <option value="">Switch all {alike.length} to…</option>
            {sizes
              .filter((s) => s !== f.size)
              .map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
          </select>
        </Field>
      )}
      <EndField label="From" value={f.from} at={from} nodes={nodes} onChange={(v) => update({ from: v })} testId="prop-from" />
      <EndField label="To" value={f.to} at={to} nodes={nodes} onChange={(v) => update({ to: v })} testId="prop-to" />
      <Field label="Length" unit="mm" hint={onNodes ? "Between its nodes: move a node to change it" : "Moves the end along the member"}>
        {onNodes ? (
          <span className="readout" data-testid="prop-length">
            {r2(length)}
          </span>
        ) : (
          <NumberInput
            value={Math.round(length * 1e6) / 1e6}
            min={0}
            testId="prop-length"
            onCommit={(v) => {
              const l = Number(v);
              if (!(l > 0) || !(length > 0) || !from || !d) return;
              update({ to: from.map((c, i) => Math.round((c + (d[i] * l) / length) * 1e6) / 1e6 + 0) });
            }}
          />
        )}
      </Field>
      <EndCutField end="cutStart" label={`From end cut${endWhere(from, to, f.from)}`} cut={f.cutStart as Raw | undefined} planes={planeChoices(view)} update={cutUpdate} />
      <EndCutField end="cutEnd" label={`To end cut${endWhere(to, from, f.to)}`} cut={f.cutEnd as Raw | undefined} planes={planeChoices(view)} update={cutUpdate} />
      <Field label="Rotation" unit="°" hint="About the member's line">
        <NumberInput value={(f.rotation as NumberValue) ?? 0} onCommit={(v) => update({ rotation: v === 0 ? null : v })} testId="prop-rotation" />
      </Field>
      <Field label="On the line" hint="Seen from the To end: which point of the section the line runs through">
        <AlignGrid value={f.align as [number, number] | undefined} anchor={profile?.anchor ?? "centroid"} onChange={(a) => update({ align: a ?? null })} />
      </Field>
      <Field label="Offset" unit="mm" hint="Moves the section off the line, across it and up it as seen from the To end (=expressions too): a purlin sat on a rafter's top">
        <span className="offset-pair">
          {[0, 1].map((k) => (
            <NumberInput
              key={k}
              value={((f.offset as NumberValue[] | undefined)?.[k] as NumberValue) ?? 0}
              onCommit={(v) => {
                const next = [...((f.offset as NumberValue[] | undefined) ?? [0, 0])];
                next[k] = v;
                update({ offset: next.every((x) => x === 0) ? null : next });
              }}
              testId={`prop-offset-${"xy"[k]}`}
            />
          ))}
        </span>
      </Field>
      <Field label="Body">
        <TextInput value={body} onCommit={(name) => name !== body && rename(body, name)} testId="prop-body-name" />
      </Field>
      {(() => {
        const s = sectionLie(profile, String(f.size), from, to, Number(resolved.rotation ?? 0), f.along as { sketch?: string } | undefined, view);
        return s ? (
          <Field label="Section" hint="Which way the section's depth and width run in the model">
            <span className={`readout${s.flat ? " error-text" : ""}`} data-testid="prop-member-section">
              {s.text}
            </span>
          </Field>
        ) : null;
      })()}
      {measured && (
        <Field label="Measured">
          <span className="readout" data-testid="prop-member-measured">
            {measured.designation} · {r2(measured.length)} mm · {anglesText([r1(measured.angles[0]), r1(measured.angles[1])])} · {r2(measured.massKg)} kg
          </span>
        </Field>
      )}
      {actions && (
        <div className="row-buttons">
          {(["start", "end"] as const).map((end) => (
            <button
              key={end}
              data-testid={`prop-cap-${end}`}
              title={`A plate of the section's outline on the member's ${end === "start" ? "From" : "To"} end`}
              onClick={() => actions.onCreate({ id: nextId(doc, "cap"), op: "endCap", member: String(f.id), end, thickness: 3 })}
            >
              Cap the {end === "start" ? "From" : "To"} end
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * Where an end is, for its cut's label: " (top, node C)" — a member drawn down from the eave has its From end at the
 * top, and a cut meant for its foot would otherwise go on its head.
 */
function endWhere(p: Vec3 | null, q: Vec3 | null, value: unknown): string {
  const node = typeof value === "string" ? `node ${value}` : "";
  let pos = "";
  if (p && q) {
    const dz = p[2] - q[2];
    if (Math.abs(dz) > 0.2 * Math.hypot(p[0] - q[0], p[1] - q[1]) && Math.abs(dz) > 1e-6) pos = dz > 0 ? "top" : "bottom";
  }
  const words = [pos, node].filter(Boolean).join(", ");
  return words ? ` (${words})` : "";
}

/** A direction in words: the world axis it runs along ("+X"), or its two biggest parts ("X and Z") when it's tilted. */
function axisWords(v: Vec3): string {
  const k = [0, 1, 2].sort((a, b) => Math.abs(v[b]) - Math.abs(v[a]));
  if (Math.abs(v[k[0]]) > 0.97) return `${v[k[0]] > 0 ? "+" : "−"}${"XYZ"[k[0]]}`;
  return `${"XYZ"[k[0]]} and ${"XYZ"[k[1]]}`;
}

/**
 * Which way a member's section lies: its depth and width as world directions; and, for a member on a sketch's line,
 * whether its depth stands square to that sketch's plane (a portal's column or rafter turned flat, the weak way in
 * its frame: Rotation 90 turns it), which is almost always a mistake.
 */
function sectionLie(profile: ProfileDef | undefined, size: string, from: Vec3 | null, to: Vec3 | null, rotation: number, along: { sketch?: string } | undefined, view: RebuildView | null): { text: string; flat: boolean } | null {
  if (!profile || !from || !to || !Number.isFinite(rotation)) return null;
  const r = sectionAt(profile, size);
  if (!r.ok) return null;
  const fr = memberFrame(from, to, rotation);
  const [w, d] = r.props.envelope;
  const overlay = along?.sketch ? view?.sketches?.find((k) => k.id === along.sketch) : undefined;
  // A 2D sketch's plane (a 3D sketch has none to lie in).
  const plane = overlay && !overlay.lines3d ? overlay.frame : undefined;
  const flat = !!plane && Math.abs(fr.y[0] * plane.z[0] + fr.y[1] * plane.z[1] + fr.y[2] * plane.z[2]) > 0.97 && d > w * 1.2;
  const text = `${r2(d)} deep along ${axisWords(fr.y)} · ${r2(w)} wide along ${axisWords(fr.x)}${flat ? " — its depth is square to its sketch's plane (turned flat in its frame): Rotation 90 stands it up" : ""}`;
  return { text, flat };
}

/** The planes an end can be cut on: the default planes, then the part's plane features. */
function planeChoices(view: RebuildView | null): [string, string][] {
  const own = Object.entries(view?.datums ?? {}).filter(([, d]) => d.kind === "plane").map(([id]): [string, string] => [id, id]);
  return [["Top", "Top plane"], ["Front", "Front plane"], ["Right", "Right plane"], ...own];
}

/**
 * A member end cut on a plane (a stringer's foot level on the floor, its head plumb against a trimmer): square as the
 * joint leaves it, or on a plane, with a gap. A face of another body is set as { "face": <selector> } in the file.
 */
function EndCutField({ end, label, cut, planes, update }: { end: "cutStart" | "cutEnd"; label: string; cut: Raw | undefined; planes: [string, string][]; update(p: Raw): unknown }) {
  const to = cut?.to as Raw | undefined;
  const datum = typeof to?.datum === "string" ? to.datum : null;
  const face = !!to && "face" in to;
  return (
    <Field label={label} hint="Cut on a plane: built on until its whole section reaches it (a stringer's foot level on the floor)">
      <span className="end-field">
        <select
          value={face ? "@face" : (datum ?? "")}
          data-testid={`prop-${end}`}
          onChange={(e) => update({ [end]: e.target.value ? { ...(cut ?? {}), to: { datum: e.target.value } } : null })}
        >
          <option value="">Square (its joint)</option>
          {planes.map(([v, l]) => (
            <option key={v} value={v}>
              On {l}
            </option>
          ))}
          {face && <option value="@face">On a face</option>}
        </select>
        {cut && (
          <NumberInput value={(cut.offset as NumberValue) ?? 0} onCommit={(v) => update({ [end]: { ...cut, offset: v === 0 ? undefined : v } })} testId={`prop-${end}-offset`} ariaLabel={`${label} gap, mm`} />
        )}
      </span>
    </Field>
  );
}

/** A member's end: a node, or a point. */
function EndField({
  label,
  value,
  at,
  nodes,
  onChange,
  testId,
}: {
  label: string;
  value: unknown;
  at: Vec3 | null;
  nodes: Record<string, Vec3>;
  onChange(v: string | NumberValue[]): void;
  testId: string;
}) {
  const names = Object.keys(nodes);
  const node = typeof value === "string" ? value : null;
  return (
    <Field label={label}>
      <span className="end-field">
        {names.length > 0 && (
          <select
            value={node ?? ""}
            data-testid={`${testId}-node`}
            onChange={(e) => onChange(e.target.value ? e.target.value : ((at ?? [0, 0, 0]) as NumberValue[]))}
          >
            <option value="">A point</option>
            {names.map((n) => (
              <option key={n} value={n}>
                Node {n}
              </option>
            ))}
          </select>
        )}
        {node ? (
          <span className="readout">[{(at ?? []).map((c) => r2(c)).join(", ")}]</span>
        ) : (
          <Vec3Input value={value as NumberValue[]} onCommit={onChange} testId={testId} />
        )}
      </span>
    </Field>
  );
}

const ALIGN_ROWS = [1, 0, -1];
const ALIGN_COLS = [-1, 0, 1];

/** Nine points of the section's envelope, as seen from the member's To end, or the profile's anchor. */
export function AlignGrid({ value, anchor, onChange, testId = "prop-align" }: { value: [number, number] | undefined; anchor: string; onChange(a: [number, number] | undefined): void; testId?: string }) {
  return (
    <span className="align-grid" data-testid={testId}>
      <span className="align-cells">
        {ALIGN_ROWS.flatMap((ay) =>
          ALIGN_COLS.map((ax) => {
            const on = value?.[0] === ax && value?.[1] === ay;
            return (
              <button
                key={`${ax},${ay}`}
                className={on ? "on" : undefined}
                aria-pressed={on}
                aria-label={`Line through ${ay === 1 ? "top" : ay === -1 ? "bottom" : "middle"} ${ax === -1 ? "left" : ax === 1 ? "right" : "centre"}`}
                onClick={() => onChange([ax, ay])}
                data-testid={`${testId}-${ax}_${ay}`}
              />
            );
          }),
        )}
      </span>
      <button className={`align-anchor${value ? "" : " on"}`} aria-pressed={!value} onClick={() => onChange(undefined)} data-testid={`${testId}-anchor`}>
        the {anchor === "centroid" ? "centroid" : "sketch origin"}
      </button>
    </span>
  );
}

// ------------------------------------------------------------------- joint

export function JointProps({ f, doc, view, update: _update, actions }: { f: Raw; doc: RawDocument; view: RebuildView | null; update(p: Raw): unknown; actions?: FrameActions }) {
  const node = String(f.node);
  const corner = framesCorners(doc, view).find((c) => c.node === node);
  const { ending, passing } = membersAt(doc, node, view);
  const ids = ending.map((m) => m.id);
  const own = f.type === "mitre" ? ((f.members as string[] | undefined) ?? ids.slice(0, 2)) : [String(f.through)];
  const butting = ending.filter((m) => !own.includes(m.id));
  const measured = view?.measurements?.members ?? [];
  /** The length round a member's end at this node, as measured. */
  const perimeterAt = (m: MemberFeature) => {
    const x = measured.find((y) => y.id === m.id);
    return x ? x.perimeters[m.fromNode === node ? 0 : 1] : 0;
  };
  const weldLength = () => {
    const mitred = f.type === "mitre" ? ending.filter((m) => own.includes(m.id)).slice(0, 1) : [];
    return r1([...mitred, ...butting].reduce((t, m) => t + perimeterAt(m), 0));
  };
  const extras = actions && (
    <div className="row-buttons">
      <button
        data-testid="prop-joint-gusset"
        title="A triangular plate in the inside corner"
        onClick={() => {
          const pair = butting.length ? [butting[0].id, own[0]] : own.slice(0, 2);
          actions.onCreate({ id: nextId(doc, "gusset"), op: "gusset", node, members: pair, size: 100, thickness: 6, chamfer: 10 });
        }}
      >
        Add a gusset
      </button>
      {f.type === "mitre" && (
        <button
          data-testid="prop-joint-endplate"
          title="A bolted plate in the mitre (a knee or an apex): the joint opens up by the plate's thickness"
          onClick={() => {
            const gap = typeof f.gap === "number" && f.gap > 0 ? f.gap : 20;
            const plate = { id: nextId(doc, "endPlate"), op: "endPlate", joint: String(f.id), margin: 30 };
            actions.onBatch([...(f.gap === gap ? [] : [{ type: "updateFeature" as const, id: String(f.id), patch: { gap } }]), { type: "addFeature" as const, feature: plate }]);
          }}
        >
          Add an end plate
        </button>
      )}
      <button
        data-testid="prop-joint-weld"
        title="A fillet weld all round the joint, in the weld table"
        onClick={() => {
          const id = nextWeldId(doc);
          const between = [...new Set([...ending, ...passing].filter((m) => own.includes(m.id) || butting.includes(m)).map(bodyOf))];
          const length = weldLength();
          actions.onBatch([{ type: "setWeld", id, weld: { id, between, type: "fillet", size: 3, length: length > 0 ? length : 1, allRound: true, note: `joint ${String(f.id)} at ${node}` } }]);
        }}
      >
        Add a weld
      </button>
    </div>
  );
  if (!corner || !actions) return <span className="muted small">{node}: no members meet here.</span>;
  return <CornerPanel doc={doc} corner={corner} onBatch={actions.onBatch} onError={(t) => actions.onError?.(t)} onHoverMember={actions.onHoverMember} extras={extras} />;
}

// ----------------------------------------------------------------- end cap

export function EndCapProps({ f, doc, update }: { f: Raw; doc: RawDocument; update(p: Raw): unknown }) {
  const members = doc.features.filter((g) => g.op === "member").map((g): [string, string] => [String(g.id), String(g.id)]);
  return (
    <>
      <Field label="Member">
        <Select value={String(f.member)} options={members} testId="prop-cap-member" onChange={(v) => update({ member: v })} />
      </Field>
      <Field label="End">
        <Select
          value={f.end as "start" | "end"}
          testId="prop-cap-end"
          options={[
            ["start", "From end"],
            ["end", "To end"],
          ]}
          onChange={(v) => update({ end: v })}
        />
      </Field>
      <Field label="Thickness" unit="mm">
        <NumberInput value={f.thickness as NumberValue} min={0} onCommit={(v) => update({ thickness: v })} testId="prop-cap-thickness" />
      </Field>
    </>
  );
}

// ---------------------------------------------------------------- end plate

/** A bolted end plate in a mitre: its joint (whose gap is its thickness), how far past the sections, its bolt holes. */
export function EndPlateProps({ f, doc, update }: { f: Raw; doc: RawDocument; update(p: Raw): unknown }) {
  const joints = doc.features.filter((g) => g.op === "joint" && g.type === "mitre").map((g): [string, string] => [String(g.id), `${String(g.id)} (at ${String(g.node)})`]);
  const joint = doc.features.find((g) => g.id === f.joint);
  const holes = f.holes as { diameter: number; gauge: number; rows: number[] } | undefined;
  const setHoles = (patch: Partial<{ diameter: number; gauge: number; rows: number[] }>) => update({ holes: { ...(holes ?? { diameter: 22, gauge: 100, rows: [40] }), ...patch } });
  return (
    <>
      <Field label="Joint">
        <Select value={String(f.joint)} options={joints} testId="prop-plate-joint" onChange={(v) => update({ joint: v })} />
      </Field>
      <Field label="Thickness" unit="mm" hint="The joint's gap: the members stop either side of the plate">
        <span className="readout" data-testid="prop-plate-thickness">{typeof joint?.gap === "number" ? r2(joint.gap) : "no gap: set the joint's gap"}</span>
      </Field>
      <Field label="Margin" unit="mm" hint="How far the plate reaches past the sections, all round">
        <NumberInput value={f.margin as NumberValue} min={0} onCommit={(v) => update({ margin: v })} testId="prop-plate-margin" />
      </Field>
      <Field label="Top margin" unit="mm" hint="At the top edge (0: flush with the rafter's top, clear of a purlin sitting on it)">
        <NumberInput value={(f.marginTop ?? f.margin) as NumberValue} min={0} onCommit={(v) => update({ marginTop: v === f.margin ? null : v })} testId="prop-plate-margin-top" />
      </Field>
      <label className="check" title="Two plates, half the gap each: one welded to each member, bolted face to face">
        <input type="checkbox" checked={!!f.pair} onChange={(e) => update({ pair: e.target.checked ? true : null })} data-testid="prop-plate-pair" />
        A pair (one on each member)
      </label>
      <label className="check">
        <input type="checkbox" checked={!!holes} onChange={(e) => update({ holes: e.target.checked ? { diameter: 22, gauge: 100, rows: [40] } : null })} data-testid="prop-plate-holes" />
        Bolt holes
      </label>
      {holes && (
        <>
          <Field label="Hole Ø" unit="mm">
            <NumberInput value={holes.diameter} min={0} onCommit={(v) => setHoles({ diameter: Number(v) })} testId="prop-plate-hole-diameter" />
          </Field>
          <Field label="Gauge" unit="mm" hint="Between the two columns of holes, across the plate">
            <NumberInput value={holes.gauge} min={0} onCommit={(v) => setHoles({ gauge: Number(v) })} testId="prop-plate-gauge" />
          </Field>
          <Field label="Rows" unit="mm" hint="Each row's distance from the plate's top edge, comma separated">
            <TextInput
              value={holes.rows.join(", ")}
              onCommit={(t) => {
                const rows = t.split(/[\s,]+/).filter(Boolean).map(Number);
                if (rows.length && rows.every((x) => Number.isFinite(x) && x > 0)) setHoles({ rows });
              }}
              testId="prop-plate-rows"
            />
          </Field>
        </>
      )}
    </>
  );
}

// ------------------------------------------------------------------ gusset

export function GussetProps({ f, doc, update }: { f: Raw; doc: RawDocument; update(p: Raw): unknown }) {
  const node = String(f.node);
  const { ending, passing } = membersAt(doc, node);
  const pair = (f.members as string[]) ?? [];
  const options = [...ending, ...passing].map((m): [string, string] => [m.id, m.id]);
  return (
    <>
      <Field label="Node">
        <span className="readout">{node}</span>
      </Field>
      {[0, 1].map((i) => (
        <Field key={i} label={i === 0 ? "Between" : "and"}>
          <Select
            value={pair[i] ?? ""}
            options={options}
            testId={`prop-gusset-member-${i}`}
            onChange={(v) => {
              const next = [...pair];
              next[i] = v;
              if (next[0] !== next[1]) update({ members: next });
            }}
          />
        </Field>
      ))}
      <Field label="Size" unit="mm" hint="Along each member from the inside corner">
        <NumberInput value={f.size as NumberValue} min={0} onCommit={(v) => update({ size: v })} testId="prop-gusset-size" />
      </Field>
      <Field label="Thickness" unit="mm">
        <NumberInput value={f.thickness as NumberValue} min={0} onCommit={(v) => update({ thickness: v })} testId="prop-gusset-thickness" />
      </Field>
      <Field label="Chamfer" unit="mm" hint="Clips the corner for the weld">
        <NumberInput value={(f.chamfer as NumberValue) ?? 0} min={0} onCommit={(v) => update({ chamfer: v === 0 ? null : v })} testId="prop-gusset-chamfer" />
      </Field>
      <Field label="Sits" hint="Across the members' depth: a board resting on a gusset flush with their undersides sits inside the frame">
        <Select
          value={typeof f.align === "string" ? f.align : "centre"}
          options={[
            ["centre", "centred on the members"],
            ["bottom", "flush with their undersides"],
            ["top", "flush with their tops"],
          ]}
          onChange={(v) => update({ align: v === "centre" ? null : v })}
          testId="prop-gusset-align"
        />
      </Field>
      <Field label="Offset" unit="mm" hint="Further up (negative: down)">
        <NumberInput value={(f.offset as NumberValue) ?? 0} onCommit={(v) => update({ offset: v === 0 ? null : v })} testId="prop-gusset-offset" />
      </Field>
    </>
  );
}
