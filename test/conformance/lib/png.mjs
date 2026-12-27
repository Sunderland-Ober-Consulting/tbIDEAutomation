// A PNG read back, for the checks of SPEC.md section 8.1: the header, and for 8-bit RGBA that is not
// interlaced, the pixels, R, G, B, A each, rows from the top. Every chunk's CRC is checked.

import { inflateSync, crc32 } from "node:zlib";

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// {width, height, depth, colour, interlace, pixels}; pixels is null but for 8-bit RGBA, not
// interlaced. Throws on bytes that are not a PNG.
export function readPng(bytes) {
  const b = Buffer.from(bytes);
  if (b.length < 8 || !b.subarray(0, 8).equals(SIGNATURE)) throw new Error("no PNG signature");
  let at = 8;
  let header = null;
  const data = [];
  for (;;) {
    if (at + 12 > b.length) throw new Error("no IEND");
    const n = b.readUInt32BE(at);
    const type = b.toString("latin1", at + 4, at + 8);
    if (at + 12 + n > b.length) throw new Error(`the ${type} chunk runs past the end`);
    const body = b.subarray(at + 8, at + 8 + n);
    if (crc32(b.subarray(at + 4, at + 8 + n)) !== b.readUInt32BE(at + 8 + n)) throw new Error(`the ${type} chunk's CRC is wrong`);
    if (type === "IHDR") {
      header = { width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8], colour: body[9], interlace: body[12] };
    } else if (type === "IDAT") {
      data.push(body);
    }
    at += 12 + n;
    if (type === "IEND") break;
  }
  if (at !== b.length) throw new Error("bytes after IEND");
  if (!header) throw new Error("no IHDR");
  let pixels = null;
  if (header.depth === 8 && header.colour === 6 && header.interlace === 0) pixels = unfilter(inflateSync(Buffer.concat(data)), header.width, header.height);
  return { ...header, pixels };
}

// The scanlines' filters (PNG section 9) taken off, 4 bytes a pixel.
function unfilter(raw, width, height) {
  const stride = width * 4;
  if (raw.length !== (stride + 1) * height) throw new Error(`the image data is ${raw.length} bytes, not ${(stride + 1) * height}`);
  const out = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? out[row + x - 4] : 0;
      const up = y > 0 ? out[row - stride + x] : 0;
      const c = x >= 4 && y > 0 ? out[row - stride + x - 4] : 0;
      let v = raw[src + x];
      if (f === 1) v += a;
      else if (f === 2) v += up;
      else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) {
        const p = a + up - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      } else if (f !== 0) throw new Error(`filter ${f} on row ${y}`);
      out[row + x] = v & 255;
    }
  }
  return out;
}
