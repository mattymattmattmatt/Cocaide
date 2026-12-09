import { describe, expect, it } from "vitest";
import { panoXmp, withPanoXmp } from "../src/ui/vr/pano";

describe("the 360° photo's panorama tag", () => {
  it("goes in as an APP1 XMP segment straight after the JPEG's start, the rest untouched", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 1, 2, 3, 0xff, 0xd9]);
    const out = withPanoXmp(jpeg, 4096, 2048);
    expect([...out.subarray(0, 4)].slice(0, 2)).toEqual([0xff, 0xd8]);
    expect([...out.subarray(2, 4)]).toEqual([0xff, 0xe1]);
    const len = (out[4] << 8) | out[5];
    expect(out.length).toBe(jpeg.length + 2 + len);
    const body = new TextDecoder().decode(out.subarray(6, 4 + len));
    expect(body.startsWith("http://ns.adobe.com/xap/1.0/\0")).toBe(true);
    expect(body).toContain("<GPano:FullPanoWidthPixels>4096</GPano:FullPanoWidthPixels>");
    expect([...out.subarray(4 + len)]).toEqual([...jpeg.subarray(2)].slice(0)); // after the segment: the original, from its second marker
    expect(panoXmp(10, 5)).toContain("equirectangular");
    expect(() => withPanoXmp(new Uint8Array([1, 2, 3]), 2, 1)).toThrow();
  });
});
