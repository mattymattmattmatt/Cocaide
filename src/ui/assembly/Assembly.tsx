// The Assembly tab: its command bar, the tree of components and mates, the
// assembly in the 3D view, and the properties of what is selected (a
// component's place, a mate's type and value, the mates the selection can
// make, interference, the parts list).

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ContextMenu, type ContextMenuState } from "../ContextMenu";
import type { Mate, MateRef } from "../../doc/types";
import { SELF } from "../../doc/assembly";
import { MATE_TYPES } from "../../doc/types";
import type { MateType, Vec3 } from "../../doc/types";
import { Field, NumberInput, Vec3Input } from "../fields";
import { Icon, type IconName } from "../icons";
import { SidePanel } from "../SidePanel";
import { MenuItem, ToolButton, ToolMenu } from "../tools";
import { Viewport } from "../Viewport";
import type { PickTarget } from "../model/selection";
import type { AssemblyWorkspace } from "./useAssembly";
import type { SectionControl } from "../evaluate/useSection";
import { MeasurePanel, SectionPanel } from "../evaluate/EvaluatePanels";
import { itemName, measure, measureItems, type MeasureItem } from "../evaluate/measure";
import { meshClosest } from "../evaluate/meshDistance";
import type { EvalOverlay } from "../viewport/evalLayer";
import type { VrViewProps } from "../vr/types";
import { EMPTY_SELECTION } from "../model/selection";
import { addPlane, sectionChoices } from "../evaluate/section";
import type { RebuildView } from "../../worker/protocol";
import { AppearanceChip, AppearancePicker, describeAppearance, sourceWords } from "../appearance/AppearancePicker";

const MATE_WORDS: Record<MateType, { label: string; icon: IconName; hint: string }> = {
  coincident: { label: "Coincident", icon: "coincident", hint: "Two faces flat against each other (or an edge on a face, two axes in line)" },
  concentric: { label: "Concentric", icon: "concentric", hint: "Two round faces or edges on one axis: a pin in a hole" },
  distance: { label: "Distance", icon: "dimension", hint: "Two faces held apart by a distance" },
  parallel: { label: "Parallel", icon: "parallel", hint: "Two faces or edges kept parallel" },
  perpendicular: { label: "Perpendicular", icon: "perpendicular", hint: "Two faces or edges kept square" },
  angle: { label: "Angle", icon: "angle", hint: "Two faces or edges at an angle" },
  tangent: { label: "Tangent", icon: "tangent", hint: "A round face touching a flat one, or two round faces touching (side by side, or flipped: one inside the other)" },
  lock: { label: "Lock", icon: "lock", hint: "Hold two parts together as they are now: pick anything on each; they move as one" },
};

const num = (v: number) => (Math.round(v * 100) / 100).toLocaleString("en-AU");
/** What a mate holds of a component, in words: "flat face", "round face Ø6", "edge", "Top plane". */
function refWords(r: MateRef): string {
  if (r.node) return `node ${r.node}`;
  if (r.datum) return r.datum === "Origin" ? "origin" : ["X", "Y", "Z"].includes(r.datum) ? `${r.datum} axis` : ["Top", "Front", "Right"].includes(r.datum) ? `${r.datum} plane` : r.datum;
  if (r.face) return r.face.type === "cylindrical" ? `round face${r.face.radius ? ` Ø${num(r.face.radius * 2)}` : ""}` : "flat face";
  if (r.edge) return r.edge.kind === "circle" ? `round edge${r.edge.radius ? ` Ø${num(r.edge.radius * 2)}` : ""}` : "edge";
  return "part";
}
/** A mate's name in the tree: its kind, with its value or limits ("Distance 20 mm", "Angle 0–110°", "Concentric, rotation locked"). */
export function mateTitle(m: Mate): string {
  const words = MATE_WORDS[m.type].label;
  const limited = m.min !== undefined && m.max !== undefined;
  if (m.type === "distance") return limited ? `${words} ${num(m.min!)}–${num(m.max!)} mm` : `${words} ${num(m.value ?? 0)} mm`;
  if (m.type === "angle") return limited ? `${words} ${num(m.min!)}–${num(m.max!)}°` : `${words} ${num(m.value ?? 0)}°`;
  if (m.type === "concentric" && m.lockRotation) return `${words}, rotation locked`;
  return words;
}
/** What it joins: "pin-1 round face Ø6 ↔ plate-1 flat face"; a lock: the two parts. */
export function mateJoins(m: Mate): string {
  return m.type === "lock" ? `${m.a.component} ↔ ${m.b.component}` : `${m.a.component} ${refWords(m.a)} ↔ ${m.b.component} ${refWords(m.b)}`;
}

