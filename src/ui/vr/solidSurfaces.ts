// VR and the phone walk draw the model's surfaces whatever the desktop's display style is: a lines style (hidden
// lines, wireframe) leaves the materials writing no colour and the mesh drawn first or not at all, which in a walk
// is a house of edges. Held while walking (each frame, so a model rebuilt meanwhile is covered too), and everything
// handed back as it was on the way out.

import type * as THREE from "three";

export class SolidSurfaces {
  private mats = new Map<THREE.Material, boolean>();
  private meshes = new Map<THREE.Mesh, { visible: boolean; renderOrder: number }>();

  /**
   * Make these meshes draw their surfaces (`show`: shown too; false where a copy is drawn in their place). A mesh's
   * state is noted the first time it is held, so hold it before anything else in the walk changes it.
   */
  hold(mesh: THREE.Mesh | null, show = true): void {
    if (!mesh) return;
    if (!this.meshes.has(mesh)) this.meshes.set(mesh, { visible: mesh.visible, renderOrder: mesh.renderOrder });
    if (show) mesh.visible = true;
    mesh.renderOrder = 0;
    for (const m of [mesh.material].flat()) {
      if (!this.mats.has(m)) this.mats.set(m, m.colorWrite);
      m.colorWrite = true;
    }
  }

  /** As they were. */
  release(): void {
    for (const [m, cw] of this.mats) m.colorWrite = cw;
    for (const [mesh, was] of this.meshes) {
      mesh.visible = was.visible;
      mesh.renderOrder = was.renderOrder;
    }
    this.mats.clear();
    this.meshes.clear();
  }
}
