// Mirror: the selected feature about a flat face or plane picked in the view
// (by reference, so it follows the model) or else the part's middle, or the
// clicked body beside itself.

import { refFromSelection } from "../../props/datumRef";
import { selectionSize } from "../selection";
import { bodyBox, yzPlane } from "./bodies";
import { PATTERNABLE } from "./pattern";
import type { Raw, ToolCtx, ToolDef } from "../ToolContext";

export function mirrorFeature(ctx: ToolCtx): Raw | string {
  const bb = ctx.view?.measurements?.boundingBox;
  if (!ctx.doc || !bb) return "Mirror needs a part to mirror.";
  const { selected } = ctx;
  const mirrorable = (op: string) => PATTERNABLE.includes(op) || op === "linearPattern" || op === "circularPattern";
  if (selected && mirrorable(String(selected.op))) {
    // A flat face or a plane selected: mirror about it.
    const picked = selectionSize(ctx.selection) === 1 && (ctx.selection.faces.length === 1 || ctx.selection.datums?.length) ? refFromSelection(ctx.selection, ctx.view, ["plane"], ctx.resolved) : null;
    // Nothing picked: a plane of the part's own through its middle (a ridge plane made for it), by reference; else the middle.
    const mid = [0, 1, 2].map((k) => (bb.min[k] + bb.max[k]) / 2);
    const size = Math.max(...[0, 1, 2].map((k) => bb.max[k] - bb.min[k]), 1);
    const own = Object.entries(ctx.view?.datums ?? {}).find(([, dt]) => dt.kind === "plane" && Math.abs(dt.normal.reduce((a, n, k) => a + n * (mid[k] - dt.origin[k]), 0)) <= 0.02 * size);
    const plane = picked?.ok ? { type: "ref", ref: picked.ref } : own ? { type: "ref", ref: { datum: own[0] } } : yzPlane((bb.min[0] + bb.max[0]) / 2);
    // Several picked in the tree: each one it can repeat (a linear or circular pattern too: its copies are mirrored).
    const many = ctx.picked && ctx.picked.length > 1 && ctx.picked.includes(String(selected.id)) ? ctx.resolved.filter((g) => ctx.picked!.includes(String(g.id)) && mirrorable(String(g.op))).map((g) => String(g.id)) : [];
    return { id: ctx.nextId("mirror"), op: "mirror", plane, ...(many.length > 1 ? { features: many } : { feature: selected.id }) };
  }
  const body = ctx.pickedBody();
  const box = body ? bodyBox(ctx, body) : null;
  if (!body || !box) return "Select a feature in the tree, or click a body, then Mirror.";
  return { id: ctx.nextId("mirror"), op: "mirror", plane: yzPlane(box.max[0]), bodies: [body] };
}

export const tools: ToolDef[] = [
  {
    id: "tool.mirror",
    label: "Mirror",
    icon: "mirror",
    tab: "features",
    alsoOn: ["weldments"],
    group: "pattern",
    title: "Mirror the selected feature about the flat face or plane selected (else the part's middle), or the clicked body beside itself",
    testId: "tool-mirror",
    run: (ctx) => {
      const f = mirrorFeature(ctx);
      if (typeof f === "string") ctx.notice(f);
      else ctx.create(f);
    },
  },
];
