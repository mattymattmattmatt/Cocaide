import type { Vec3 } from "../../doc/types";
import type { VrMeasure, VrMove, VrNotes, VrPin, VrSite, VrStart, VrSun, VrView, VrFinish } from "../../doc/vr";

/** What a view needs for the VR walkthrough: its start point, and placing it (Settings > VR > Set the start point). */
export interface VrViewProps {
  start: VrStart | null;
  /** Show the start marker in the view. */
  showStart: boolean;
  /** Placing the start point in this view now. */
  placing: boolean;
  onPlaced?(start: VrStart): void;
  onCancel?(): void;
  /** In VR or out of it. */
  onVr?(inVr: boolean): void;
  /** The document's pins and moved furniture from VR: drawn on the desktop (onion skin) and in VR. */
  pins?: VrPin[];
  moves?: VrMove[];
  /** Measures kept from VR: drawn as dimension lines with their writing. */
  measures?: VrMeasure[];
  /** Named places to stand (VR's Go to page). */
  views?: VrView[];
  /** Finishes tried on in VR, still proposals (drawn on what they finish). */
  finishes?: VrFinish[];
  /** Don't draw them on the desktop (the review panel's eye). */
  notesHidden?: boolean;
  /** What was added in a visit to VR, when you leave it. */
  onNotes?(notes: Partial<VrNotes>): void;
  /** Glide the view to look at a point (mm) from a little way off: a note picked in the review panel (bumped to go again). */
  focus?: { at: Vec3; radius: number; token: number } | null;
  /** Where the design stands (for the sun) and the date and time VR starts at. */
  site?: VrSite | null;
  sun?: VrSun | null;
  /** A part (the Model tab): VR holds it to inspect (unless a start point says where to stand), and can switch to walking through it. */
  inspect?: boolean;
  /** The project's name: what the photos taken in VR and on a phone's walk are filed under. */
  project?: string;
  /** How many photos are kept in this browser, and opening their gallery (a Photos button in the view's bar). */
  photoCount?: number;
  onPhotos?(): void;
}
