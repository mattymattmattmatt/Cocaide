// What VR draws of the model: its triangles sorted by look, one draw call each (the model's own mesh draws runs of
// faces, which for a house can be hundreds of calls, each made twice, once an eye). The model's mesh stays, hidden,
// for pointing at; `at` is each of its triangles' place in the copy, so faces can be hidden in the copy too (what is
// being carried). Browser only (three.js).

import * as THREE from "three";

export interface DrawCopy {
  from: THREE.Mesh;
  mesh: THREE.Mesh;
  at: Int32Array;
  index: Uint32Array;
}

/** The copy of a mesh with several materials, sorted by look, put beside it (the mesh hidden); null when not worth it. */
export function makeDrawCopy(m: THREE.Mesh): DrawCopy | null {
  const src = m.geometry.index;
  if (!src || !Array.isArray(m.material) || m.material.length < 2 || !m.parent) return null;
  const g = m.geometry;
  // One material for each look (colour, finish, opacity, shown or not, texture and sides: a .glb model's textured
  // white is not the house's plain white): the first of the mesh's with it.
  const keys = new Map<string, number>();
  const looks: THREE.Material[] = [];
  const slot = m.material.map((mt) => {
    const s = mt as THREE.MeshStandardMaterial;
    const k = [s.color?.getHex(), s.metalness, s.roughness, s.opacity, s.transparent, s.visible, !!s.envMap, s.map?.uuid ?? "", s.side].join("|");
    let i = keys.get(k);
    if (i === undefined) {
      i = looks.length;
      keys.set(k, i);
      looks.push(mt);
    }
    return i;
  });
  const lists: number[][] = looks.map(() => []);
  for (const gr of g.groups) for (let t = gr.start / 3; t < (gr.start + gr.count) / 3; t++) lists[slot[gr.materialIndex ?? 0]].push(t);
  const from = src.array;
  const at = new Int32Array(from.length / 3).fill(-1);
  const index = new Uint32Array(from.length);
  const copy = new THREE.BufferGeometry();
  copy.setAttribute("position", g.getAttribute("position"));
  copy.setAttribute("normal", g.getAttribute("normal"));
  // A mesh part's texture coordinates (src/mesh/meshPart.ts).
  const uv = g.getAttribute("uv");
  if (uv) copy.setAttribute("uv", uv);
  let n = 0;
  lists.forEach((list, k) => {
    const first = n;
    for (const t of list) {
      at[t] = n;
      index[n * 3] = from[t * 3];
      index[n * 3 + 1] = from[t * 3 + 1];
      index[n * 3 + 2] = from[t * 3 + 2];
      n++;
    }
    if (n > first) copy.addGroup(first * 3, (n - first) * 3, k);
  });
  const built = index.slice(0, n * 3);
  copy.setIndex(new THREE.BufferAttribute(built.slice(), 1));
  const mesh = new THREE.Mesh(copy, looks);
  mesh.name = "vr-draw";
  mesh.raycast = () => {};
  mesh.frustumCulled = false;
  mesh.position.copy(m.position);
  mesh.quaternion.copy(m.quaternion);
  mesh.scale.copy(m.scale);
  m.parent.add(mesh);
  m.visible = false;
  return { from: m, mesh, at, index: built };
}

/** The copy taken away, the mesh shown again. */
export function dropDrawCopy(d: DrawCopy): void {
  d.mesh.removeFromParent();
  d.mesh.geometry.dispose();
  d.from.visible = true;
}

/** Faces hidden in the copy (their triangles collapsed to a point); null shows them all again. */
export function hideInCopy(d: DrawCopy, faces: number[] | null, ranges: { start: number; count: number }[]): void {
  const idx = d.index.slice();
  for (const f of faces ?? []) {
    const r = ranges[f];
    if (!r) continue;
    for (let t = r.start / 3; t < (r.start + r.count) / 3; t++) {
      const k = d.at[t];
      if (k < 0) continue;
      idx[k * 3 + 1] = idx[k * 3];
      idx[k * 3 + 2] = idx[k * 3];
    }
  }
  d.mesh.geometry.setIndex(new THREE.BufferAttribute(idx, 1));
}
