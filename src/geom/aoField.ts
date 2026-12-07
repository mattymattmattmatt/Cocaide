// Soft shading for VR, worked out once from the model rather than every frame from the screen (a headset draws two
// eyes at high resolution and has no time for a screen pass): a distance field. A grid over the model's box holds, for
// each cell, how far its centre is from the nearest surface. A pixel's surface steps out along its normal a few
// times; where the field says something is nearer than the step (a wall beside the floor, a sofa's seat under its
// back, the underside of a table), light is blocked, the more and the nearer, the darker. Open floor and a wall's
// middle step out into empty space and stay as lit as they were. The model's materials read the field per pixel (a
// 3D texture, src/ui/vr/vrAo.ts); the ground under the model is a plane added there exactly.
//
// The field: points spread over every triangle (closer than half a cell) seed the cells they fall in (each cell
// keeps the point nearest its centre), and two sweeps through the grid hand each cell its neighbours' nearest point
// where it is nearer (a vector distance transform): distances to real points on the surfaces, not to cells, so a wall
// that doesn't line up with the grid isn't stepped. Pure (no three.js): positions and the index in (the mesh's own
// frame, mm), the field out.

export interface AoField {
  /** Distance to the nearest surface at each cell's centre, as 0–255 of `far`; x fastest, then y, then z. */
  data: Uint8Array;
  dims: [number, number, number];
  /** The grid's corner (the first cell's outer corner) and its cells' size (mm). */
  min: [number, number, number];
  cell: number;
  /** How far the shading reaches (mm), and the distance 255 stands for. */
  radius: number;
  far: number;
}

export interface AoOptions {
  /** How far the shading reaches (mm); default 600 for a building, less for a small part (a sixth of its size). */
  radius?: number;
  /** The most cells (sets the cell size for a big model); default 3 million. */
  maxCells?: number;
}

/** The steps out from a surface (fractions of the reach) and how much each counts. */
export const AO_STEPS: readonly [number, number][] = [
  [0.15, 0.45],
  [0.4, 0.33],
  [1, 0.22],
];
/** How strongly blocked light darkens; and the darkest it gets. */
export const AO_STRENGTH = 0.75;
export const AO_FLOOR = 0.35;

