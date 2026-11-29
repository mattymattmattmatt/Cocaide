// The multibody tools' properties (Phase M): mirror, split, move/copy and
// delete/keep. Each field is one updateFeature; naming a new body is a
// renameBody, so whatever names it follows.

import { PATTERNABLE } from "./model/tools/pattern";
import { DERIVED_SUFFIX, type Vec3 } from "../doc/types";
import { DirectionInput, Field, NumberInput, Select, TextInput, Vec3Input } from "./fields";
import { FeatureForm } from "./props/FeatureForm";
import { seedsField } from "../features/linearPattern/fields";
import { seedsOf } from "../features/linearPattern/instances";
import type { FieldProps } from "./props/spec";

type Raw = Record<string, unknown>;

interface ToolProps {
  f: Raw;
  /** The bodies there are before this feature. */
  bodies: string[];
  update(p: Raw): unknown;
  rename(from: string, to: string): unknown;
}

/**
 * A mirror's or split's plane: a default plane, a plane feature or a flat
 * face picked (by reference, so it follows the model), or written out
 * through a point with a normal.
 */
function PlaneFields({ form, testId }: { form: FieldProps; testId: string }) {
  return <FeatureForm fields={[{ kind: "plane", key: "plane", label: "Plane", refs: true, testId }]} {...form} />;
}

/**
 * A list of bodies as a live pick field: in a session, a click on a body in
 * the view puts it in (or takes it out), the view picking whole bodies while
 * the field is active; the ticks in the panel do the same.
 */
export function BodiesPick({ form, field = "bodies", label = "Bodies", bodies, testId, allowEmpty, emptyHint, patch = (p) => p }: { form: FieldProps; field?: string; label?: string; bodies?: string[]; testId: string; allowEmpty?: boolean; emptyHint?: string; patch?(p: Raw): Raw }) {
  return (
    <FeatureForm
      fields={[{ kind: "bodies", key: field, label, testId, ...(allowEmpty ? { allowEmpty: true } : {}), ...(emptyHint ? { emptyHint } : {}) }]}
      {...form}
      bodies={bodies ?? form.bodies}
      update={(p) => form.update(patch(p))}
    />
  );
}

/** The name of the one new body a tool makes: shown, and renamed through renameBody. */
function NewBodyName({ name, rename, testId }: { name: string; rename(from: string, to: string): unknown; testId: string }) {
  return (
    <Field label="New body">
      <TextInput value={name} onCommit={(to) => to !== name && rename(name, to)} testId={testId} />
    </Field>
  );
}

export function MirrorProps({ f, bodies, update, rename, seeds, form }: ToolProps & { seeds: { id: string; body?: string }[]; form: FieldProps }) {
  const byBodies = Array.isArray(f.bodies);
  const listed = byBodies ? (f.bodies as string[]) : [];
  // The seeds that start bodies of their own: each makes <body>_mirror; with just one, newBody names it.
  const starting = seedsOf(f).flatMap((id) => seeds.find((s) => s.id === id)?.body ?? []);
  const made = typeof f.newBody === "string" ? f.newBody : byBodies ? (listed.length === 1 && !f.merge ? `${listed[0]}${DERIVED_SUFFIX.mirror}` : null) : starting.length === 1 ? `${starting[0]}${DERIVED_SUFFIX.mirror}` : null;
  return (
    <>
      <Field label="Mirror">
        <Select
          value={byBodies ? "bodies" : "feature"}
          options={[
            ["feature", "a feature"],
            ["bodies", "bodies"],
          ]}
          onChange={(v) => update(v === "bodies" ? { feature: null, features: null, newBody: null, bodies: bodies.slice(-1) } : { bodies: null, merge: null, newBody: null, feature: seeds.at(-1)?.id ?? null })}
          testId="prop-mirror-what"
        />
      </Field>
      {byBodies ? (
        <>
          <BodiesPick form={form} testId="prop-mirror-bodies" patch={(p) => ({ ...p, ...(Array.isArray(p.bodies) && p.bodies.length > 1 ? { newBody: null } : {}) })} />
          <label className="check">
            <input type="checkbox" checked={f.merge === true} onChange={(e) => update({ merge: e.target.checked || null, ...(e.target.checked ? { newBody: null } : {}) })} data-testid="prop-mirror-merge" />
            Merge each into itself
          </label>
        </>
      ) : (
        <FeatureForm fields={[seedsField("prop-mirror-features", "Features", [...PATTERNABLE, "linearPattern", "circularPattern"])]} {...form} update={(patch) => form.update({ ...patch, newBody: null })} />
      )}
      <PlaneFields form={form} testId="prop-mirror-plane" />
      {made && <NewBodyName name={made} rename={rename} testId="prop-mirror-name" />}
      {byBodies && listed.length > 1 && !f.merge && <p className="muted small">Each makes a new body: {listed.map((b) => `${b}${DERIVED_SUFFIX.mirror}`).join(", ")}.</p>}
      {!byBodies && starting.length > 1 && <p className="muted small">Each makes a new body: {starting.map((b) => `${b}${DERIVED_SUFFIX.mirror}`).join(", ")}.</p>}
    </>
  );
}

