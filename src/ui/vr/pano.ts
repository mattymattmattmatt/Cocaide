// The VR camera's 360° photo: the scene drawn into a cube round one point, unwrapped into an equirectangular image
// (twice as wide as it is high, the way you face in its middle), and tagged as a panorama in the JPEG (Google's
// GPano XMP) so photo apps and sites show it as one you can look round. The tag is pure; the drawing needs three.js.

import * as THREE from "three";

/** The panorama's width (its height is half). */
export const PANO_WIDTH = 4096;

const UNWRAP = new THREE.ShaderMaterial({
  uniforms: { cube: { value: null }, yaw: { value: 0 } },
  vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
  // Across: all the way round, the way you face (yaw) in the middle, turning right to the right; down: straight up
  // to straight down. Light in the cube is linear; the photo is sRGB.
  fragmentShader: `
    uniform samplerCube cube; uniform float yaw; varying vec2 vUv;
    void main() {
      float lon = yaw - (vUv.x - 0.5) * 6.283185307;
      float lat = (vUv.y - 0.5) * 3.141592654;
      vec3 dir = vec3(-sin(lon) * cos(lat), sin(lat), -cos(lon) * cos(lat));
      vec3 c = clamp(textureCube(cube, dir).rgb, 0.0, 1.0);
      gl_FragColor = vec4(mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)), 1.0);
    }`,
  depthTest: false,
  depthWrite: false,
});

/**
 * The scene seen all round from `at` (world, metres), level, `yaw` (radians, as VR's head yaw) in the middle of the
 * picture; `hide` left out; `near` the nearest it draws (small for a dollhouse). Pixels bottom row first, as WebGL reads.
 */
export async function shootPano(renderer: THREE.WebGLRenderer, scene: THREE.Scene, at: THREE.Vector3, yaw: number, near: number, hide: THREE.Object3D[], width = PANO_WIDTH): Promise<{ pixels: Uint8Array; width: number; height: number }> {
  const height = width / 2;
  const floatOk = renderer.extensions.has("EXT_color_buffer_float") || renderer.extensions.has("EXT_color_buffer_half_float");
  // A cube face a quarter of the width across: about one cube pixel to each pixel of the picture at the horizon.
  const cubeRt = new THREE.WebGLCubeRenderTarget(width / 4, { type: floatOk ? THREE.HalfFloatType : THREE.UnsignedByteType, generateMipmaps: false });
  const cubeCam = new THREE.CubeCamera(near, 2000, cubeRt);
  const out = new THREE.WebGLRenderTarget(width, height, { type: THREE.UnsignedByteType, depthBuffer: false });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), UNWRAP);
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const was = hide.map((o) => o.visible);
  const prev = renderer.getRenderTarget();
  const xr = renderer.xr.enabled;
  const clip = renderer.clippingPlanes;
  const clearAlpha = renderer.getClearAlpha();
  try {
    for (const o of hide) o.visible = false;
    renderer.xr.enabled = false;
    renderer.setClearAlpha(1);
    cubeCam.position.copy(at);
    cubeCam.updateMatrixWorld(true);
    cubeCam.update(renderer, scene);
    for (const [i, o] of hide.entries()) o.visible = was[i];
    renderer.clippingPlanes = [];
    UNWRAP.uniforms.cube.value = cubeRt.texture;
    UNWRAP.uniforms.yaw.value = yaw;
    renderer.setRenderTarget(out);
    renderer.render(quadScene, flat);
    renderer.setRenderTarget(prev);
    const pixels = new Uint8Array(width * height * 4);
    try {
      await renderer.readRenderTargetPixelsAsync(out, 0, 0, width, height, pixels);
    } catch {
      renderer.readRenderTargetPixels(out, 0, 0, width, height, pixels);
    }
    return { pixels, width, height };
  } finally {
    hide.forEach((o, i) => (o.visible = was[i]));
    renderer.setRenderTarget(prev);
    renderer.xr.enabled = xr;
    renderer.clippingPlanes = clip;
    renderer.setClearAlpha(clearAlpha);
    UNWRAP.uniforms.cube.value = null;
    cubeRt.dispose();
    out.dispose();
    quad.geometry.dispose();
  }
}

/** The XMP that says a JPEG is a full 360° × 180° equirectangular panorama (Google's GPano). */
export function panoXmp(width: number, height: number): string {
  return (
    '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    '<rdf:Description rdf:about="" xmlns:GPano="http://ns.google.com/photos/1.0/panorama/">' +
    "<GPano:ProjectionType>equirectangular</GPano:ProjectionType><GPano:UsePanoramaViewer>True</GPano:UsePanoramaViewer>" +
    `<GPano:FullPanoWidthPixels>${width}</GPano:FullPanoWidthPixels><GPano:FullPanoHeightPixels>${height}</GPano:FullPanoHeightPixels>` +
    `<GPano:CroppedAreaImageWidthPixels>${width}</GPano:CroppedAreaImageWidthPixels><GPano:CroppedAreaImageHeightPixels>${height}</GPano:CroppedAreaImageHeightPixels>` +
    "<GPano:CroppedAreaLeftPixels>0</GPano:CroppedAreaLeftPixels><GPano:CroppedAreaTopPixels>0</GPano:CroppedAreaTopPixels>" +
    "</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end=\"w\"?>"
  );
}

/** A JPEG's bytes with the panorama XMP put in (an APP1 segment straight after the start marker). */
export function withPanoXmp(jpeg: Uint8Array, width: number, height: number): Uint8Array {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error("not a JPEG");
  const body = new TextEncoder().encode(`http://ns.adobe.com/xap/1.0/\0${panoXmp(width, height)}`);
  const len = body.length + 2;
  const seg = new Uint8Array(4 + body.length);
  seg.set([0xff, 0xe1, len >> 8, len & 0xff]);
  seg.set(body, 4);
  const out = new Uint8Array(jpeg.length + seg.length);
  out.set(jpeg.subarray(0, 2));
  out.set(seg, 2);
  out.set(jpeg.subarray(2), 2 + seg.length);
  return out;
}
