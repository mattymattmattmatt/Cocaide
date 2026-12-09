// A 360° photo looked round: the picture on the inside of a sphere around the camera. Drag (or swipe) to turn and
// look up and down, the wheel (or a pinch) to zoom; it opens looking the way the photo was taken.

import { useEffect, useRef } from "react";
import * as THREE from "three";

export function PanoViewer({ url, label }: { url: string; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      return; // no WebGL: nothing drawn (the download still has it)
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.domElement.style.touchAction = "none";
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 1100);
    const geo = new THREE.SphereGeometry(500, 64, 40);
    geo.scale(-1, 1, 1);
    const mat = new THREE.MeshBasicMaterial();
    scene.add(new THREE.Mesh(geo, mat));
    // The photo's middle (the way it faced) is at -X on the sphere: looking that way to start.
    let lon = 180;
    let lat = 0;
    let fov = 75;
    let dead = false;
    const draw = () => {
      if (dead) return;
      lat = Math.max(-85, Math.min(85, lat));
      const phi = THREE.MathUtils.degToRad(90 - lat);
      const theta = THREE.MathUtils.degToRad(lon);
      camera.fov = fov;
      camera.updateProjectionMatrix();
      camera.lookAt(500 * Math.sin(phi) * Math.cos(theta), 500 * Math.cos(phi), 500 * Math.sin(phi) * Math.sin(theta));
      renderer.render(scene, camera);
    };
    const size = () => {
      const w = el.clientWidth || 1;
      const h = el.clientHeight || 1;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      camera.aspect = w / h;
      draw();
    };
    new THREE.TextureLoader().load(url, (tex) => {
      if (dead) return tex.dispose();
      tex.colorSpace = THREE.SRGBColorSpace;
      mat.map = tex;
      mat.needsUpdate = true;
      draw();
    });
    const ro = new ResizeObserver(size);
    ro.observe(el);
    size();
    // Drags turn (with the picture, as if pulling it round); two fingers pinch to zoom.
    const pts = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    const down = (e: PointerEvent) => {
      e.stopPropagation();
      renderer.domElement.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
    };
    const move = (e: PointerEvent) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      if (pts.size === 2) {
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) fov = Math.max(30, Math.min(100, fov * (pinch / d)));
        pinch = d;
      } else {
        const k = fov / (el.clientHeight || 600);
        lon -= (e.clientX - p.x) * k;
        lat += (e.clientY - p.y) * k;
        pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      draw();
    };
    const up = (e: PointerEvent) => {
      e.stopPropagation();
      pts.delete(e.pointerId);
      pinch = 0;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      fov = Math.max(30, Math.min(100, fov + e.deltaY * 0.05));
      draw();
    };
    const c = renderer.domElement;
    c.addEventListener("pointerdown", down);
    c.addEventListener("pointermove", move);
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    c.addEventListener("wheel", wheel, { passive: false });
    return () => {
      dead = true;
      ro.disconnect();
      c.removeEventListener("pointerdown", down);
      c.removeEventListener("pointermove", move);
      c.removeEventListener("pointerup", up);
      c.removeEventListener("pointercancel", up);
      c.removeEventListener("wheel", wheel);
      mat.map?.dispose();
      mat.dispose();
      geo.dispose();
      renderer.dispose();
      c.remove();
    };
  }, [url]);
  return <div ref={box} className="pg-pano" role="img" aria-label={`${label}: drag to look round`} data-testid="photo-pano" />;
}
