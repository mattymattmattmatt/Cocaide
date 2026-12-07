// Builds VR's occlusion field off the page's thread, so the headset keeps its frame rate while it works (src/ui/vr/vrAo.ts).
import { buildAoField } from "../../geom/aoField";

self.onmessage = (e: MessageEvent<{ id: number; pos: Float32Array; index: Uint32Array }>) => {
  const { id, pos, index } = e.data;
  const field = buildAoField(pos, index);
  (self as unknown as Worker).postMessage({ id, field }, field ? [field.data.buffer] : []);
};
