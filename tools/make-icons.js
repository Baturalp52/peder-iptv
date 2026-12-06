#!/usr/bin/env node
/*
 * Draws the app icons ("PEDER / IPTV" in yellow on the app blue). No libraries.
 *  webOS:   app/icon.png 80x80, app/largeIcon.png 130x130
 *  Android: launcher icons and the Android TV banner in android/native/app/src/main/res
 *           (only if the Android project is there)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
/** pixel(x, y) gets y from 0 to 1 and x from 0 to width / size. */
function png(size, pixel, width) {
  const w = width || size;
  const raw = Buffer.alloc((w * 4 + 1) * size);
  const SS = 4; // supersampling for smooth edges
  for (let y = 0; y < size; y++) {
    raw[y * (w * 4 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const c = pixel((x + (sx + 0.5) / SS) / size, (y + (sy + 0.5) / SS) / size);
        r += c[0] * c[3]; g += c[1] * c[3]; b += c[2] * c[3]; a += c[3];
      }
      const o = y * (w * 4 + 1) + 1 + x * 4;
      raw[o] = a ? Math.round(r / a) : 0; raw[o + 1] = a ? Math.round(g / a) : 0; raw[o + 2] = a ? Math.round(b / a) : 0;
      raw[o + 3] = Math.round((a / (SS * SS)) * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function roundRect(x, y, x0, y0, x1, y1, r) {
  const cx = Math.max(x0 + r, Math.min(x, x1 - r)), cy = Math.max(y0 + r, Math.min(y, y1 - r));
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r && x >= x0 && x <= x1 && y >= y0 && y <= y1;
}
function inPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** Rectangle with corners cut off diagonally: c = [topLeft, topRight, bottomRight, bottomLeft]. */
function box(x0, y0, x1, y1, c) {
  c = c || [0, 0, 0, 0];
  return [[x0 + c[0], y0], [x1 - c[1], y0], [x1, y0 + c[1]], [x1, y1 - c[2]], [x1 - c[2], y1], [x0 + c[3], y1], [x0, y1 - c[3]], [x0, y0 + c[0]]];
}

/* A sharp, sporty block font: letters are 1 tall (y goes down), w wide.
   A point is part of a letter if it is inside any "add" shape and not inside any "sub" shape. */
const SV = 0.21;          // thickness of upright strokes
const SH = 0.19;          // thickness of flat strokes
const K = 0.17;           // size of the diagonal corner cuts
const KI = 0.07;          // size of the inner corner cuts
const BW = 0.62;          // width of P, D, R, T, V
const BOWL = 0.58;        // height of the P/R bowl
const FONT = {
  P: { w: BW, add: [box(0, 0, BW, BOWL, [0, K, K, 0]), box(0, 0, SV, 1)], sub: [box(SV, SH, BW - SV, BOWL - SH, [0, KI, KI, 0])] },
  R: { w: BW, add: [box(0, 0, BW, BOWL, [0, K, K, 0]), box(0, 0, SV, 1), [[0.25, BOWL - 0.05], [0.25 + SV * 1.2, BOWL - 0.05], [BW, 1], [BW - SV * 1.2, 1]]],
    sub: [box(SV, SH, BW - SV, BOWL - SH, [0, KI, KI, 0])] },
  E: { w: 0.56, add: [box(0, 0, SV, 1), box(0, 0, 0.56, SH), box(0, 0.5 - SH / 2, 0.47, 0.5 + SH / 2), box(0, 1 - SH, 0.56, 1)], sub: [] },
  D: { w: BW, add: [box(0, 0, BW, 1, [0, K * 1.4, K * 1.4, 0])], sub: [box(SV, SH, BW - SV, 1 - SH, [0, KI * 1.4, KI * 1.4, 0])] },
  I: { w: SV, add: [box(0, 0, SV, 1)], sub: [] },
  T: { w: BW, add: [box(0, 0, BW, SH), box(BW / 2 - SV / 2, 0, BW / 2 + SV / 2, 1)], sub: [] },
  V: { w: BW, add: [[[0, 0], [0.235, 0], [BW / 2, 0.68], [BW - 0.235, 0], [BW, 0], [BW / 2 + 0.12, 1], [BW / 2 - 0.12, 1]]], sub: [] }
};
const GAP = 0.13;         // space between letters
const SLANT = 0.16;       // forward lean: the top of a letter moves right by this much

/** Lays out the lines of text, centred, as big as fits the icon. */
function layout(lines, maxW, maxH, lineGap) {
  const widths = lines.map((t) => t.split('').reduce((s, ch) => s + FONT[ch].w, 0) + GAP * (t.length - 1) + SLANT);
  const hUnits = lines.length + (lines.length - 1) * lineGap;
  const size = Math.min(maxW / Math.max.apply(null, widths), maxH / hUnits); // letter height, as part of the icon
  const glyphs = [];
  let y = 0.5 - (hUnits * size) / 2;
  lines.forEach((t, i) => {
    let x = 0.5 - (widths[i] * size) / 2;
    t.split('').forEach((ch) => { glyphs.push({ g: FONT[ch], x, y, size }); x += (FONT[ch].w + GAP) * size; });
    y += (1 + lineGap) * size;
  });
  return glyphs;
}

function inText(glyphs, x, y) {
  for (const it of glyphs) {
    const ly = (y - it.y) / it.size;
    if (ly < 0 || ly > 1) continue;
    const lx = (x - it.x) / it.size - SLANT * (1 - ly);
    if (lx < 0 || lx > it.g.w) continue;
    if (it.g.add.some((p) => inPolygon(lx, ly, p)) && !it.g.sub.some((p) => inPolygon(lx, ly, p))) return true;
  }
  return false;
}

const BG = [22, 33, 58, 1], YEL = [255, 204, 26, 1], NONE = [0, 0, 0, 0];   // the app's blue (#16213a) and yellow (#ffcc1a)
const TEXT = layout(['PEDER', 'IPTV'], 0.84, 0.78, 0.26);
function pixel(x, y) {
  if (!roundRect(x, y, 0, 0, 1, 1, 0.2)) return NONE;
  return inText(TEXT, x, y) ? YEL : BG;
}

const out = path.join(__dirname, '..', 'app');
fs.writeFileSync(path.join(out, 'icon.png'), png(80, pixel));
fs.writeFileSync(path.join(out, 'largeIcon.png'), png(130, pixel));
console.log('Wrote app/icon.png and app/largeIcon.png');

/* ---------- Android ---------- */
const RES = path.join(__dirname, '..', 'android', 'native', 'app', 'src', 'main', 'res');
if (fs.existsSync(RES)) {
  const write = (dir, name, data) => {
    fs.mkdirSync(path.join(RES, dir), { recursive: true });
    fs.writeFileSync(path.join(RES, dir, name), data);
  };
  const round = (x, y) => ((x - 0.5) ** 2 + (y - 0.5) ** 2 <= 0.25 ? (inText(TEXT, x, y) ? YEL : BG) : NONE);
  // adaptive icon: launchers crop it to a circle or rounded square, so the text stays in the middle
  const FG_TEXT = layout(['PEDER', 'IPTV'], 0.52, 0.46, 0.26);
  const foreground = (x, y) => (inText(FG_TEXT, x, y) ? YEL : NONE);
  const DENS = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  Object.keys(DENS).forEach((d) => {
    const k = DENS[d];
    write('mipmap-' + d, 'ic_launcher.png', png(48 * k, pixel));
    write('mipmap-' + d, 'ic_launcher_round.png', png(48 * k, round));
    write('mipmap-' + d, 'ic_launcher_foreground.png', png(108 * k, foreground));
  });
  // Android TV home screen banner (320x180 dp, drawn at xhdpi)
  const A = 16 / 9;
  const BANNER_TEXT = layout(['PEDER', 'IPTV'], 0.9, 0.7, 0.26);
  const banner = (x, y) => (inText(BANNER_TEXT, x - (A - 1) / 2, y) ? YEL : BG);
  write('drawable-xhdpi', 'banner.png', png(360, banner, 640));
  console.log('Wrote the Android icons and TV banner');
}