/** A row of buttons, one on: a choice of a few (Add / Subtract / Common). */
export function Choice<T extends string>({ value, options, onChange, testId }: { value: T; options: [T, string][]; onChange(v: T): void; testId: string }) {
  return (
    <span className="segmented wrap" data-testid={testId}>
      {options.map(([v, label]) => (
        <button key={v} type="button" className={v === value ? "on" : ""} aria-pressed={v === value} onClick={() => v !== value && onChange(v)} data-testid={`${testId}-${v}`}>
          {label}
        </button>
      ))}
    </span>
  );
}

/** One body as a live pick: a click on another body in the view takes its place (the panel's ticks too). */
export function OneBodyPick({ form, field, label, testId, bodies, also }: { form: FieldProps; field: string; label: string; testId: string; bodies?: string[]; also?(body: string, f: Raw): Raw }) {
  return (
    <FeatureForm
      fields={[
        {
          kind: "bodies",
          key: field,
          label,
          testId,
          prompt: `Click the ${label.toLowerCase()} in the view`,
          get: (f) => (typeof f[field] === "string" ? [f[field]] : []),
          set: (v, f) => {
            const list = Array.isArray(v) ? (v as string[]) : [];
            const now = f[field];
            const body = list.find((b) => b !== now) ?? list[0] ?? now;
            return { [field]: body, ...(also && typeof body === "string" ? also(body, f) : {}) };
          },
        },
      ]}
      {...form}
      bodies={bodies ?? form.bodies}
    />
  );
}

/**
 * Split, as other CAD does it: the body, what cuts it (a plane or a face, or
 * a sketch's closed profile run through it), which pieces to keep, which side
 * is the new one, and its name.
 */
export function SplitProps({ f, bodies, update, rename, form }: ToolProps & { form: FieldProps }) {
  const body = String(f.body);
  const bySketch = typeof f.sketch === "string";
  const keep = (typeof f.keep === "string" ? f.keep : "both") as "both" | "piece" | "rest";
  const flip = f.flip === true;
  const piece = typeof f.newBody === "string" ? f.newBody : `${body}${DERIVED_SUFFIX.split}`;
  const sketches = form.before.filter((x) => x.op === "sketch").map((x) => String(x.id));
  const sides = bySketch ? (["inside the profile", "outside the profile"] as const) : (["in front of the plane (where its normal points)", "behind the plane"] as const);
  const [cutOff, rest] = flip ? [sides[1], sides[0]] : [sides[0], sides[1]];
  void bodies;
  return (
    <>
      <OneBodyPick form={form} field="body" label="Body to split" testId="prop-split-body" also={() => ({ newBody: null })} />
      <Field label="Cut with">
        <Choice
          value={bySketch ? "sketch" : "plane"}
          options={[
            ["plane", "Plane or face"],
            ["sketch", "Sketch"],
          ]}
          onChange={(v) => {
            if (v === "plane") return update({ sketch: null, plane: { type: "ref", ref: { datum: "Right" } } });
            if (!sketches.length) return form.setError("Split with a sketch needs a sketch before it: draw one with a closed profile where the body should be cut, then choose it here.");
            update({ plane: null, sketch: sketches[sketches.length - 1] });
          }}
          testId="prop-split-with"
        />
      </Field>
      {bySketch ? (
        <FeatureForm fields={[{ kind: "sketch", key: "sketch", label: "Sketch", testId: "prop-split-sketch", hint: "Its closed profile is run through the body both ways: what is inside is cut off" }]} {...form} />
      ) : (
        <PlaneFields form={form} testId="prop-split-plane" />
      )}
      <Field label="Keep">
        <Choice
          value={keep}
          options={[
            ["both", "Both pieces"],
            ["piece", "Cut-off piece"],
            ["rest", "The rest"],
          ]}
          onChange={(v) => update({ keep: v === "both" ? null : v, ...(v === "both" ? {} : { newBody: null }) })}
          testId="prop-split-keep"
        />
      </Field>
      <label className="check">
        <input type="checkbox" checked={flip} onChange={(e) => update({ flip: e.target.checked || null })} data-testid="prop-split-flip" />
        Swap sides
      </label>
      {keep === "both" && <NewBodyName name={piece} rename={rename} testId="prop-split-name" />}
      <p className="muted small" data-testid="prop-split-summary">
        {keep === "both"
          ? `The piece ${cutOff} becomes ${piece}; the piece ${rest} stays ${body}.`
          : keep === "piece"
            ? `Only the piece ${cutOff} is kept, as ${body}; the rest is thrown away.`
            : `Only the piece ${rest} is kept, as ${body}; the piece ${cutOff} is thrown away.`}
      </p>
    </>
  );
}