export function AssemblyBar({ a, undo, redo, canUndo, canRedo, onDrawing, section }: { a: AssemblyWorkspace; undo(): void; redo(): void; canUndo: boolean; canRedo: boolean; onDrawing?: () => void; section?: SectionControl }) {
  const has = !!a.asm?.components.length;
  const sel = a.item?.kind === "component" ? a.asm?.components.find((k) => k.id === a.item!.id) : undefined;
  const ready = a.mateChoices.some((c) => c.ok);
  return (
    <div className="toolbar command-manager assembly-bar" role="toolbar" aria-label="Assembly">
      <div className="cm-pinned">
        <ToolButton icon="undo" label="Undo" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" testId="undo" />
        <ToolButton icon="redo" label="Redo" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Y)" testId="redo" />
      </div>
      <span className="sep cm-sep" />
      <div className="cm-body">
        <div className="cm-tools">
          <span className="cm-group">
            <ToolMenu icon="import" label="Insert" title="Put a part in the assembly" testId="asm-insert">
              {(close) => (
                <>
                  <MenuItem icon="model" label="This part" hint="The part of this document (its Model tab)" onClick={() => (close(), a.insertSelf())} testId="asm-insert-self" />
                  <MenuItem icon="open" label="From a file…" hint="A .cocaide.json part, a STEP file (.step, .stp), or a .glb model (furniture made elsewhere, drawn with its texture): it is carried in this file" onClick={() => (close(), void a.insertFile())} testId="asm-insert-file" />
                  {a.examples.map((name) => (
                    <MenuItem key={name} icon="examples" label={`Example: ${name}`} onClick={() => (close(), a.insertExample(name))} testId={`asm-insert-example-${name.replace(/\W+/g, "-")}`} />
                  ))}
                </>
              )}
            </ToolMenu>
            <ToolMenu icon="mate" label="Mate" title={ready ? "Mate the two things selected" : "Select a face or edge of one component, then Ctrl-click one of another"} testId="asm-mate" disabled={!has}>
              {(close) => (
                <>
                  {a.mateChoices.map((c) => (
                    <MenuItem key={c.type} icon={MATE_WORDS[c.type].icon} label={MATE_WORDS[c.type].label} hint={c.ok ? MATE_WORDS[c.type].hint : c.why} disabled={!c.ok} onClick={() => (close(), a.mate(c.type))} testId={`asm-mate-${c.type}`} />
                  ))}
                </>
              )}
            </ToolMenu>
          </span>
          <span className="cm-group">
            <span className="sep" />
            <ToolButton icon="fix" label={sel?.fixed ? "Float" : "Fix"} onClick={() => sel && a.editComponent(sel.id, { fixed: !sel.fixed }, `${sel.fixed ? "Float" : "Fix"} ${sel.id}`, false)} disabled={!sel} pressed={!!sel?.fixed} title={sel ? (sel.fixed ? "Let it move: mates move it" : "Hold it where it is: mates move the others to it") : "Select a component"} testId="asm-fix" />
            <ToolButton icon={sel?.hidden ? "eye" : "eyeOff"} label={sel?.hidden ? "Show" : "Hide"} onClick={() => sel && a.editComponent(sel.id, { hidden: !sel.hidden }, `${sel.hidden ? "Show" : "Hide"} ${sel.id}`, false)} disabled={!sel} title="Hide or show the selected component" testId="asm-hide" />
            <ToolButton
              icon="seeThrough"
              label="Transparent"
              onClick={() => sel && a.editComponent(sel.id, { transparent: !sel.transparent }, `${sel.transparent ? "Opaque" : "Transparent"} ${sel.id}`, false)}
              disabled={!sel}
              pressed={!!sel?.transparent}
              title={sel ? (sel.transparent ? "Make it solid again" : "See through it, and click through it to faces inside or behind it (to mate them)") : "Select a component"}
              testId="asm-transparent"
            />
            <ToolButton
              icon="measure"
              label="Measure"
              onClick={() => {
                a.setMeasuring(!a.measuring);
                if (!a.measuring) a.setSelection(EMPTY_SELECTION);
              }}
              disabled={!has}
              pressed={a.measuring}
              title="Measure what you click, across components: one face or edge for its size, two for the distance and angle between them (stays on while you pick)"
              testId="asm-measure"
            />
            {section && (
              <ToolButton
                icon="section"
                label="Section"
                onClick={section.toggleTool}
                disabled={!has}
                pressed={!!section.section?.on}
                title="Cut the assembly open: a plane (or up to three) through it, the cut faces hatched in each component's colour; drag its arrow to move it"
                testId="asm-section"
              />
            )}
            <ToolButton
              icon="isolate"
              label={a.isolated ? "Exit isolate" : "Isolate"}
              onClick={() => a.setIsolated(a.isolated ? null : sel ? [sel.id, ...(a.selection.faces.length || a.selection.edges.length ? a.selectedComponents().filter((id) => id !== sel.id) : [])] : null)}
              disabled={!a.isolated && !sel}
              pressed={!!a.isolated}
              title={a.isolated ? "Show every component again" : sel ? "Show only this component (and the one picked with it), the rest hidden for now" : "Select a component"}
              testId="asm-isolate"
            />
            <ToolButton icon="trash" label="Delete" onClick={() => a.item && a.remove(a.item)} disabled={!a.item} title="Delete the selected component (and its mates) or mate" testId="asm-delete" />
          </span>
          <span className="cm-group">
            <span className="sep" />
            <ToolButton icon="check" label="Solve" onClick={a.resolve} disabled={!a.solve || a.solve.solved} title={a.solve && !a.solve.solved ? "Move the components so the mates hold (after the parts changed)" : "Every mate holds"} testId="asm-solve" />
            <ToolButton icon="diagnose" label="Check" onClick={() => void a.check()} disabled={!a.asm?.components.length || !!a.busy || !a.partsReady} title={a.partsReady ? "Find what's wrong: mates that don't hold, parts held by nothing or free to slide, parts that overlap" : "Its parts are still building"} testId="asm-check" />
            <ToolButton
              icon="explode"
              label={a.exploded ? "Collapse view" : "Explode"}
              onClick={a.toggleExplode}
              disabled={!a.asm || a.asm.components.length < 2}
              pressed={a.exploded}
              title={a.exploded ? "Back to the assembled view (the explode steps are kept for drawings)" : "Move the parts apart along their mates (worked out the first time; kept in the file for exploded drawing views)"}
              testId="asm-explode"
            />
            <ToolButton icon="combine" label="Interference" onClick={() => void a.interference()} disabled={!a.asm || a.asm.components.length < 2 || !!a.busy || !a.partsReady} title={a.partsReady ? "Find components that overlap" : "Its parts are still building"} testId="asm-interference" />
            <ToolButton icon="drawing" label="Make drawing" onClick={() => onDrawing?.()} disabled={!has || !!a.busy} title="A drawing sheet of the assembly: front, top, an exploded iso, the BOM and balloons" testId="asm-make-drawing" />
            <ToolButton icon="export" label="Export STEP" onClick={() => void a.exportStep()} disabled={!has || !!a.busy || !a.partsReady} title={a.partsReady ? "The assembly as one STEP file: each component a named solid where it sits" : "Its parts are still building"} testId="asm-export-step" />
          </span>
        </div>
      </div>
    </div>
  );
}

