// The app's icons: one simple line drawing per action, on a 24-unit grid,
// drawn in the text colour so they follow the theme. Each is a picture of what
// the tool does to the part (an arrow out of a block extrudes it), not a logo.
// Icons sit beside a label or carry an aria-label: never on their own.

import type { ReactNode } from "react";

const dash = { strokeDasharray: "2.2 2.6" };
/** A face shaded on the view cube. */
const face = { fill: "currentColor", fillOpacity: 0.28, stroke: "none" } as const;

const CUBE = "M12 3l8 4.5v9L12 21l-8-4.5v-9z M12 12l8-4.5 M12 12v9 M12 12 4 7.5";

const ICONS = {
  // history
  undo: <path d="M9 14 4 9l5-5 M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />,
  redo: <path d="m15 14 5-5-5-5 M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />,
  // file
  new: <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5 M12 11v6 M9 14h6" />,
  open: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  save: <path d="M12 4v11 M7 10l5 5 5-5 M5 20h14" />,
  lock: <path d="M7 11V8a5 5 0 0 1 10 0v3 M5 11h14v10H5z M12 15v2.5" />,
  share: <path d="M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M18 22a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M8.6 13.5l6.8 4 M15.4 6.5l-6.8 4" />,
  export: <path d="M12 15V3 M7 8l5-5 5 5 M5 14v5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5" />,
  examples: <path d="M4 5h6v6H4z M14 5h6v6h-6z M4 15h6v4H4z M14 15h6v4h-6z" />,
  settings: (
    <>
      <path d="M4 7h10 M18 7h2 M4 17h4 M12 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </>
  ),
  ask: <path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4.2A8 8 0 1 1 20 12z M9 11h.01 M12 11h.01 M15 11h.01" />,
  // modes
  model: <path d={CUBE} />,
  drawing: <path d="M3 5h18v14H3z M13 14h8 M13 14v5 M6 8h5v4H6z" />,
  assembly: <path d="M3 9l5-3 5 3v6l-5 3-5-3z M3 9l5 3 5-3 M8 12v6 M13 11l4-2.5 4 2.5v6l-4 2.5-3-1.8 M17 13.5v6" />,
  mate: <path d="M4 7h7v10H4z M13 7h7v10h-7z M11 12h2 M8 4v3 M16 4v3" />,
  // sketch and features
  sketch: <path d="M15.5 4.5l4 4L9 19H5v-4z M13.5 6.5l4 4" />,
  sketch3d: <path d="M4 19l6-4V6l9 4.5 M10 15l9-4.5 M4 19h2.5 M4 19v-2.5 M2.6 20.4l2.8-2.8" />,
  extrude: <path d="M6 13h12v7H6z M12 10V3 M9 6l3-3 3 3" />,
  cut: <path d="M4 12h5v3h6v-3h5v8H4z M12 3v7 M9 7l3 3 3-3" />,
  hole: (
    <>
      <circle cx="12" cy="12" r="5.5" />
      <path d="M12 2.5v4 M12 17.5v4 M2.5 12h4 M17.5 12h4" />
    </>
  ),
  fillet: <path d="M4 20V4h5a11 11 0 0 1 11 11v5z" fill="currentColor" fillOpacity={0.14} />,
  chamfer: <path d="M4 20V4h6l10 10v6z" fill="currentColor" fillOpacity={0.14} />,
  pattern: <path d="M3 6h5v5H3z M9.5 6h5v5h-5z M16 6h5v5h-5z M3 17h17 M17 14.5l3 2.5-3 2.5" />,
  linearPattern: <path d="M3 6h5v5H3z M9.5 6h5v5h-5z M16 6h5v5h-5z M3 17h17 M17 14.5l3 2.5-3 2.5" />,
  circularPattern: (
    <>
      <circle cx="12" cy="12" r="7" style={dash} />
      <circle cx="12" cy="5" r="2" fill="currentColor" />
      <circle cx="18.1" cy="15.5" r="2" fill="currentColor" />
      <circle cx="5.9" cy="15.5" r="2" fill="currentColor" />
    </>
  ),
  mirror: (
    <>
      <path d="M12 3v18" style={dash} />
      <path d="M9 7 4 17h5z" fill="currentColor" fillOpacity={0.28} />
      <path d="M15 7l5 10h-5z" />
    </>
  ),
  // bodies
  combine: (
    <>
      <circle cx="9" cy="12" r="5.5" />
      <circle cx="15" cy="12" r="5.5" />
    </>
  ),
  split: <path d="M3 7h18v10H3z M13.5 3l-3 18" />,
  move: <path d="M12 3v18 M3 12h18 M9 6l3-3 3 3 M9 18l3 3 3-3 M6 9l-3 3 3 3 M18 9l3 3-3 3" />,
  deleteBody: <path d="M4 7h16 M10 11v6 M14 11v6 M6 7l1 13h10l1-13 M9 7V4h6v3" />,
  trash: <path d="M4 7h16 M10 11v6 M14 11v6 M6 7l1 13h10l1-13 M9 7V4h6v3" />,
  joint: <path d="M4 20V9l5-5h11 M9 20v-8.5L11.5 9H20 M4 9l5 2.5" />,
  endCap: <path d="M3 8h13v8H3z M19 5v14" />,
  gusset: <path d="M4 4v16h16 M4 9l11 11" />,
  member: <path d="M6 4h12 M6 20h12 M12 4v16 M6 4v2.5 M18 4v2.5 M6 20v-2.5 M18 20v-2.5" />,
  // views
  iso: <path d={CUBE} />,
  top: (
    <>
      <path d="M12 3l8 4.5-8 4.5-8-4.5z" {...face} />
      <path d={CUBE} />
    </>
  ),
  front: (
    <>
      <path d="M4 7.5 12 12v9l-8-4.5z" {...face} />
      <path d={CUBE} />
    </>
  ),
  right: (
    <>
      <path d="M20 7.5 12 12v9l8-4.5z" {...face} />
      <path d={CUBE} />
    </>
  ),
  fit: <path d="M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5" />,
  // sketcher
  select: <path d="M6 3l13 7-5.5 1.8L11.5 18z" />,
  line: (
    <>
      <path d="M6 18 18 6" />
      <circle cx="5" cy="19" r="1.6" />
      <circle cx="19" cy="5" r="1.6" />
    </>
  ),
  rect: <path d="M4 6h16v12H4z" />,
  circle: <circle cx="12" cy="12" r="8" />,
  arc: (
    <>
      <path d="M5 17a8 8 0 0 1 14 0" />
      <circle cx="12" cy="17" r="1" fill="currentColor" />
    </>
  ),
  slot: <rect x="3" y="8" width="18" height="8" rx="4" />,
  construction: <path d="M5 19 19 5" style={dash} />,
  grid: <path d="M4 4h16v16H4z M4 10h16 M4 15h16 M10 4v16 M15 4v16" />,
  // drawing
  dimension: <path d="M4 7v10 M20 7v10 M4 12h16 M7 9.5 4 12l3 2.5 M17 9.5l3 2.5-3 2.5" />,
  balloon: (
    <>
      <circle cx="15" cy="9" r="6" />
      <path d="M10.8 13.2 4 20 M15 6.5v5 M13.6 7.6 15 6.5" />
    </>
  ),
  note: <path d="M5 5h14v10H10l-5 4z" />,
  view: <path d="M3 5h18v14H3z M8 9h8v6H8z" />,
  // small
  plus: <path d="M12 5v14 M5 12h14" />,
  x: <path d="M6 6l12 12 M18 6 6 18" />,
  up: <path d="m6 15 6-6 6 6" />,
  down: <path d="m6 9 6 6 6-6" />,
  chevron: <path d="m9 6 6 6-6 6" />,
  more: (
    <>
      <circle cx="5" cy="12" r="1.4" fill="currentColor" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" />
      <circle cx="19" cy="12" r="1.4" fill="currentColor" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  eyeOff: <path d="M2.5 12S6 5.5 12 5.5c1.8 0 3.4.6 4.7 1.4 M21.5 12s-1.1 2-3.2 3.8 M12 18.5c-6 0-9.5-6.5-9.5-6.5 M9.9 9.9a3 3 0 0 0 4.2 4.2 M4 4l16 16" />,
  suppress: <path d="M2.5 12S6 5.5 12 5.5c1.8 0 3.4.6 4.7 1.4 M21.5 12s-1.1 2-3.2 3.8 M12 18.5c-6 0-9.5-6.5-9.5-6.5 M9.9 9.9a3 3 0 0 0 4.2 4.2 M4 4l16 16" />,
  check: <path d="M5 12.5l4.5 4.5L19 7" />,
  alert: <path d="M12 4 2.5 20h19z M12 10v4 M12 17h.01" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5 M12 8h.01" />
    </>
  ),
  ruler: <path d="M3 15 15 3l6 6L9 21z M7 11l2 2 M10 8l2 2 M13 5l2 2" />,
  // sketch relations and dimensions, drawn as CAD users expect
  smartDimension: <path d="M4 7v10 M20 7v10 M4 12h16 M7.5 9 4.5 12l3 3 M16.5 9l3 3-3 3" />,
  horizontal: <path d="M4 12h16 M4 9v6 M20 9v6" />,
  vertical: <path d="M12 4v16 M9 4h6 M9 20h6" />,
  coincident: (
    <>
      <circle cx="12" cy="12" r="7" />
      <circle cx="12" cy="12" r="2.5" fill="currentColor" />
    </>
  ),
  pointOn: (
    <>
      <path d="M3 18 21 6" />
      <circle cx="12" cy="12" r="2.6" fill="currentColor" />
    </>
  ),
  midpoint: (
    <>
      <path d="M3 12h18 M3 9v6 M21 9v6" />
      <circle cx="12" cy="12" r="2.6" fill="currentColor" />
    </>
  ),
  parallel: <path d="M4 17 14 5 M10 19 20 7" />,
  perpendicular: <path d="M4 20h16 M9 20V4 M9 15h5v5" />,
  collinear: <path d="M2 18 9.5 13.5 M14.5 10.5 22 6" />,
  tangent: (
    <>
      <circle cx="12" cy="14" r="6" />
      <path d="M3 8h18" />
    </>
  ),
  concentric: (
    <>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="3.5" />
    </>
  ),
  equal: <path d="M5 9h14 M5 15h14" />,
  symmetric: (
    <>
      <path d="M12 3v18" style={dash} />
      <circle cx="6" cy="12" r="2.4" fill="currentColor" />
      <circle cx="18" cy="12" r="2.4" fill="currentColor" />
    </>
  ),
  fix: <path d="M12 3v10 M5 13h14 M7 16.5l2-3.5 M11 16.5l2-3.5 M15 16.5l2-3.5 M7 16.5h10" />,
  angle: <path d="M4 19h16 M4 19 15 6 M10.5 19a6.5 6.5 0 0 0-2.3-5" />,
  diameter: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M6.3 17.7 17.7 6.3" />
    </>
  ),
  radius: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 12l5.7-5.7" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
    </>
  ),
  // Phase O model tools: a profile turned about an axis, swept along a path, lofted between two; a part hollowed, tapered, ribbed, scaled
  revolve: (
    <>
      <path d="M10 2.5v19" style={{ strokeDasharray: "5 2.2 1 2.2" }} />
      <path d="M10 11h8v9h-8z" fill="currentColor" fillOpacity={0.28} />
      <path d="M13.5 8.2A7 2.5 0 1 0 6.5 8.2 M4.7 6.3l1.8 1.9-2.4 1" />
    </>
  ),
  sweep: (
    <>
      <path d="M2 19C2 11 8 4 19 4 M7 19c0-5.5 4-10 12-10" />
      <ellipse cx="4.5" cy="19" rx="2.5" ry="1.1" fill="currentColor" fillOpacity={0.28} />
      <ellipse cx="19" cy="6.5" rx="1.1" ry="2.5" />
    </>
  ),
  loft: (
    <>
      <path d="M3 17l9-3 9 3-9 3z" fill="currentColor" fillOpacity={0.14} />
      <ellipse cx="12" cy="6" rx="4" ry="1.6" />
      <path d="M3 17 8 6 M21 17 16 6" />
    </>
  ),
  shell: <path d="M4 5v15h16V5h-3v12H7V5z" fill="currentColor" fillOpacity={0.14} />,
  draft: (
    <>
      <path d="M6 20 8.5 5h7L18 20z" fill="currentColor" fillOpacity={0.14} />
      <path d="M15.5 5v15" style={dash} />
      <path d="M3 20h18" />
    </>
  ),
  rib: (
    <>
      <path d="M3 16h18v4H3z" fill="currentColor" fillOpacity={0.14} />
      <path d="M10.5 16V4h3v12" fill="currentColor" fillOpacity={0.32} />
    </>
  ),
  scaleBody: (
    <>
      <path d="M4 20v-7h7v7z" fill="currentColor" fillOpacity={0.28} />
      <path d="M4 20V4h16v16z" style={dash} />
      <path d="M13 11l6-6 M14.5 5H19v4.5" />
    </>
  ),
  // Phase O reference geometry: a plane, an axis through a cylinder, a point; and the evaluate tools
  plane: <path d="M2.5 17 7 7h14.5L17 17z" fill="currentColor" fillOpacity={0.14} />,
  axis: (
    <>
      <ellipse cx="12" cy="7" rx="5" ry="2" />
      <path d="M7 7v10a5 2 0 0 0 10 0V7" />
      <path d="M12 1.5v21" style={{ strokeDasharray: "5 2.2 1 2.2" }} />
    </>
  ),
  datumPoint: (
    <>
      <path d="M12 4.5v15 M5.5 8.25l13 7.5 M5.5 15.75l13-7.5" />
      <circle cx="12" cy="12" r="1.8" fill="currentColor" />
    </>
  ),
  measure: <path d="M4 6h16 M6.5 3.5 4 6l2.5 2.5 M17.5 3.5 20 6l-2.5 2.5 M3 11h18v8H3z M7 11v3 M11 11v4.5 M15 11v3 M19 11v3" />,
  section: (
    <>
      <path d="M8 5.25l8 4.5v9l-8-4.5z" fill="currentColor" fillOpacity={0.28} />
      <path d="M8 5.25 12 3l8 4.5v9l-4 2.25 M16 9.75l4-2.25" />
      <path d="M8 5.25 4 7.5v9l8 4.5 4-2.25 M4 7.5l8 4.5 4-2.25 M12 12v9" style={dash} />
    </>
  ),
  sketchPattern: (
    <>
      <path d="M5 18 11 7l8 9" style={dash} />
      <path d="M3.5 16.5h3v3h-3z M9.5 5.5h3v3h-3z M17.5 14.5h3v3h-3z" fill="currentColor" fillOpacity={0.28} />
    </>
  ),
  // Phase O sketch tools: lines, rectangles, polygons, arcs, circles, slots and curves
  centerline: <path d="M4 20 20 4" style={{ strokeDasharray: "6 2.6 1.2 2.6" }} />,
  point: (
    <>
      <path d="M12 3v5 M12 16v5 M3 12h5 M16 12h5" />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" />
    </>
  ),
  rectCenter: (
    <>
      <path d="M4 6h16v12H4z" />
      <path d="M4 6l16 12 M20 6 4 18" style={dash} />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" />
    </>
  ),
  rect3: (
    <>
      <path d="M3.5 13.5 13.5 3.5l7 7-10 10z" />
      <circle cx="3.5" cy="13.5" r="1.5" fill="currentColor" />
      <circle cx="13.5" cy="3.5" r="1.5" fill="currentColor" />
      <circle cx="20.5" cy="10.5" r="1.5" fill="currentColor" />
    </>
  ),
  parallelogram: <path d="M8 6h13l-5 12H3z" />,
  polygon: (
    <>
      <path d="M7.5 4.2h9l4.5 7.8-4.5 7.8h-9L3 12z" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" />
    </>
  ),
  arc3: (
    <>
      <path d="M4 16a8 8 0 0 1 16 0" />
      <circle cx="4" cy="16" r="1.5" fill="currentColor" />
      <circle cx="12" cy="8" r="1.5" fill="currentColor" />
      <circle cx="20" cy="16" r="1.5" fill="currentColor" />
    </>
  ),
  tangentArc: (
    <>
      <path d="M3 19h7a8 8 0 0 0 8-8" />
      <circle cx="10" cy="19" r="1.5" fill="currentColor" />
      <circle cx="18" cy="11" r="1.5" fill="currentColor" />
    </>
  ),
  circle3: (
    <>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="4" r="1.5" fill="currentColor" />
      <circle cx="5.07" cy="16" r="1.5" fill="currentColor" />
      <circle cx="18.93" cy="16" r="1.5" fill="currentColor" />
    </>
  ),
  slotCenter: (
    <>
      <rect x="3" y="7.5" width="18" height="9" rx="4.5" />
      <path d="M7.5 12h9" style={dash} />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" />
    </>
  ),
  ellipse: (
    <>
      <ellipse cx="12" cy="12" rx="9" ry="5.5" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" />
    </>
  ),
  spline: (
    <>
      <path d="M3 18c3-9 6-12 9-6s6 3 9-6" />
      <circle cx="3" cy="18" r="1.5" fill="currentColor" />
      <circle cx="21" cy="6" r="1.5" fill="currentColor" />
    </>
  ),
  // Phase O sketch edit tools: trim, extend, split, fillet, chamfer, offset, mirror, patterns, move, rotate, scale, copy, convert
  trim: (
    <>
      <path d="M15 3v18 M3 12h12" />
      <path d="M15 12h6" style={dash} />
      <path d="M17 6.5l3 3 M20 6.5l-3 3" />
    </>
  ),
  extend: (
    <>
      <path d="M20 4v16 M3 12h8" />
      <path d="M11 12h6" style={dash} />
      <path d="M15 9.5l2.5 2.5-2.5 2.5" />
    </>
  ),
  splitEntity: (
    <>
      <path d="M3 12h6.4 M14.6 12H21" />
      <circle cx="12" cy="12" r="2.6" />
    </>
  ),
  sketchFillet: (
    <>
      <path d="M4 20v-9a7 7 0 0 1 7-7h9" />
      <path d="M4 11V4h7" style={dash} />
    </>
  ),
  sketchChamfer: (
    <>
      <path d="M4 20v-9l7-7h9" />
      <path d="M4 11V4h7" style={dash} />
    </>
  ),
  offset: <path d="M3 21V10a7 7 0 0 1 7-7h11 M8 21v-9.5A3.5 3.5 0 0 1 11.5 8H21" />,
  mirrorEntities: (
    <>
      <path d="M12 3v18" style={{ strokeDasharray: "5 2.2 1 2.2" }} />
      <path d="M9 5 4 12l5 7 M15 5l5 7-5 7" />
    </>
  ),
  linearSketchPattern: (
    <>
      <circle cx="5" cy="9" r="2.5" />
      <circle cx="12" cy="9" r="2.5" />
      <circle cx="19" cy="9" r="2.5" />
      <path d="M3 17h17 M17 14.5l3 2.5-3 2.5" />
    </>
  ),
  circularSketchPattern: (
    <>
      <circle cx="12" cy="12" r="7" style={dash} />
      <circle cx="12" cy="5" r="2.2" />
      <circle cx="18.1" cy="15.5" r="2.2" />
      <circle cx="5.9" cy="15.5" r="2.2" />
    </>
  ),
  moveEntities: (
    <>
      <path d="M3 14h7v7H3z" style={dash} />
      <path d="M14 3h7v7h-7z" />
      <path d="M8 16l5.5-5.5 M9.5 10.5h4v4" />
    </>
  ),
  rotateEntities: (
    <>
      <path d="M4 19h16" style={dash} />
      <path d="M4 19l7.1-7.1 M17 19a13 13 0 0 0-3.8-9.2 M16.1 10.3l-2.9-.5.5 2.9" />
      <circle cx="4" cy="19" r="1.5" fill="currentColor" />
    </>
  ),
  scaleEntities: (
    <>
      <path d="M3 21l4-7 4 7z" fill="currentColor" fillOpacity={0.28} />
      <path d="M3 21l8.5-15L20 21z" style={dash} />
      <path d="M13 13l7-7 M15.5 6H20v4.5" />
    </>
  ),
  copyEntities: <path d="M8 8h12v12H8z M4 16V5a1 1 0 0 1 1-1h11" />,
  convertEntities: (
    <>
      <path d="M4 3v6c3-4 13-4 16 0V3z" fill="currentColor" fillOpacity={0.14} />
      <path d="M12 9.5v4 M10 11.5l2 2 2-2" />
      <path d="M4 19c3-4 13-4 16 0" />
      <circle cx="4" cy="19" r="1.5" fill="currentColor" />
      <circle cx="20" cy="19" r="1.5" fill="currentColor" />
    </>
  ),
  fullyDefine: (
    <>
      <path d="M3 9h11v11H3z M3 5h11 M3 3.5v3 M14 3.5v3" />
      <path d="M15.5 15l2.5 2.5 4.5-5" />
    </>
  ),
  // Phase O view: display styles and zoom to the selection
  displayStyle: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 3.5a8.5 8.5 0 0 1 0 17a5 8.5 0 0 0 0-17z" fill="currentColor" fillOpacity={0.28} />
    </>
  ),
  wireframe: <path d="M4 8h12v12H4z M8 4h12v12H8z M4 8l4-4 M16 8l4-4 M4 20l4-4 M16 20l4-4" />,
  hiddenLines: (
    <>
      <path d="M4 8h12v12H4z M4 8l4-4h12v12l-4 4 M16 8l4-4" />
      <path d="M8 4v12h12 M4 20l4-4" style={dash} />
    </>
  ),
  shadedEdges: (
    <>
      <path d="M12 3l8 4.5-8 4.5-8-4.5z" {...face} fillOpacity={0.14} />
      <path d="M4 7.5 12 12v9l-8-4.5z" {...face} fillOpacity={0.34} />
      <path d="M20 7.5 12 12v9l8-4.5z" {...face} fillOpacity={0.22} />
      <path d={CUBE} />
    </>
  ),
  zoomSelection: (
    <>
      <path d="M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5" />
      <path d="M9 9h6v6H9z" fill="currentColor" fillOpacity={0.28} />
    </>
  ),
  // Phase O wave 1: the sketch tools' own (a line drawn out both ways from its middle)
  midpointLine: (
    <>
      <path d="M4 20 20 4 M3.5 15.5l5 5 M15.5 3.5l5 5" />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" />
    </>
  ),
  // Phase O wave 2: a revolved cut (the profile, dashed, turned about the axis takes material away)
  revolveCut: (
    <>
      <path d="M10 2.5v19" style={{ strokeDasharray: "5 2.2 1 2.2" }} />
      <path d="M10 11h8v9h-8z" style={dash} />
      <path d="M13.5 8.2A7 2.5 0 1 0 6.5 8.2 M4.7 6.3l1.8 1.9-2.4 1" />
      <path d="M2.5 15.5h5" />
    </>
  ),
  // Phase O wave 3: explode a rectangle or slot entity into lines and arcs; check the sketch for a feature
  explodeEntity: (
    <>
      <path d="M4 4h6 M4 4v6 M20 4h-6 M20 4v6 M4 20h6 M4 20v-6 M20 20h-6 M20 20v-6" />
      <path d="M12 9v6 M9 12h6" style={dash} />
    </>
  ),
  checkSketch: (
    <>
      <path d="M4 6h9l4 4v9H4z" fill="currentColor" fillOpacity={0.14} />
      <path d="M13.5 15.5l2.5 2.5 5-5.5" />
    </>
  ),
  // Phase O wave 4: a swept cut (the path's groove, dashed), a lofted cut, a helix (a spring's coils)
  sweepCut: (
    <>
      <path d="M2 19C2 11 8 4 19 4 M7 19c0-5.5 4-10 12-10" style={dash} />
      <ellipse cx="4.5" cy="19" rx="2.5" ry="1.1" />
      <path d="M14 13.5h6" />
    </>
  ),
  loftCut: (
    <>
      <path d="M3 17l9-3 9 3-9 3z" style={dash} />
      <ellipse cx="12" cy="6" rx="4" ry="1.6" />
      <path d="M3 17 8 6 M21 17 16 6" style={dash} />
      <path d="M15.5 21h6" />
    </>
  ),
  helix: (
    <>
      <path d="M12 2v20" style={{ strokeDasharray: "5 2.2 1 2.2" }} />
      <path d="M5 19c0-2 14-1 14-3S5 14 5 12s14-1 14-3S5 7 5 5" />
    </>
  ),
  // Wave 4B: dimensions, relations and sketch status
  arcLength: (
    <>
      <path d="M5 17a9 9 0 0 1 14 0" />
      <path d="M3.5 12.5a11 11 0 0 1 17 0" strokeDasharray="2 2" />
      <path d="M3 14l1 -2.5 2.2 1.4 M21 14l-1 -2.5 -2.2 1.4" />
    </>
  ),
  coradial: (
    <>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="8" strokeDasharray="2.5 2.5" transform="rotate(20 12 12)" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
    </>
  ),
  intersection: (
    <>
      <path d="M4 5l16 14 M4 19L20 5" />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" />
    </>
  ),
  drivenDimension: (
    <>
      <path d="M7 6a8 8 0 0 0 0 12 M17 6a8 8 0 0 1 0 12" />
      <path d="M10 12h4" />
    </>
  ),
  relationsList: (
    <>
      <path d="M9 6h11 M9 12h11 M9 18h11" />
      <path d="M4 5h2v2H4z M4 11h2v2H4z M4 17h2v2H4z" />
    </>
  ),
  diagnose: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="M15 15l5 5 M10.5 7.5v3.5 M10.5 13.2v.3" />
    </>
  ),
  // Hole Wizard types, each a section through the hole
  holeSimple: <path d="M3 6h6.5v13H3z M14.5 6H21v13h-6.5z" fill="currentColor" fillOpacity={0.2} />,
  holeCounterbore: <path d="M3 6h4v4h2.5v9H3z M21 6h-4v4h-2.5v9H21z" fill="currentColor" fillOpacity={0.2} />,
  holeCountersink: <path d="M3 6h3.5l3 4v9H3z M21 6h-3.5l-3 4v9H21z" fill="currentColor" fillOpacity={0.2} />,
  holeTapped: (
    <>
      <path d="M3 6h6.5v13H3z M14.5 6H21v13h-6.5z" fill="currentColor" fillOpacity={0.2} />
      <path d="M9.5 8.5l5 1.5 M9.5 11.5l5 1.5 M9.5 14.5l5 1.5" strokeWidth={1.2} />
    </>
  ),
  // Phase O wave 5: evaluate and view (mass properties, rollback, display styles, selection filters, palette)
  massProperties: (
    <>
      <path d="M7 8h10l3 12H4z" />
      <circle cx="12" cy="5.5" r="2.5" />
      <path d="M9 15.5h6 M12 12.5v6" />
    </>
  ),
  centreOfMass: (
    <>
      <circle cx="12" cy="12" r="7" />
      <path d="M12 5a7 7 0 0 1 7 7h-7z M12 19a7 7 0 0 1-7-7h7z" fill="currentColor" fillOpacity={0.5} />
    </>
  ),
  rollback: (
    <>
      <path d="M5 5h9 M5 9h9" />
      <path d="M3 13h18" strokeWidth={2.6} />
      <path d="M5 17h9 M5 21h9" style={dash} />
    </>
  ),
  shaded: (
    <>
      <path d="M12 3l8 4.5-8 4.5-8-4.5z" {...face} fillOpacity={0.14} />
      <path d="M4 7.5 12 12v9l-8-4.5z" {...face} fillOpacity={0.34} />
      <path d="M20 7.5 12 12v9l8-4.5z" {...face} fillOpacity={0.22} />
    </>
  ),
  hiddenLinesVisible: (
    <>
      <path d="M4 8h12v12H4z M4 8l4-4h12v12l-4 4 M16 8l4-4" />
      <path d="M8 4v12h12 M4 20l4-4" strokeOpacity={0.55} style={{ strokeDasharray: "1.4 1.8" }} />
    </>
  ),
  perspective: <path d="M3 6l6 3v6l-6 3z M9 9h12 M9 15h12 M21 9v6 M3 6l18 3 M3 18l18-3" />,
  orthographic: <path d="M4 7h10v10H4z M14 7h6v10h-6z M4 7l3-3h13v3 M20 4v3" />,
  previousView: (
    <>
      <path d="M9 7 4 12l5 5 M4 12h9" />
      <path d="M15 6h5v12h-5" style={dash} />
    </>
  ),
  filterFaces: <path d="M5 8l7-4 7 4-7 4z" fill="currentColor" fillOpacity={0.35} />,
  filterEdges: <path d="M4 18 20 6" strokeWidth={2.6} />,
  filterVertices: (
    <>
      <path d="M4 18 12 6l8 12" strokeOpacity={0.45} />
      <circle cx="12" cy="6" r="2.6" fill="currentColor" />
    </>
  ),
  popOut: <path d="M14 4h6v6 M20 4l-8 8 M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
  filterBodies: (
    <>
      <path d="M4 8l6-3 6 3v7l-6 3-6-3z" fill="currentColor" fillOpacity={0.3} />
      <path d="M10 11v7 M4 8l6 3 6-3 M14 6l6 3v7l-4 2" strokeOpacity={0.6} />
    </>
  ),
  filterPlanes: <path d="M3 16 8 7h13l-5 9z" fill="currentColor" fillOpacity={0.2} />,
  // An eyedropper: take a colour from the screen.
  eyedropper: <path d="M14.5 5.5l4 4 M13 7l4 4-8.5 8.5H5v-3.5z M16.3 3.7a2 2 0 0 1 2.8 0l1.2 1.2a2 2 0 0 1 0 2.8l-1.8 1.8-4-4z" />,
  // A drop of paint: how something looks (its colour, finish and opacity).
  appearance: (
    <>
      <path d="M12 3.5s-5.8 6.3-5.8 10.6a5.8 5.8 0 0 0 11.6 0C17.8 9.8 12 3.5 12 3.5z" />
      <path d="M9.4 14.6a2.7 2.7 0 0 0 2.4 2.6" strokeOpacity={0.6} />
    </>
  ),
  palette: (
    <>
      <path d="M4 5h16v14H4z" />
      <path d="M7 9l3 3-3 3 M12 15h5" />
    </>
  ),
  copy: (
    <>
      <path d="M9 9h10v11H9z" />
      <path d="M5 15V4h10" />
    </>
  ),
  boxSelect: (
    <>
      <path d="M4 4h16v16H4z" style={dash} />
      <path d="M11 11l7 3-3 1-1 3z" fill="currentColor" fillOpacity={0.4} />
    </>
  ),
  // Phase O wave 6: partial ellipse (an elliptical arc).
  ellipseArc: (
    <>
      <path d="M3 12a9 5.5 0 0 1 18 0" />
      <path d="M21 12a9 5.5 0 0 1-9 5.5" style={dash} />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" />
      <circle cx="3" cy="12" r="1.5" fill="currentColor" />
      <circle cx="21" cy="12" r="1.5" fill="currentColor" />
    </>
  ),
  // Phase P: zoom to area (a box dragged round what to see), the view cube.
  zoomArea: (
    <>
      <path d="M3 13V4h11v4" style={dash} />
      <circle cx="14" cy="14" r="5" />
      <path d="M17.6 17.6 21 21 M11.8 14h4.4 M14 11.8v4.4" />
    </>
  ),
  viewCube: (
    <>
      <path d="M12 12 4 7.5 12 3l8 4.5z" {...face} fillOpacity={0.4} />
      <path d={CUBE} />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" />
    </>
  ),
  // Phase P review: the view bar's quick views, the face looked at filled firmly (the isometric shaded all round) so the four read apart at a glance.
  viewIso: (
    <>
      <path d="M12 3l8 4.5-8 4.5-8-4.5z" {...face} fillOpacity={0.15} />
      <path d="M4 7.5 12 12v9l-8-4.5z" {...face} fillOpacity={0.35} />
      <path d="M20 7.5 12 12v9l8-4.5z" {...face} fillOpacity={0.6} />
      <path d={CUBE} />
    </>
  ),
  viewTop: (
    <>
      <path d="M12 3l8 4.5-8 4.5-8-4.5z" {...face} fillOpacity={0.7} />
      <path d={CUBE} />
    </>
  ),
  viewFront: (
    <>
      <path d="M4 7.5 12 12v9l-8-4.5z" {...face} fillOpacity={0.7} />
      <path d={CUBE} />
    </>
  ),
  viewRight: (
    <>
      <path d="M20 7.5 12 12v9l8-4.5z" {...face} fillOpacity={0.7} />
      <path d={CUBE} />
    </>
  ),
  // files in and out (Phase P): a STEP file in as a body, DXF out and in, plates for cutting, the part's properties
  import: <path d="M12 2v8 M9 7l3 3 3-3 M5 11.5l7 4 7-4 M5 11.5v6.5l7 4 7-4v-6.5" />,
  dxfExport: (
    <>
      <path d="M3 21V11l3-3h7 M3 21h12v-6" />
      <circle cx="8" cy="15.5" r="1.8" />
      <path d="M13 11l8-8 M15 3h6v6" />
    </>
  ),
  dxfInsert: (
    <>
      <path d="M3 21V11l3-3h4 M3 21h12v-4" />
      <circle cx="8" cy="15.5" r="1.8" />
      <path d="M21 3l-7 7 M14 5v5h5" />
    </>
  ),
  plates: (
    <>
      <path d="M6 9V5l2-2h13v10h-3" />
      <path d="M3 21V12l2.5-2.5H18V21z" />
      <circle cx="9" cy="15.5" r="1.8" />
    </>
  ),
  properties: (
    <>
      <path d="M3 12V4h8l10 10-8 8z" />
      <circle cx="7.5" cy="8.5" r="1.5" />
    </>
  ),
  pin: <path d="M9 3h6 M10 3v6l-3 4h10l-3-4V3 M12 13v8" />,
  tangentChain: <path d="M3 17h6a5 5 0 0 0 5-5V8a3 3 0 0 1 3-3h4 M3 17l2-2 M3 17l2 2" />,
  edgeLoop: (
    <>
      <rect x="4" y="6" width="16" height="12" rx="3" />
      <circle cx="4" cy="12" r="1.6" fill="currentColor" />
    </>
  ),
  faceEdges: (
    <>
      <path d="M4 7l8-4 8 4-8 4z" strokeDasharray="0" />
      <path d="M4 7v9l8 5 8-5V7" strokeOpacity="0.45" />
    </>
  ),
  tangentFaces: <path d="M3 18h7a6 6 0 0 0 6-6V4 M3 14h7a2 2 0 0 0 2-2V4" />,
  repeat: <path d="M4 12a8 8 0 0 1 14-5.3 M18 3v4h-4 M20 12a8 8 0 0 1-14 5.3 M6 21v-4h4" />,
  seeThrough: (
    <>
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" {...face} fillOpacity={0.12} />
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z M4 7.5 12 3" />
      <path d="M12 12l8-4.5 M12 12v9 M12 12 4 7.5" style={dash} />
    </>
  ),
  explode: (
    <>
      <path d="M9 9l3-1.7L15 9v3.4l-3 1.7-3-1.7z" {...face} fillOpacity={0.25} />
      <path d="M9 9l3-1.7L15 9v3.4l-3 1.7-3-1.7z" />
      <path d="M12 5.3V2 M17 8l3-1.7 M17 13.5l3 1.7 M12 16v4.5 M7 13.5 4 15.2 M7 8 4 6.3" />
    </>
  ),
  isolate: (
    <>
      <path d="M12 7l5 2.8v5.4L12 18l-5-2.8V9.8z" {...face} fillOpacity={0.25} />
      <path d="M12 7l5 2.8v5.4L12 18l-5-2.8V9.8z" />
      <path d="M3 3h4 M3 3v4 M21 3h-4 M21 3v4 M3 21h4 M3 21v-4 M21 21h-4 M21 21v-4" />
    </>
  ),
  sectionSketch: (
    <>
      <path d="M3 9l9-5 9 5-9 5z" {...face} fillOpacity={0.2} />
      <path d="M3 9l9-5 9 5-9 5z" />
      <path d="M5 13v3l7 4 7-4v-3" />
      <path d="M8.5 11l3.5-2 3.5 2" style={dash} />
    </>
  ),
  coordinateSystem: <path d="M6 18V5 M6 18h13 M6 18l-3.5 3.5 M4 7.5 6 5l2 2.5 M16.5 16l2.5 2-2.5 2" />,
  fillPattern: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" {...face} fillOpacity={0.12} />
      <circle cx="8" cy="8" r="1.6" />
      <circle cx="16" cy="8" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="8" cy="16" r="1.6" />
      <circle cx="16" cy="16" r="1.6" />
    </>
  ),
  curvePattern: (
    <>
      <path d="M3 19c4-9 12-13 18-14" style={dash} />
      <circle cx="5" cy="15.5" r="1.8" />
      <circle cx="11" cy="9.5" r="1.8" />
      <circle cx="18" cy="6" r="1.8" />
    </>
  ),
  tablePattern: (
    <>
      <path d="M3 4h8v16H3z M3 9h8 M3 14h8 M7 4v16" />
      <circle cx="15" cy="7" r="1.6" />
      <circle cx="19" cy="12" r="1.6" />
      <circle cx="15.5" cy="17" r="1.6" />
    </>
  ),
  thread: <path d="M7 3v18 M17 3v18 M7 5l10 2 M7 9l10 2 M7 13l10 2 M7 17l10 2" />,
  cosmeticThread: (
    <>
      <path d="M7 3v18 M17 3v18" />
      <path d="M9 5v14 M15 5v14" style={dash} />
    </>
  ),
  dome: (
    <>
      <path d="M3 18h18v3H3z" {...face} fillOpacity={0.14} />
      <path d="M3 18h18v3H3z M4 18a8 8 0 0 1 16 0" />
    </>
  ),
  sketchText: <path d="M5 5h14 M12 5v14 M9 19h6" />,
  engrave: (
    <>
      <path d="M3 9h18v10H3z" {...face} fillOpacity={0.12} />
      <path d="M3 9h18v10H3z M8 12h8 M12 12v5" />
    </>
  ),
  intersectionCurve: (
    <>
      <path d="M4 15c3-8 13-8 16 0" />
      <path d="M2 11l20 2" style={dash} />
      <circle cx="6.3" cy="11.2" r="1.3" fill="currentColor" />
      <circle cx="17.7" cy="12.3" r="1.3" fill="currentColor" />
    </>
  ),
  // Phase P wave 3A: the history tree, What's wrong, the parameters manager
  folder: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  folderPlus: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M12 10v6 M9 13h6" />,
  paste: <path d="M9 4h6v3H9z M8 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-2 M9 12h6 M9 16h4" />,
  duplicate: <path d="M8 8h12v12H8z M4 16V5a1 1 0 0 1 1-1h11 M14 11v6 M11 14h6" />,
  history: <path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5 M4 4v4.5h4.5 M12 8v4l3 2" />,
  warning: <path d="M12 4 2.5 20h19z M12 10v4 M12 17h.01" strokeWidth={2} />,
  parameters: <path d="M4 18c3 0 3-12 6-12 M5 11h5 M13 9l6 8 M19 9l-6 8" />,
  link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
  moveEnd: <path d="M12 4v12 M7 11l5 5 5-5 M5 20h14" />,
  robust: <path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z M9 12l2 2 4-4" />,
  repick: <path d="M5 5l6 14 2-6 6-2z M17 17l3 3" />,
  chevronLeft: <path d="m15 6-6 6 6 6" />,
  // photos and the phone walkthrough
  camera: (
    <>
      <path d="M4 8h3l1.6-2.5h6.8L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
      <circle cx="12" cy="13" r="3.5" />
    </>
  ),
  photos: (
    <>
      <path d="M7 4h13a1 1 0 0 1 1 1v11 M3 8h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
      <path d="M2 17l5-4.5 4 3.5 2.5-2 4.5 4" />
      <circle cx="13" cy="11.5" r="1" />
    </>
  ),
  walk: (
    <>
      <circle cx="13" cy="4" r="1.8" />
      <path d="M10 21l2.5-6 2.5 2.5V21 M12.5 15l-1-5 M11.5 10l-3.5 2v3 M11.5 10l3-1.5 2.5 3 2 .5 M12.5 15 9 14" />
    </>
  ),
  download: <path d="M12 4v11 M7 10l5 5 5-5 M5 20h14" />,
  compass: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M14.8 9.2 13 13l-3.8 1.8L11 11z" />
    </>
  ),
  phoneMotion: (
    <>
      <path d="M9 4h6a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z M11 17h2" />
      <path d="M4.5 8.5a6 6 0 0 0 0 7 M19.5 8.5a6 6 0 0 1 0 7" />
    </>
  ),
  dragLook: <path d="M12 3v18 M3 12h18 M9 6l3-3 3 3 M9 18l3 3 3-3 M6 9l-3 3 3 3 M18 9l3 3-3 3" />,
  walls: <path d="M3 20h18 M5 20V6h6v14 M13 20V10h6v10 M5 10h6 M5 14h6 M13 14h6" />,
  ghost: <path d="M6 20V10a6 6 0 0 1 12 0v10l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5z M9.5 10.5h.01 M14.5 10.5h.01" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2 M12 20v2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M2 12h2 M20 12h2 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4" />
    </>
  ),
  chevronRight: <path d="m9 6 6 6-6 6" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof ICONS;

/** An icon in the text colour. Decorative: the button or row it sits in says what it is. Inside an SVG, x and y place it. */
export function Icon({ name, size = 16, className, x, y }: { name: IconName; size?: number; className?: string; x?: number; y?: number }) {
  return (
    <svg
      className={`icon${className ? ` ${className}` : ""}`}
      x={x}
      y={y}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICONS[name]}
    </svg>
  );
}

/** Every icon's name, for checks that a tool's icon exists. */
export const ICON_NAMES = Object.keys(ICONS) as IconName[];