export function MoveProps({ f, update, rename, form }: ToolProps & { form: FieldProps }) {
  const listed = Array.isArray(f.bodies) ? (f.bodies as string[]) : [];
  const rotate = f.rotate as { axis: { origin: Vec3; direction: Vec3 }; angle: number } | undefined;
  const copy = f.copy === true;
  const made = copy && listed.length === 1 ? (typeof f.newBody === "string" ? f.newBody : `${listed[0]}${DERIVED_SUFFIX.move}`) : null;
  return (
    <>
      <BodiesPick form={form} testId="prop-move-bodies" patch={(p) => ({ ...p, ...(Array.isArray(p.bodies) && p.bodies.length > 1 ? { newBody: null } : {}) })} />
      <label className="check">
        <input type="checkbox" checked={copy} onChange={(e) => update({ copy: e.target.checked || null, ...(e.target.checked ? {} : { newBody: null }) })} data-testid="prop-move-copy" />
        Copy (keep the originals)
      </label>
      <Field label="Move by" unit="mm">
        <Vec3Input value={(f.translate as Vec3) ?? [0, 0, 0]} onCommit={(v) => update({ translate: v.every((x) => x === 0) && rotate ? null : v })} testId="prop-move-translate" />
      </Field>
      <label className="check">
        <input
          type="checkbox"
          checked={!!rotate}
          onChange={(e) => update({ rotate: e.target.checked ? { axis: { origin: [0, 0, 0], direction: [0, 0, 1] }, angle: 90 } : null, ...(!e.target.checked && !f.translate ? { translate: [0, 0, 0] } : {}) })}
          data-testid="prop-move-turn"
        />
        Turn first
      </label>
      {rotate && (
        <>
          <Field label="About axis through" unit="mm">
            <Vec3Input value={rotate.axis.origin} onCommit={(origin) => update({ rotate: { ...rotate, axis: { ...rotate.axis, origin } } })} testId="prop-move-axis-origin" />
          </Field>
          <Field label="Axis direction">
            <DirectionInput value={rotate.axis.direction} onCommit={(direction) => update({ rotate: { ...rotate, axis: { ...rotate.axis, direction } } })} testId="prop-move-axis" />
          </Field>
          <Field label="Angle" unit="°">
            <NumberInput value={rotate.angle} onCommit={(angle) => update({ rotate: { ...rotate, angle } })} testId="prop-move-angle" />
          </Field>
        </>
      )}
      {made && <NewBodyName name={made} rename={rename} testId="prop-move-name" />}
    </>
  );
}

export function DeleteBodyProps({ f, update, form }: ToolProps & { form: FieldProps }) {
  const keep = Array.isArray(f.keep);
  const listed = ((keep ? f.keep : f.bodies) as string[]) ?? [];
  return (
    <>
      <Field label="Bodies">
        <Select
          value={keep ? "keep" : "delete"}
          options={[
            ["delete", "Delete these"],
            ["keep", "Keep only these"],
          ]}
          onChange={(v) => update(v === "keep" ? { bodies: null, keep: listed } : { keep: null, bodies: listed })}
          testId="prop-delete-mode"
        />
      </Field>
      <BodiesPick form={form} field={keep ? "keep" : "bodies"} label={keep ? "Keep" : "Delete"} testId="prop-delete-bodies" />
    </>
  );
}