export function AssemblyMain({
  a,
  display,
  onDisplay,
  section,
  sectionView,
  vr,
  onEditPart,
}: {
  a: AssemblyWorkspace;
  /** Edit a part carried in the file (by its key) on the Model tab; "self" goes to the Model tab. */
  onEditPart?: (key: string) => void;
  /** The VR walkthrough's start point and placing it. */
  vr?: VrViewProps;
  display?: Parameters<typeof Viewport>[0]["display"];
  onDisplay?: Parameters<typeof Viewport>[0]["onDisplay"];
  /** The assembly's section view and the view its box comes from. */
  section?: SectionControl;
  sectionView?: RebuildView;
}) {
  const comps = a.asm?.components ?? [];
  const status = new Map((a.solve?.mates ?? []).map((m) => [m.id, m]));
  // Measure: the picked faces and edges, the closest points between two from the placed parts' shapes.
  const measured = useMemo(() => {
    if (!a.measuring) return null;
    const v = a.scene.view;
    const items = measureItems(a.selection, v.faces, v.edges);
    const ref = (it: MeasureItem) => (it.kind === "face" ? { kind: "face" as const, index: it.index } : it.kind === "edge" ? { kind: "edge" as const, index: it.index } : null);
    const ra = items.length === 2 ? ref(items[0]) : null;
    const rb = items.length === 2 ? ref(items[1]) : null;
    const closest = ra && rb && v.mesh ? meshClosest(v.mesh, ra, rb) : null;
    const r = measure(items, closest);
    // Which component each one is on.
    const owner = (it: MeasureItem) => (it.kind === "face" ? a.scene.faceOwner[it.index]?.component : it.kind === "edge" ? a.scene.edgeOwner[it.index]?.component : undefined);
    const named = (it: MeasureItem) => `${itemName(it)}${owner(it) ? ` of ${owner(it)}` : ""}`;
    const title = items.length === 1 ? named(items[0]) : items.length === 2 ? `${named(items[0])} to ${named(items[1])}` : r.title;
    return { ...r, title: title.charAt(0).toUpperCase() + title.slice(1) };
  }, [a.measuring, a.selection, a.scene]);
  const measureOverlay = useMemo<EvalOverlay | null>(() => (measured && (measured.line || measured.points.length) ? { lines: measured.line ? [measured.line] : [], points: measured.points, centreOfMass: null } : null), [measured]);
  // What lights up in the view: a mate or component hovered in the tree, else the one selected (a mate: the two
  // things it holds; a component: all of it), so it is plain which one it is.
  const [hover, setHover] = useState<{ kind: "mate" | "component"; id: string } | null>(null);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const lit = (it: { kind: "mate" | "component"; id: string } | null): PickTarget[] | null => {
    if (!it) return null;
    if (it.kind === "component") return a.componentTargets(it.id);
    const m = a.asm?.mates?.find((x) => x.id === it.id);
    return m ? a.mateTargets(m) : null;
  };
  const picking = a.selection.faces.length > 0 || a.selection.edges.length > 0;
  const peek: PickTarget[] | null = lit(hover) ?? (picking ? null : lit(a.item));
  // A mate hovered (else selected): arrows for which way its two things face or run.
  const arrowMate = hover?.kind === "mate" ? hover.id : !picking && a.item?.kind === "mate" ? a.item.id : null;
  const arrows = useMemo(() => {
    const m = arrowMate ? a.asm?.mates?.find((x) => x.id === arrowMate) : undefined;
    return m ? a.mateArrows(m) : [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrowMate, a.asm, a.solve]);
  const overlay = useMemo<EvalOverlay | null>(() => (arrows.length ? { ...(measureOverlay ?? { lines: [], points: [] }), arrows } : measureOverlay), [measureOverlay, arrows]);
  // Delete (or Backspace) deletes what is selected in the tree; not while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (!a.item) return;
      e.preventDefault();
      a.remove(a.item);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [a]);
  const mateMenu = (m: Mate, x: number, y: number) => {
    const f = a.flipsOf(m);
    setMenu({
      x,
      y,
      title: `${mateTitle(m)} (${m.id})`,
      items: [
        ...(f.flip ? [{ label: "Flip", icon: "mirror" as const, hint: f.flip.now, onClick: () => a.editMate(m.id, f.flip!.patch, `Flip ${m.id}`), testId: "asm-ctx-flip" }] : []),
        ...(f.side ? [{ label: "Flip side", icon: "mirror" as const, onClick: () => a.editMate(m.id, f.side!.patch, `Flip ${m.id} to the other side`) }] : []),
        { label: m.suppressed ? "Unsuppress" : "Suppress", icon: "suppress" as const, hint: m.suppressed ? "Hold again" : "Keep it, holding nothing", onClick: () => a.editMate(m.id, { suppressed: !m.suppressed }, `${m.suppressed ? "Unsuppress" : "Suppress"} ${m.id}`), testId: "asm-ctx-suppress" },
        "sep",
        { label: "Delete", icon: "trash" as const, shortcut: "Del", onClick: () => a.remove({ kind: "mate", id: m.id }), testId: "asm-ctx-delete" },
      ],
    });
  };
  const componentMenu = (id: string, x: number, y: number) => {
    const k = a.asm?.components.find((c) => c.id === id);
    if (!k) return;
    setMenu({
      x,
      y,
      title: `${k.id} (${a.partName(k.part)})`,
      items: [
        { label: k.hidden ? "Show" : "Hide", icon: k.hidden ? "eye" : "eyeOff", onClick: () => a.editComponent(k.id, { hidden: !k.hidden }, `${k.hidden ? "Show" : "Hide"} ${k.id}`, false) },
        { label: k.fixed ? "Float" : "Fix", icon: "fix", onClick: () => a.editComponent(k.id, { fixed: !k.fixed }, `${k.fixed ? "Float" : "Fix"} ${k.id}`, false) },
        { label: "Isolate", icon: "isolate", onClick: () => a.setIsolated([k.id]) },
        { label: "Duplicate", icon: "copy" as const, hint: "Another of it, beside it", onClick: () => a.duplicate(k.id), testId: "asm-ctx-duplicate" },
        ...(onEditPart ? [{ label: "Edit part", icon: "model" as const, onClick: () => onEditPart(k.part) }] : []),
        ...(k.part !== SELF ? [{ label: "Replace from file…", icon: "open" as const, onClick: () => void a.replacePart(k.part) }] : []),
        "sep",
        { label: "Delete", icon: "trash", shortcut: "Del", hint: "With its mates", onClick: () => a.remove({ kind: "component", id: k.id }), testId: "asm-ctx-delete" },
      ],
    });
  };
  return (
    <>
      <aside className="side left assembly-tree" data-testid="assembly-tree">
        <div className="panel-title">Assembly</div>
        {!comps.length ? (
          <p className="muted small">No components yet: Insert puts a part in.</p>
        ) : (
          <>
            <div className="asm-heading">Components</div>
            <ul className="asm-list">
              {comps.map((k) => (
                <li
                  key={k.id}
                  className={`${a.item?.kind === "component" && a.item.id === k.id ? "selected" : ""}${k.hidden ? " hidden-row" : ""}`}
                  data-testid={`asm-component-${k.id}`}
                  onMouseEnter={() => setHover({ kind: "component", id: k.id })}
                  onMouseLeave={() => setHover(null)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    a.setItem({ kind: "component", id: k.id });
                    componentMenu(k.id, e.clientX, e.clientY);
                  }}
                >
                  <button className="asm-row" onClick={() => a.setItem({ kind: "component", id: k.id })}>
                    {(() => {
                      // Its colour as the view shows it: a glance ties the row to the part on screen.
                      const info = a.componentLook(k.id);
                      return <AppearanceChip look={info.own ?? info.inherited?.appearance ?? null} fallback={info.fallback} size={12} title={info.own ? describeAppearance(info.own) : undefined} />;
                    })()}
                    <span className="asm-name">{k.id}</span>
                    <span className="muted small">{a.partName(k.part)}</span>
                    {k.fixed && <span className="asm-badge" title="Fixed">(f)</span>}
                  </button>
                  <button className="asm-eye" title={k.hidden ? "Show" : "Hide"} onClick={() => a.editComponent(k.id, { hidden: !k.hidden }, `${k.hidden ? "Show" : "Hide"} ${k.id}`, false)} data-testid={`asm-eye-${k.id}`}>
                    <Icon name={k.hidden ? "eyeOff" : "eye"} size={14} />
                  </button>
                  <button className="asm-eye asm-row-action" title="Delete (with its mates)" onClick={() => a.remove({ kind: "component", id: k.id })} data-testid={`asm-delete-${k.id}`}>
                    <Icon name="trash" size={14} />
                  </button>
                  {a.item?.kind === "component" && a.item.id === k.id && (
                    // Its default planes, to mate to (a plate centred on a frame line): a click picks one, again drops it.
                    <div className="asm-planes" data-testid={`asm-planes-${k.id}`}>
                      {(["Front", "Top", "Right"] as const).map((pl) => {
                        const on = a.planePicks.some((p) => p.component === k.id && p.datum === pl);
                        return (
                          <button key={pl} className={on ? "on" : ""} aria-pressed={on} onClick={() => a.togglePlane(k.id, pl)} title={`${k.id}'s ${pl} plane: pick it for a mate (with a face, or another component's plane)`} data-testid={`asm-plane-${k.id}-${pl}`}>
                            <Icon name="plane" size={12} /> {pl}
                          </button>
                        );
                      })}
                      {a.planePicks
                        .filter((p) => p.component === k.id && !["Front", "Top", "Right"].includes(p.datum))
                        .map((p) => (
                          <button key={p.datum} className="on" aria-pressed onClick={() => a.togglePlane(k.id, p.datum)} title="Picked for a mate: click to drop it" data-testid={`asm-ref-on-${k.id}-${p.datum}`}>
                            {p.datum.startsWith("node:") ? `Node ${p.datum.slice(5)}` : p.datum} ×
                          </button>
                        ))}
                      {(() => {
                        const named = a.namedRefs(k.id);
                        if (!named.datums.length && !named.nodes.length) return null;
                        return (
                          <select
                            value=""
                            onChange={(e) => e.target.value && a.togglePlane(k.id, e.target.value)}
                            title="A node of its frame (a corner: B, C…) or a plane, axis or point feature of its part, to mate to"
                            data-testid={`asm-ref-${k.id}`}
                          >
                            <option value="">Node / datum…</option>
                            {named.nodes.length > 0 && (
                              <optgroup label="Nodes">
                                {named.nodes.map((n) => (
                                  <option key={n} value={`node:${n}`}>
                                    Node {n}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            {named.datums.length > 0 && (
                              <optgroup label="Planes, axes, points">
                                {named.datums.map((d) => (
                                  <option key={d} value={d}>
                                    {d}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                          </select>
                        );
                      })()}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <div className="asm-heading">Mates</div>
            {!a.asm?.mates?.length ? (
              <p className="muted small">None yet: select a face of one component, Ctrl-click one of another, then Mate.</p>
            ) : (
              <ul className="asm-list">
                {a.asm.mates.map((m) => {
                  const st = status.get(m.id);
                  const bad = m.suppressed ? false : st ? !st.ok : false;
                  return (
                    <li
                      key={m.id}
                      className={`asm-mate-row${a.item?.kind === "mate" && a.item.id === m.id ? " selected" : ""}${bad ? " failed" : ""}${m.suppressed ? " suppressed" : ""}`}
                      data-testid={`asm-mate-${m.id}`}
                      onMouseEnter={() => setHover({ kind: "mate", id: m.id })}
                      onMouseLeave={() => setHover(null)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        a.setItem({ kind: "mate", id: m.id });
                        mateMenu(m, e.clientX, e.clientY);
                      }}
                    >
                      <button className="asm-row" onClick={() => a.setItem({ kind: "mate", id: m.id })} title={st?.problem ?? (bad ? "Doesn't hold: Solve, or check the mates fighting it" : `${mateTitle(m)}: ${mateJoins(m)} (${m.id})`)}>
                        <Icon name={bad ? "alert" : m.suppressed ? "suppress" : MATE_WORDS[m.type].icon} size={14} />
                        <span className="asm-mate-text">
                          <span className="asm-name" data-testid={`asm-mate-title-${m.id}`}>
                            {mateTitle(m)}
                            {m.suppressed ? " (suppressed)" : ""}
                          </span>
                          <span className="muted small asm-joins">{mateJoins(m)}</span>
                        </span>
                      </button>
                      <button className="asm-eye asm-row-action" title={m.suppressed ? "Unsuppress: hold again" : "Suppress: keep it, holding nothing"} onClick={() => a.editMate(m.id, { suppressed: !m.suppressed }, `${m.suppressed ? "Unsuppress" : "Suppress"} ${m.id}`)} data-testid={`asm-suppress-${m.id}`}>
                        <Icon name="suppress" size={14} />
                      </button>
                      <button className="asm-eye asm-row-action" title="Delete the mate" onClick={() => a.remove({ kind: "mate", id: m.id })} data-testid={`asm-delete-${m.id}`}>
                        <Icon name="trash" size={14} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {!!a.asm?.patterns?.length && (
              <>
                <div className="asm-heading">Patterns</div>
                <ul className="asm-list">
                  {a.asm.patterns.map((p) => (
                    <li key={p.id} className={`asm-mate-row${a.patternProblems[p.id] ? " failed" : ""}`} data-testid={`asm-pattern-row-${p.id}`} title={a.patternProblems[p.id] ?? `${p.components.join(", ")}: ${String(p.count)}${p.count2 !== undefined ? ` × ${String(p.count2)}` : ""}`}>
                      <button className="asm-row-main" onClick={() => a.setItem({ kind: "component", id: p.components[0] })}>
                        <Icon name="linearPattern" size={14} />
                        <span className="asm-name">{p.id}</span>
                        <span className="muted small">
                          {p.components.join(", ")} × {String(p.count)}
                          {p.count2 !== undefined ? ` × ${String(p.count2)}` : ""}
                        </span>
                      </button>
                      <button className="asm-eye asm-row-action" title="Delete the pattern (its copies go)" onClick={() => a.removePattern(p.id)} data-testid={`asm-pattern-delete-${p.id}`}>
                        <Icon name="trash" size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {!!a.asm?.mirrors?.length && (
              <>
                <div className="asm-heading">Mirrors</div>
                <ul className="asm-list">
                  {a.asm.mirrors.map((m) => (
                    <li key={m.id} className={`asm-mate-row${a.patternProblems[m.id] ? " failed" : ""}`} data-testid={`asm-mirror-row-${m.id}`} title={a.patternProblems[m.id] ?? `${m.components.join(", ")} about the ${m.plane} plane${m.offset !== undefined ? ` at ${String(m.offset)}` : ""}`}>
                      <button className="asm-row-main" onClick={() => a.setItem({ kind: "component", id: m.components[0] })}>
                        <Icon name="mirror" size={14} />
                        <span className="asm-name">{m.id}</span>
                        <span className="muted small">
                          {m.components.join(", ")} about {m.plane}
                          {m.offset !== undefined ? ` ${String(m.offset)}` : ""}
                        </span>
                      </button>
                      <button className="asm-eye asm-row-action" title="Delete the mirror (its copies go)" onClick={() => a.removeMirror(m.id)} data-testid={`asm-mirror-delete-${m.id}`}>
                        <Icon name="trash" size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
        {menu && <ContextMenu menu={menu} onClose={() => setMenu(null)} />}
      </aside>
      <section className="center">
        <Viewport
          view={a.scene.view}
          fitToken={a.fitToken}
          softFitToken={a.softFitToken}
          selection={a.selection}
          onPick={a.pick}
          peek={peek}
          handles={a.handles}
          onHandle={a.onHandle}
          canDrag={a.canDrag}
          onDragObject={a.onDragObject}
          memoryKey={`${typeof a.doc?.name === "string" ? a.doc.name : "part"}#assembly`}
          display={display}
          onDisplay={onDisplay}
          clearBodies={a.clearBodies}
          hiddenBodies={a.isolateHides}
          appearances={a.appearances}
          overlay={overlay}
          vr={vr}
          {...(section ? { section: section.section, onSection: section.setSection, onSectionToggle: section.toggleShown, onSectionPanel: section.openPanel } : {})}
        />
        {a.isolated && (
          <div className="view-hint asm-isolate-hint" role="status" data-testid="asm-isolate-hint">
            <Icon name="isolate" />
            Isolated: {a.isolated.join(", ")}
            <button onClick={() => a.setIsolated(null)} data-testid="asm-isolate-exit">
              Exit isolate
            </button>
          </div>
        )}
        {a.busy && <div className="asm-busy">{a.busy}</div>}
      </section>
      <SidePanel title="Properties" testId="assembly-props">
        {measured && (
          <div className="eval-panels eval-dock" data-testid="asm-measure-dock">
            <MeasurePanel result={measured} busy={false} error={null} onClose={() => a.setMeasuring(false)} onClear={() => a.setSelection(EMPTY_SELECTION)} />
          </div>
        )}
        {section?.section?.on && section.panelOpen && (
          <div className="eval-panels eval-dock" data-testid="asm-section-dock">
            <SectionPanel
              section={section.section}
              choices={sectionChoices({})}
              faceOk={a.selection.faces.length === 1 && a.scene.view.faces[a.selection.faces[0]]?.type === "plane"}
              box={sectionView?.measurements?.boundingBox ?? null}
              bodies={(a.asm?.components ?? []).filter((k) => !k.hidden).map((k) => k.id)}
              onPlane={section.planeTo}
              onChange={section.setSection}
              onAdd={() => section.section && section.setSection(addPlane(section.section, {}, sectionView?.measurements?.boundingBox ?? null))}
              onClose={section.close}
              noun="components"
            />
          </div>
        )}
        <AssemblyProps a={a} onEditPart={onEditPart} />
      </SidePanel>
    </>
  );
}

/** A mesh part's (a .glb model's) size: type its real width, depth or height and the others follow in proportion. */
function MeshSize({ a, part, info }: { a: AssemblyWorkspace; part: string; info: { scale: number; size: [number, number, number] | null } }) {
  const size = info.size;
  const box = (axis: 0 | 1 | 2, label: string) => (
    <label className="asm-mesh-dim">
      <span>{label}</span>
      <input
        key={`${part}-${axis}-${size ? Math.round(size[axis]) : "-"}`}
        type="text"
        inputMode="decimal"
        defaultValue={size ? String(Math.round(size[axis])) : ""}
        disabled={!size}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        onBlur={(e) => {
          const v = Number(e.target.value);
          if (size && v > 0 && Math.abs(v - size[axis]) >= 0.5) a.setMeshSize(part, axis, v);
          else if (size) e.target.value = String(Math.round(size[axis]));
        }}
        data-testid={`asm-mesh-size-${"xyz"[axis]}`}
      />
    </label>
  );
  return (
    <div className="asm-mesh" data-testid="asm-mesh-size">
      <div className="asm-mesh-head">
        <Icon name="iso" size={14} /> Model (.glb) · size, mm
      </div>
      <div className="asm-mesh-dims">
        {box(0, "Width (X)")}
        {box(1, "Depth (Y)")}
        {box(2, "Height (Z)")}
      </div>
      <p className="muted small">Type one real size; the others follow in proportion ({info.scale === 1 ? "as modelled" : `×${Math.round(info.scale * 1000) / 1000} of the file`}). Shown, measured and carried in VR; left out of STEP and drawings.</p>
    </div>
  );
}

function AssemblyProps({ a, onEditPart }: { a: AssemblyWorkspace; onEditPart?: (key: string) => void }) {
  const k = a.item?.kind === "component" ? a.asm?.components.find((x) => x.id === a.item!.id) : undefined;
  const m = a.item?.kind === "mate" ? a.asm?.mates?.find((x) => x.id === a.item!.id) : undefined;
  const st = m ? a.solve?.mates.find((x) => x.id === m.id) : undefined;
  const picking = !a.measuring && a.selection.faces.length + a.selection.edges.length + a.planePicks.length > 0;
  const sections: ReactNode[] = [];
  if (picking) {
    sections.push(
      <section key="mate" className="asm-section" data-testid="asm-mate-panel">
        <h3>Mate</h3>
        <p className="muted small">{a.mateChoices.find((c) => c.ok) ? "Choose how the two selected things go together:" : a.mateChoices[0]?.why}</p>
        <div className="asm-mate-grid">
          {a.mateChoices.map((c) => (
            <button key={c.type} disabled={!c.ok} title={c.ok ? MATE_WORDS[c.type].hint : c.why} onClick={() => a.mate(c.type)} data-testid={`asm-mate-btn-${c.type}`}>
              <Icon name={MATE_WORDS[c.type].icon} size={16} />
              {MATE_WORDS[c.type].label}
            </button>
          ))}
        </div>
      </section>,
    );
  }
  if (k) {
    const mesh = a.meshInfo(k.part);
    // Shown as written: a coordinate given as an =expression shows it while it still holds.
    const shown = (now: Vec3, kept: ({ e: string; v: number } | null)[] | undefined) => now.map((v, j) => (kept?.[j] && Math.abs(kept[j]!.v - v) < 1e-6 ? kept[j]!.e : v));
    const at = shown((k.at ?? [0, 0, 0]) as Vec3, k.exprs?.at);
    const rot = shown((k.rotation ?? [0, 0, 0]) as Vec3, k.exprs?.rotation);
    sections.push(
      <section key="comp" className="asm-section" data-testid="asm-component-props">
        <h3>{k.id}</h3>
        <Field label="Part">
          <span className="readout">{k.part === SELF ? `${a.partName(k.part)} (this part)` : a.partName(k.part)}</span>
        </Field>
        {mesh && <MeshSize a={a} part={k.part} info={mesh} />}
        <div className="asm-part-actions">
          {!mesh && (
          <button type="button" onClick={() => onEditPart?.(k.part)} title={k.part === SELF ? "This document's own part: on the Model tab" : "Open this part on the Model tab, change it with every tool, then Done puts it back here (every component using it updates)"} data-testid="asm-edit-part">
            <Icon name="model" size={14} />
            Edit part
          </button>
          )}
          <button type="button" onClick={() => a.duplicate(k.id)} title="Another of this component, turned as it is, beside it (then move it or mate it)" data-testid="asm-duplicate">
            <Icon name="copy" size={14} />
            Duplicate
          </button>
          {k.part !== SELF && (
            <button type="button" onClick={() => void a.replacePart(k.part)} title={mesh ? "Put a newer copy of the model in from its .glb file: it keeps the size it was given" : "Put a newer copy of the part in from its file (.cocaide.json or STEP): every component using it updates, where it is; mates find their faces again where they still exist"} data-testid="asm-replace-part">
              <Icon name="open" size={14} />
              Replace from file…
            </button>
          )}
        </div>
        <label className="check">
          <input type="checkbox" checked={!!k.fixed} onChange={(e) => a.editComponent(k.id, { fixed: e.target.checked }, `${e.target.checked ? "Fix" : "Float"} ${k.id}`, false)} data-testid="asm-prop-fixed" />
          Fixed (mates move the others to it)
        </label>
        <Field label="Position" unit="mm">
          <Vec3Input value={at} onCommit={(v) => a.placeComponent(k.id, "at", v)} testId="asm-prop-at" />
        </Field>
        <Field label="Rotation" unit="°">
          <Vec3Input value={rot} onCommit={(v) => a.placeComponent(k.id, "rotation", v)} testId="asm-prop-rotation" />
        </Field>
        <PatternsOf a={a} id={k.id} />
        <ComponentLook a={a} id={k.id} />
        <p className="muted small">Turned about X, then Y, then Z, then moved. A mated component goes back where its mates hold it.</p>
        {a.holeCopyPlan && (
          <div className="asm-copy-holes">
            <button onClick={a.copyToHoles} data-testid="asm-copy-holes" title="Put a copy of this component, with its mates, in each of the other free holes of its size on that part">
              <Icon name="circularPattern" size={14} />
              Copy to {a.holeCopyPlan.copies.length} matching hole{a.holeCopyPlan.copies.length === 1 ? "" : "s"}
            </button>
          </div>
        )}
        {a.canBolt(k.id) && <BoltHoles a={a} id={k.id} />}
      </section>,
    );
  }
  if (a.exploded && a.asm) {
    const off = k ? (a.offsets.get(k.id) ?? [0, 0, 0]) : null;
    sections.push(
      <section key="explode" className="asm-section" data-testid="asm-explode-props">
        <h3>Exploded view</h3>
        {k && off && (
          <Field label={`${k.id} moved`} unit="mm">
            <Vec3Input value={off as Vec3} onCommit={(v) => a.setExplodeOffset(k.id, v.map(Number) as Vec3)} testId="asm-explode-offset" />
          </Field>
        )}
        <div className="asm-explode-actions">
          <button onClick={() => a.reExplode(1)} data-testid="asm-explode-again" title="Work the moves out again from the mates">
            Explode again
          </button>
          <button onClick={() => a.reExplode(1.6)} data-testid="asm-explode-farther" title="Further apart">
            Farther
          </button>
          <button onClick={() => a.reExplode(0.6)} title="Closer together">
            Closer
          </button>
          <button onClick={a.clearExplode} data-testid="asm-explode-clear" title="Remove the explode steps">
            Clear
          </button>
        </div>
        <p className="muted small">{a.asm.explode?.length ?? 0} step{a.asm.explode?.length === 1 ? "" : "s"}. Select a component to move it on its own. A drawing view with "Exploded" shows this.</p>
      </section>,
    );
  }
  if (k && a.suggestions.length) {
    sections.push(
      <section key="suggest" className="asm-section" data-testid="asm-suggestions">
        <h3>Suggested mates</h3>
        <p className="muted small">Found from the parts' holes, bosses and faces:</p>
        <ul className="asm-suggest">
          {a.suggestions.map((sg, i) => (
            <li key={i}>
              <span>{sg.what}</span>
              <button onClick={() => a.applySuggestion(sg)} title={sg.mates.map((x) => x.type).join(" + ")} data-testid={`asm-suggest-apply-${i}`}>
                Apply
              </button>
            </li>
          ))}
        </ul>
      </section>,
    );
  }
  if (m) {
    sections.push(
      <section key="m" className="asm-section" data-testid="asm-mate-props">
        <h3>
          {mateTitle(m)} <span className="muted small">{m.id}</span>
        </h3>
        <Field label="Type">
          <select
            value={m.type}
            onChange={(e) => {
              const t = e.target.value as MateType;
              const ranged = t === "distance" || t === "angle";
              // Only what the new kind takes: a value (distance, angle), a lock's place, a concentric's locked rotation.
              a.editMate(
                m.id,
                {
                  type: t,
                  value: t === "distance" ? (m.value ?? 10) : t === "angle" ? Math.min(180, m.value ?? 45) : undefined,
                  ...(ranged ? {} : { min: undefined, max: undefined }),
                  ...(t === "lock" ? { relative: a.relativeNow(m.a.component, m.b.component), lockRotation: undefined } : t === "concentric" && m.lockRotation ? {} : { relative: undefined, lockRotation: undefined }),
                },
                `Make ${m.id} ${MATE_WORDS[t].label.toLowerCase()}`,
              );
            }}
            data-testid="asm-prop-mate-type"
          >
            {MATE_TYPES.map((t) => (
              <option key={t} value={t}>
                {MATE_WORDS[t].label}
              </option>
            ))}
          </select>
        </Field>
        {(m.type === "distance" || m.type === "angle") && (() => {
          // One value, or a limit: a range it holds anywhere in (min to max), with where it is now.
          const unit = m.type === "distance" ? "mm" : "°";
          const limited = m.min !== undefined && m.max !== undefined;
          const now = a.mateNow(m);
          const step = m.type === "distance" ? 10 : 15;
          return (
            <>
              {!limited && (
                <Field label={m.type === "distance" ? "Distance" : "Angle"} unit={unit}>
                  <NumberInput value={m.expr ?? m.value ?? 0} onCommit={(v) => a.editMate(m.id, typeof v === "string" && v.startsWith("=") ? { expr: v } : { value: Number(v) }, `Edit ${m.id}`)} testId="asm-prop-mate-value" />
                </Field>
              )}
              <label className="check" title="A range instead of one value: the parts can be anywhere from min to max (a slide that stops, a hinge that opens so far); dragging a part stops at the limits">
                <input
                  type="checkbox"
                  checked={limited}
                  onChange={(e) => {
                    const v = m.value ?? 0;
                    const lo = m.type === "angle" ? Math.max(0, v - step) : v - step;
                    const hi = m.type === "angle" ? Math.min(180, v + step) : v + step;
                    a.editMate(m.id, e.target.checked ? { min: Math.round(lo * 100) / 100, max: Math.round(hi * 100) / 100 } : { min: undefined, max: undefined }, e.target.checked ? `Limit ${m.id}` : `${m.id}: one value`);
                  }}
                  data-testid="asm-prop-mate-limit"
                />
                Limit: a range (min to max) instead of one value
              </label>
              {limited && (
                <>
                  <div className="asm-limits">
                    <Field label="Min" unit={unit}>
                      <NumberInput value={m.min!} onCommit={(v) => a.editMate(m.id, { min: Math.min(Number(v), m.max!) }, `Edit ${m.id}`)} testId="asm-prop-mate-min" />
                    </Field>
                    <Field label="Max" unit={unit}>
                      <NumberInput value={m.max!} onCommit={(v) => a.editMate(m.id, { max: Math.max(Number(v), m.min!) }, `Edit ${m.id}`)} testId="asm-prop-mate-max" />
                    </Field>
                  </div>
                  {now !== null && (
                    <p className="muted small" data-testid="asm-prop-mate-now">
                      Now {num(now)} {unit}: {now < m.min! - 1e-6 || now > m.max! + 1e-6 ? "outside the limits (Solve brings it in)" : "inside the limits; drag the part to move it within them"}
                    </p>
                  )}
                </>
              )}
            </>
          );
        })()}
        {m.type === "concentric" && (
          <label className="check" title="It doesn't turn in the hole either: kept at the turn it has now (a part held this way is fully placed)">
            <input
              type="checkbox"
              checked={!!m.lockRotation}
              onChange={(e) => a.lockRotation(m.id, e.target.checked)}
              data-testid="asm-prop-mate-lock-rotation"
            />
            Lock rotation (it can't spin about the axis)
          </label>
        )}
        {(m.type === "lock" || (m.type === "concentric" && m.lockRotation)) && (
          <div className="asm-flip">
            <span className="muted small">{m.type === "lock" ? "The two parts are held together as they were when locked." : "The turn is kept as it was when locked."}</span>
            <button type="button" onClick={() => a.lockHere(m.id)} title="Keep them as they are now instead" data-testid="asm-prop-mate-relock">
              <Icon name="lock" size={14} />
              Lock here again
            </button>
          </div>
        )}
        {(() => {
          // The way round, and a flip (aligned or opposed, face to face or the same way, an angle the other way, a distance's side).
          const f = a.flipsOf(m);
          return (
            <>
              {f.flip && (
                <Field label="Way round">
                  <span className="asm-flip">
                    <span className="readout" data-testid="asm-prop-mate-way">
                      {f.flip.now}
                    </span>
                    <button type="button" onClick={() => a.editMate(m.id, f.flip!.patch, `Flip ${m.id}`)} title="The other way round" data-testid="asm-prop-mate-flip">
                      <Icon name="mirror" size={14} />
                      Flip
                    </button>
                  </span>
                </Field>
              )}
              {f.side && (
                <Field label="Side">
                  <span className="asm-flip">
                    <span className="readout" data-testid="asm-prop-mate-side">
                      {f.side.now}
                    </span>
                    <button type="button" onClick={() => a.editMate(m.id, f.side!.patch, `Flip ${m.id} to the other side`)} title="To the other side of the first face" data-testid="asm-prop-mate-flip-side">
                      <Icon name="mirror" size={14} />
                      Flip side
                    </button>
                  </span>
                </Field>
              )}
            </>
          );
        })()}
        <label className="check">
          <input type="checkbox" checked={!!m.suppressed} onChange={(e) => a.editMate(m.id, { suppressed: e.target.checked }, `${e.target.checked ? "Suppress" : "Unsuppress"} ${m.id}`)} data-testid="asm-prop-mate-suppressed" />
          Suppressed
        </label>
        <Field label="Between">
          <span className="readout" data-testid="asm-prop-mate-joins">
            {mateJoins(m)}
          </span>
        </Field>
        <p className={`small ${st && !st.ok ? "error-text" : "muted"}`} data-testid="asm-prop-mate-status">
          {m.suppressed ? "Suppressed: it holds nothing." : !st ? "…" : st.ok ? "Holds." : (st.problem ?? `Doesn't hold (${st.error < 1e6 ? `${Math.round(st.error * 1000) / 1000} off` : "can't"}): another mate fights it, or the parts changed (Solve).`)}
        </p>
      </section>,
    );
  }
  if (a.checked) {
    sections.push(
      <section key="check" className="asm-section" data-testid="asm-check-results">
        <h3>Check</h3>
        {a.checked.issues.length ? (
          <ul className="asm-plain error-text">
            {a.checked.issues.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        ) : (
          <p className="muted small">Every mate holds, and every part is held.</p>
        )}
        <ul className="asm-plain">
          {a.checked.freedom.map((f) => (
            <li key={f.id}>
              <b>{f.id}</b>: {f.fixed ? "fixed" : f.motions.length === 0 ? "fully placed" : f.motions.length === 6 ? "free (nothing holds it)" : `can still ${f.motions.join("; ")}`}
            </li>
          ))}
        </ul>
        <p className="muted small">A part that can still turn or slide is fine when it should (a hinge, a slider); otherwise add a mate that stops it.</p>
      </section>,
    );
  }
  if (a.clashes) {
    sections.push(
      <section key="clash" className="asm-section" data-testid="asm-clashes">
        <h3>Interference</h3>
        {a.clashes.length ? (
          <ul className="asm-plain">
            {a.clashes.map((c) => (
              <li key={c.components.join("|")} className={c.expected ? "muted" : "error-text"}>
                {c.components[0]} and {c.components[1]}: {Math.round(c.volume * 1000) / 1000} mm³{c.expected ? ` — expected: ${c.expected}` : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">No components overlap.</p>
        )}
      </section>,
    );
  }
  if (a.asm?.components.length) {
    sections.push(
      <section key="bom" className="asm-section" data-testid="asm-bom">
        <h3>Parts list</h3>
        <table className="asm-bom">
          <thead>
            <tr>
              <th>Item</th>
              <th>Part</th>
              <th>Qty</th>
            </tr>
          </thead>
          <tbody>
            {a.bom.map((r, i) => (
              <tr key={`${r.part}|${r.name}`}>
                <td>{i + 1}</td>
                <td>{r.name}</td>
                <td>{r.qty}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>,
    );
  }
  if (!sections.length) return <section className="asm-section"><p className="muted small">Insert a part to start. Select a component in the tree or the view to place it; select a face of one and Ctrl-click one of another to mate them.</p></section>;
  return <>{sections}</>;
}

/** A component's colour: its own over its part's, picked from the appearance picker. */
/** Bolts through a component's free holes: head side and size (auto: the bolt each hole clears). */
function BoltHoles({ a, id }: { a: AssemblyWorkspace; id: string }) {
  const [head, setHead] = useState<"near" | "far">("near");
  const [size, setSize] = useState(0);
  return (
    <div className="asm-bolt-holes" data-testid="asm-bolt-holes">
      <Field label="Bolt heads">
        <select value={head} onChange={(e) => setHead(e.target.value as "near" | "far")} data-testid="asm-bolt-head">
          <option value="near">On this side</option>
          <option value="far">On the far side</option>
        </select>
      </Field>
      <Field label="Bolt size">
        <select value={size} onChange={(e) => setSize(Number(e.target.value))} data-testid="asm-bolt-size">
          <option value={0}>To suit each hole</option>
          {[5, 6, 8, 10, 12, 16, 20, 24].map((d) => (
            <option key={d} value={d}>
              M{d}
            </option>
          ))}
        </select>
      </Field>
      <button
        type="button"
        onClick={() => void a.boltComponentHoles(id, { head, ...(size ? { size } : {}) })}
        disabled={!!a.busy || !a.partsReady}
        data-testid="asm-bolt-go"
        title="Put a bolt, washer and nut through each free hole of this component: the grip from the holes it lines up with and the material along each axis, the bolt the hole clears, a stock length. Its patterns and mirrors get them too."
      >
        <Icon name="holeSimple" size={14} />
        Bolt its holes
      </button>
    </div>
  );
}

function ComponentLook({ a, id }: { a: AssemblyWorkspace; id: string }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const info = a.componentLook(id);
  const showing = info.own ?? info.inherited?.appearance ?? null;
  return (
    <Field label="Appearance">
      <span className="asm-look">
        <button
          type="button"
          className="look-button"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setAt({ x: r.left, y: r.bottom + 4 });
          }}
          aria-label={`Appearance of component ${id}`}
          data-testid="asm-prop-look"
        >
          <AppearanceChip look={showing} fallback={info.fallback} inherited={!info.own} size={18} />
        </button>
        <span className="muted small">{info.own ? describeAppearance(info.own) : info.inherited ? `From ${sourceWords(info.inherited)}` : "Its part's colours"}</span>
      </span>
      {at && (
        <AppearancePicker
          x={at.x}
          y={at.y}
          {...info}
          inherited={info.inherited}
          onChange={(look) => a.editComponent(id, { appearance: look ?? undefined }, look ? `Colour ${id}` : `${id}: its part's colours`, false)}
          onPreview={(look) => a.setLookTry(look === undefined ? null : { id, look })}
          onClose={() => {
            setAt(null);
            a.setLookTry(null);
          }}
          testId="asm-look-picker"
        />
      )}
    </Field>
  );
}


/** The patterns a component is in, each editable (numbers or =expressions from the part's parameters), and Pattern to start one. */
function PatternsOf({ a, id }: { a: AssemblyWorkspace; id: string }) {
  const mine = (a.asm?.patterns ?? []).filter((p) => p.components.includes(id));
  const txt = (v: unknown) => (v === undefined ? "" : String(v));
  const val = (t: string): number | string => {
    const n = Number(t);
    return t.trim() !== "" && Number.isFinite(n) ? n : t.trim().startsWith("=") ? t.trim() : `=${t.trim()}`;
  };
  const input = (pid: string, key: string, v: unknown, commit: (t: string) => void) => (
    <input
      key={`${pid}-${key}-${txt(v)}`}
      className="asm-pattern-input"
      defaultValue={txt(v)}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      onBlur={(e) => e.target.value !== txt(v) && e.target.value.trim() !== "" && commit(e.target.value)}
      data-testid={`asm-pattern-${pid}-${key}`}
    />
  );
  return (
    <div className="asm-patterns" data-testid="asm-patterns">
      {mine.map((p) => {
        const dir = (key: "direction" | "direction2", i: number) =>
          input(p.id, `${key}-${"xyz"[i]}`, (p[key] ?? [0, 0, 0])[i], (t) => {
            const d = [...(p[key] ?? [0, 0, 0])] as [number | string, number | string, number | string];
            d[i] = val(t);
            a.editPattern(p.id, { [key]: d }, `${p.id}: ${key}`);
          });
        return (
          <fieldset key={p.id} className="asm-pattern" data-testid={`asm-pattern-${p.id}`}>
            <legend>
              {p.id}
              {a.patternProblems[p.id] && <span className="error-text small"> · {a.patternProblems[p.id]}</span>}
            </legend>
            <Field label="Components">{input(p.id, "components", p.components.join(", "), (t) => a.editPattern(p.id, { components: t.split(/[\s,]+/).filter(Boolean) }, `${p.id}: components`))}</Field>
            <Field label="Direction" hint="Assembly axes; numbers or =expressions (=cos(pitch))">
              <span className="asm-pattern-vec">{[0, 1, 2].map((i) => dir("direction", i))}</span>
            </Field>
            <Field label="Spacing" unit="mm">{input(p.id, "spacing", p.spacing, (t) => a.editPattern(p.id, { spacing: val(t) }, `${p.id}: spacing`))}</Field>
            <Field label="Count" hint="The original counts as one">{input(p.id, "count", p.count, (t) => a.editPattern(p.id, { count: val(t) }, `${p.id}: count`))}</Field>
            <label className="check">
              <input
                type="checkbox"
                checked={p.direction2 !== undefined}
                onChange={(e) => a.editPattern(p.id, e.target.checked ? { direction2: [0, 1, 0], spacing2: p.spacing, count2: 2 } : { direction2: undefined, spacing2: undefined, count2: undefined }, `${p.id}: second direction`)}
                data-testid={`asm-pattern-${p.id}-second`}
              />
              Second direction (a grid)
            </label>
            {p.direction2 !== undefined && (
              <>
                <Field label="Direction 2">
                  <span className="asm-pattern-vec">{[0, 1, 2].map((i) => dir("direction2", i))}</span>
                </Field>
                <Field label="Spacing 2" unit="mm">{input(p.id, "spacing2", p.spacing2, (t) => a.editPattern(p.id, { spacing2: val(t) }, `${p.id}: spacing 2`))}</Field>
                <Field label="Count 2">{input(p.id, "count2", p.count2, (t) => a.editPattern(p.id, { count2: val(t) }, `${p.id}: count 2`))}</Field>
              </>
            )}
          </fieldset>
        );
      })}
      {(a.asm?.mirrors ?? [])
        .filter((m) => m.components.includes(id))
        .map((m) => (
          <fieldset key={m.id} className="asm-pattern" data-testid={`asm-mirror-${m.id}`}>
            <legend>
              {m.id}
              {a.patternProblems[m.id] && <span className="error-text small"> · {a.patternProblems[m.id]}</span>}
            </legend>
            <Field label="Components">{input(m.id, "components", m.components.join(", "), (t) => a.editMirror(m.id, { components: t.split(/[\s,]+/).filter(Boolean) }, `${m.id}: components`))}</Field>
            <Field label="About" hint="A plane of the assembly, moved along its normal by the offset (=span/2: the middle)">
              <select value={m.plane} onChange={(e) => a.editMirror(m.id, { plane: e.target.value as "Front" | "Top" | "Right" }, `${m.id}: plane`)} data-testid={`asm-mirror-${m.id}-plane`}>
                <option value="Right">Right plane (mirrors X)</option>
                <option value="Front">Front plane (mirrors Y)</option>
                <option value="Top">Top plane (mirrors Z)</option>
              </select>
            </Field>
            <Field label="Offset" unit="mm">{input(m.id, "offset", m.offset ?? 0, (t) => a.editMirror(m.id, { offset: val(t) }, `${m.id}: offset`))}</Field>
            <Field label="Copies" hint="Each turned: the same part, turned about its own middle (exact for a part symmetric about it). Group turned: the same parts, the whole set turned as one, so parts fitted to each other stay fitted (a cleat and its bolts). Opposite hand: each part reflected, its own line in the parts list">
              <select value={m.hand ?? ""} onChange={(e) => { const v = e.target.value as "" | "opposite" | "together"; a.editMirror(m.id, { hand: v || undefined }, `${m.id}: ${v === "opposite" ? "opposite hand" : v === "together" ? "group turned" : "each turned"}`); }} data-testid={`asm-mirror-${m.id}-hand`}>
                <option value="">Each part turned</option>
                <option value="together">Group turned as one</option>
                <option value="opposite">Opposite hand (reflected)</option>
              </select>
            </Field>
          </fieldset>
        ))}
      <button type="button" onClick={() => a.addMirror([id])} data-testid="asm-mirror-add" title="Its mirror image about a plane of the assembly (the other wall, the other slope): the same part, placed as its mirror; copies of its patterns too">
        <Icon name="mirror" size={14} />
        Mirror this component
      </button>
      <button type="button" onClick={() => a.addPattern([id])} data-testid="asm-pattern-add" title="Copies of this component in a row (or a grid): a cleat at every purlin, a base plate at every column. The copies follow it.">
        <Icon name="linearPattern" size={14} />
        Pattern this component
      </button>
    </div>
  );
}
