// Draws the extension icon, the breath ring, as PNGs at each size the
// manifest names. No dependencies: node's zlib and a hand-rolled PNG writer.
// Run: node tools/icons.mjs

import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const RING = [0x3d, 0x6f, 0x86]; // --breath
const DOT = [0x8c, 0xc0, 0xd4]; // --deep-breath

for (const size of [16, 32, 48, 128]) {
  writeFileSync(new URL(`../icons/icon-${size}.png`, import.meta.url), png(size, draw(size)));
}

/** RGBA pixels: a ring three-quarters full, with a soft center dot. */
function draw(n) {
  const px = Buffer.alloc(n * n * 4);
  const c = n / 2;
  const outer = n * 0.46;
  const width = Math.max(1.6, n * 0.12);
  const inner = outer - width;
  const dot = n * 0.13;
  const S = 4; // supersamples per axis
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let ring = 0;
      let center = 0;
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const dx = x + (sx + 0.5) / S - c;
          const dy = y + (sy + 0.5) / S - c;
          const r = Math.hypot(dx, dy);
          // Angle from twelve o'clock, clockwise; the last quarter is the track.
          const a = (Math.atan2(dx, -dy) + 2 * Math.PI) % (2 * Math.PI);
          if (r <= outer && r >= inner) ring += a <= 1.5 * Math.PI ? 1 : 0.28;
          if (r <= dot) center += 1;
        }
      }
      ring /= S * S;
      center /= S * S;
      const alpha = Math.min(1, ring + center);
      const mix = alpha ? center / alpha : 0;
      const i = (y * n + x) * 4;
      for (let k = 0; k < 3; k++) px[i + k] = Math.round(RING[k] * (1 - mix) + DOT[k] * mix);
      px[i + 3] = Math.round(alpha * 255);
    }
  }
  return px;
}

function png(n, rgba) {
  const raw = Buffer.alloc((n * 4 + 1) * n);
  for (let y = 0; y < n; y++) rgba.copy(raw, y * (n * 4 + 1) + 1, y * n * 4, (y + 1) * n * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(n, 0);
  ihdr.writeUInt32BE(n, 4);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}