export function buildAoField(pos: ArrayLike<number>, index: ArrayLike<number>, opts: AoOptions = {}): AoField | null {
  const nt = Math.floor(index.length / 3);
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  let any = false;
  for (let t = 0; t < nt; t++) {
    const a = index[t * 3];
    const b = index[t * 3 + 1];
    const c = index[t * 3 + 2];
    if (a === b || b === c || a === c) continue;
    any = true;
    for (const v of [a, b, c])
      for (let k = 0; k < 3; k++) {
        const x = pos[v * 3 + k];
        if (x < lo[k]) lo[k] = x;
        if (x > hi[k]) hi[k] = x;
      }
  }
  if (!any) return null;
  const size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-6);
  const radius = opts.radius ?? Math.min(600, size / 6);
  let cell = radius / 4;
  // The grid: the model's box, out by the reach all round.
  const pad = radius * 1.2;
  const gmin = [lo[0] - pad, lo[1] - pad, lo[2] - pad];
  const gmax = [hi[0] + pad, hi[1] + pad, hi[2] + pad];
  const maxCells = opts.maxCells ?? 3_000_000;
  const count = (c: number) => Math.ceil((gmax[0] - gmin[0]) / c) * Math.ceil((gmax[1] - gmin[1]) / c) * Math.ceil((gmax[2] - gmin[2]) / c);
  while (count(cell) > maxCells) cell *= 1.08;
  const nx = Math.ceil((gmax[0] - gmin[0]) / cell);
  const ny = Math.ceil((gmax[1] - gmin[1]) / cell);
  const nz = Math.ceil((gmax[2] - gmin[2]) / cell);
  const N = nx * ny * nz;
  const far = radius * 1.05;
  // Each cell's nearest surface point (NaN: none yet) and the squared distance to it.
  const seed = new Float32Array(N * 3).fill(NaN);
  const d2 = new Float32Array(N).fill(Infinity);
  const centre = (q: number, out: number[]) => {
    const x = q % nx;
    const y = Math.floor(q / nx) % ny;
    const z = Math.floor(q / (nx * ny));
    out[0] = gmin[0] + (x + 0.5) * cell;
    out[1] = gmin[1] + (y + 0.5) * cell;
    out[2] = gmin[2] + (z + 0.5) * cell;
  };
  const c0 = [0, 0, 0];
  const offer = (px: number, py: number, pz: number) => {
    const x = Math.floor((px - gmin[0]) / cell);
    const y = Math.floor((py - gmin[1]) / cell);
    const z = Math.floor((pz - gmin[2]) / cell);
    if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) return;
    const q = (z * ny + y) * nx + x;
    centre(q, c0);
    const e = (px - c0[0]) ** 2 + (py - c0[1]) ** 2 + (pz - c0[2]) ** 2;
    if (e < d2[q]) {
      d2[q] = e;
      seed[q * 3] = px;
      seed[q * 3 + 1] = py;
      seed[q * 3 + 2] = pz;
    }
  };
  // Points over each triangle, closer together than half a cell.
  const step = cell * 0.45;
  for (let t = 0; t < nt; t++) {
    const a = index[t * 3];
    const b = index[t * 3 + 1];
    const c = index[t * 3 + 2];
    if (a === b || b === c || a === c) continue;
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
    const bx = pos[b * 3], by = pos[b * 3 + 1], bz = pos[b * 3 + 2];
    const cx = pos[c * 3], cy = pos[c * 3 + 1], cz = pos[c * 3 + 2];
    const longest = Math.max(Math.hypot(bx - ax, by - ay, bz - az), Math.hypot(cx - bx, cy - by, cz - bz), Math.hypot(ax - cx, ay - cy, az - cz));
    const m = Math.max(1, Math.ceil(longest / step));
    for (let i = 0; i <= m; i++)
      for (let j = 0; j <= m - i; j++) {
        const u = i / m;
        const v = j / m;
        const w = 1 - u - v;
        offer(u * ax + v * bx + w * cx, u * ay + v * by + w * cy, u * az + v * bz + w * cz);
      }
  }
  // Two sweeps: forward, each cell offered the nearest points of the neighbours already passed; then backward.
  const fwd: number[] = [];
  for (let dz = -1; dz <= 1; dz++)
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const o = (dz * ny + dy) * nx + dx;
        if (o < 0) fwd.push(dx, dy, dz);
      }
  const sweep = (dir: 1 | -1) => {
    const c = [0, 0, 0];
    for (let z = dir > 0 ? 0 : nz - 1; dir > 0 ? z < nz : z >= 0; z += dir)
      for (let y = dir > 0 ? 0 : ny - 1; dir > 0 ? y < ny : y >= 0; y += dir)
        for (let x = dir > 0 ? 0 : nx - 1; dir > 0 ? x < nx : x >= 0; x += dir) {
          const q = (z * ny + y) * nx + x;
          c[0] = gmin[0] + (x + 0.5) * cell;
          c[1] = gmin[1] + (y + 0.5) * cell;
          c[2] = gmin[2] + (z + 0.5) * cell;
          let best = d2[q];
          for (let k = 0; k < fwd.length; k += 3) {
            const X = x + fwd[k] * dir;
            const Y = y + fwd[k + 1] * dir;
            const Z = z + fwd[k + 2] * dir;
            if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue;
            const r = (Z * ny + Y) * nx + X;
            const sx = seed[r * 3];
            if (sx !== sx) continue;
            const sy = seed[r * 3 + 1];
            const sz = seed[r * 3 + 2];
            const e = (sx - c[0]) ** 2 + (sy - c[1]) ** 2 + (sz - c[2]) ** 2;
            if (e < best) {
              best = e;
              d2[q] = e;
              seed[q * 3] = sx;
              seed[q * 3 + 1] = sy;
              seed[q * 3 + 2] = sz;
            }
          }
        }
  };
  sweep(1);
  sweep(-1);
  sweep(1);
  const data = new Uint8Array(N);
  for (let q = 0; q < N; q++) data[q] = Math.round(Math.min(1, Math.sqrt(d2[q]) / far) * 255);
  return { data, dims: [nx, ny, nz], min: [gmin[0], gmin[1], gmin[2]], cell, radius, far };
}

/** The field's distance at a point (mm; trilinear, as the texture reads it), `far` outside the grid. */
export function aoDistance(f: AoField, p: readonly number[]): number {
  const q = [0, 1, 2].map((k) => (p[k] - f.min[k]) / f.cell - 0.5);
  if (q.some((x, k) => x < -0.5 || x > f.dims[k] - 0.5)) return f.far;
  const i = q.map((x, k) => Math.max(0, Math.min(f.dims[k] - 1.0001, x)));
  const b = i.map(Math.floor);
  const t = i.map((x, k) => x - b[k]);
  let v = 0;
  for (let dz = 0; dz < 2; dz++)
    for (let dy = 0; dy < 2; dy++)
      for (let dx = 0; dx < 2; dx++) {
        const w = (dx ? t[0] : 1 - t[0]) * (dy ? t[1] : 1 - t[1]) * (dz ? t[2] : 1 - t[2]);
        const x = Math.min(f.dims[0] - 1, b[0] + dx);
        const y = Math.min(f.dims[1] - 1, b[1] + dy);
        const z = Math.min(f.dims[2] - 1, b[2] + dz);
        v += w * f.data[(z * f.dims[1] + y) * f.dims[0] + x];
      }
  return (v / 255) * f.far;
}

/**
 * How much light reaches a surface at `p` facing `n` (unit), AO_FLOOR–1, the ground a plane at height `ground` (or
 * none): what the materials work out per pixel (src/ui/vr/vrAo.ts mirrors it in GLSL).
 */
export function aoAt(f: AoField, p: readonly number[], n: readonly number[], ground: number | null = null): number {
  let e = 0;
  for (const [s, w] of AO_STEPS) {
    const h = s * f.radius;
    const q = [p[0] + n[0] * h, p[1] + n[1] * h, p[2] + n[2] * h];
    let d = aoDistance(f, q);
    if (ground !== null) d = Math.min(d, Math.max(0, q[2] - ground));
    e += w * Math.max(0, Math.min(1, (h - d) / h));
  }
  return Math.max(AO_FLOOR, 1 - AO_STRENGTH * e);
}
