/*
 * Builds a test MP4 for the dev server: a short public video (Sintel trailer, made with ffmpeg) with
 *   - 2 audio tracks: Turkish + English (both called "SoundHandler", like most ffmpeg files),
 *   - 2 subtitle tracks (MP4 "mov_text" / tx3g): Turkish + English.
 * Desktop Chrome does not show subtitles that are inside MP4 files, so this file tests the app's own MP4 reader.
 * The result is cached in the computer's temp folder.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');

const SOURCE = 'https://media.w3.org/2010/05/sintel/trailer.mp4';
const CACHE_DIR = path.join(os.tmpdir(), 'peder-iptv-media');
const OUT = path.join(CACHE_DIR, 'languages.mp4');

const SUBS = {
  tur: ['Bu bir altyazı denemesidir.', 'Ejderhayı bulmam gerekiyor.', 'Kar fırtınası çok güçlü.', 'Yalnız değilsin.',
    'Bir zamanlar küçük bir ejderha vardı.', 'Onu her yerde aradım.', 'Sonunda buldum!', 'Ama artık çok büyümüştü.',
    'Ve beni hatırlamadı…', 'Son.'],
  eng: ['This is a subtitle test.', 'I need to find the dragon.', 'The snowstorm is very strong.', 'You are not alone.',
    'Once there was a little dragon.', 'I looked for it everywhere.', 'At last I found it!', 'But it had grown so big.',
    'And it did not remember me…', 'The end.']
};

function download(url, file) {
  return new Promise((resolve, reject) => {
    https.get(url, (r) => {
      if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) { r.resume(); return download(r.headers.location, file).then(resolve, reject); }
      if (r.statusCode !== 200) { r.resume(); return reject(new Error('HTTP ' + r.statusCode)); }
      const out = fs.createWriteStream(file);
      r.pipe(out);
      out.on('finish', () => out.close(resolve));
      out.on('error', reject);
    }).on('error', reject);
  });
}

/* ---- tiny MP4 box helpers ---- */
function box(type, ...parts) {
  const body = Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p))));
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8, 0);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, body]);
}
function fullBox(type, version, flags, ...parts) {
  const vf = Buffer.alloc(4);
  vf.writeUInt32BE(((version & 255) << 24) | (flags & 0xffffff), 0);
  return box(type, vf, ...parts);
}
function u32(...vals) { const b = Buffer.alloc(4 * vals.length); vals.forEach((v, i) => b.writeUInt32BE(v >>> 0, i * 4)); return b; }
function u16(...vals) { const b = Buffer.alloc(2 * vals.length); vals.forEach((v, i) => b.writeUInt16BE(v & 0xffff, i * 2)); return b; }
function lang(code) { return u16(((code.charCodeAt(0) - 96) << 10) | ((code.charCodeAt(1) - 96) << 5) | (code.charCodeAt(2) - 96)); }
function children(buf, start, end) {
  const list = [];
  let off = start;
  while (off + 8 <= end) {
    const size = buf.readUInt32BE(off);
    list.push({ type: buf.toString('latin1', off + 4, off + 8), start: off, size, buf: buf.subarray(off, off + size) });
    off += size;
  }
  return list;
}
function find(buf, typePath) { // returns the box Buffer at e.g. ['mdia','mdhd'] inside a container Buffer
  let cur = buf;
  for (const t of typePath) {
    const c = children(cur, 8, cur.length).find((x) => x.type === t);
    if (!c) return null;
    cur = c.buf;
  }
  return cur;
}
/** Copy of a container box with one inner box changed by fn(boxBuffer) → new Buffer. */
function patch(buf, typePath, fn) {
  if (!typePath.length) return fn(buf);
  const parts = children(buf, 8, buf.length).map((c) => (c.type === typePath[0] ? patch(c.buf, typePath.slice(1), fn) : c.buf));
  return box(buf.toString('latin1', 4, 8), ...parts);
}

function audioCopy(trak, id, language, enabled) {
  let t = patch(trak, ['tkhd'], (b) => {
    b = Buffer.from(b);
    b.writeUInt32BE((b[8] << 24) | (enabled ? 3 : 2), 8);   // version 0 + flags (enabled / in movie)
    b.writeUInt32BE(id, 20);                                 // track_ID
    b.writeUInt16BE(1, 8 + 4 + 4 + 4 + 4 + 4 + 4 + 8 + 2);   // alternate_group 1: the audio tracks are alternatives
    return b;
  });
  t = patch(t, ['mdia', 'mdhd'], (b) => { b = Buffer.from(b); lang(language).copy(b, 8 + 4 + 16); return b; });
  return t;
}

function textTrak(id, language, movieDuration, movieTimescale, cues, offsets, sizes, durations) {
  const tkhd = fullBox('tkhd', 0, 2, u32(0, 0, id, 0, movieDuration), Buffer.alloc(8), u16(0, 2, 0, 0),
    u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000), u32(0, 0));
  const total = durations.reduce((a, b) => a + b, 0);
  const mdhd = fullBox('mdhd', 0, 0, u32(0, 0, 1000, total), lang(language), u16(0));
  const hdlr = fullBox('hdlr', 0, 0, u32(0), Buffer.from('sbtl'), u32(0, 0, 0), Buffer.from('SubtitleHandler\0'));
  const ftab = box('ftab', u16(1, 1), Buffer.from([5]), Buffer.from('Serif'));
  const tx3g = box('tx3g', Buffer.alloc(6), u16(1), u32(0), Buffer.from([1, 0xff]), u32(0), u16(0, 0, 0, 0),
    u16(0, 0, 1), Buffer.from([0, 18]), u32(0xffffffff), ftab);
  const stsd = fullBox('stsd', 0, 0, u32(1), tx3g);
  const stts = fullBox('stts', 0, 0, u32(durations.length), ...durations.map((d) => u32(1, d)));
  const stsc = fullBox('stsc', 0, 0, u32(1, 1, 1, 1));
  const stsz = fullBox('stsz', 0, 0, u32(0, sizes.length), ...sizes.map((s) => u32(s)));
  const stco = fullBox('stco', 0, 0, u32(offsets.length), ...offsets.map((o) => u32(o)));
  const stbl = box('stbl', stsd, stts, stsc, stsz, stco);
  const dinf = box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1)));
  const minf = box('minf', fullBox('nmhd', 0, 0), dinf, stbl);
  return box('trak', tkhd, box('mdia', mdhd, hdlr, minf));
}

/** Samples for one language: a line every 5 s (shown 3.5 s), empty samples in between, like ffmpeg writes them. */
function subtitleSamples(lines) {
  const samples = [];
  let t = 0;
  lines.forEach((text, i) => {
    const start = 1000 + i * 5000;
    if (start > t) { samples.push({ text: '', dur: start - t }); t = start; }
    samples.push({ text, dur: 3500 });
    t += 3500;
  });
  return samples.map((s) => {
    const txt = Buffer.from(s.text, 'utf8');
    return { data: Buffer.concat([u16(txt.length), txt]), dur: s.dur };
  });
}

function build(src) {
  const top = children(src, 0, src.length);
  const moovInfo = top.find((c) => c.type === 'moov');
  if (!moovInfo) throw new Error('no moov');
  const moov = moovInfo.buf;
  const traks = children(moov, 8, moov.length).filter((c) => c.type === 'trak').map((c) => c.buf);
  const audio = traks.find((t) => { const h = find(t, ['mdia', 'hdlr']); return h && h.toString('latin1', 16, 20) === 'soun'; });
  const video = traks.find((t) => t !== audio);
  const mvhd = find(moov, ['mvhd']);
  const movieTimescale = mvhd.readUInt32BE(20), movieDuration = mvhd.readUInt32BE(24);

  // the file without its moov (the moov is at the end in this file, so offsets of the media data stay the same)
  const before = src.subarray(0, moovInfo.start);
  const after = src.subarray(moovInfo.start + moovInfo.size);
  if (after.length) throw new Error('unexpected data after moov');

  const langs = ['tur', 'eng'];
  const sampleSets = langs.map((l) => subtitleSamples(SUBS[l]));
  function makeMoov(dataStart) {
    let off = dataStart;
    const texts = sampleSets.map((set, i) => {
      const offsets = set.map((s) => { const o = off; off += s.data.length; return o; });
      return textTrak(4 + i, langs[i], movieDuration, movieTimescale, null, offsets, set.map((s) => s.data.length), set.map((s) => s.dur));
    });
    const mv = Buffer.from(mvhd);
    mv.writeUInt32BE(10, mv.length - 4); // next_track_ID
    const rest = children(moov, 8, moov.length).filter((c) => c.type !== 'trak' && c.type !== 'mvhd').map((c) => c.buf);
    return box('moov', mv, video, audioCopy(audio, 2, 'tur', true), audioCopy(audio, 3, 'eng', false), ...texts, ...rest);
  }
  // first pass to know the moov size, then the subtitle data goes in an mdat right after it
  const size = makeMoov(0).length;
  const dataStart = before.length + size + 8;
  const newMoov = makeMoov(dataStart);
  const mdat = box('mdat', ...sampleSets.map((set) => Buffer.concat(set.map((s) => s.data))));
  return Buffer.concat([before, newMoov, mdat]);
}

let pending = null;
/** Path of the test file (made on first use). */
function ensure() {
  if (fs.existsSync(OUT)) return Promise.resolve(OUT);
  if (pending) return pending;
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const src = path.join(CACHE_DIR, 'sintel-trailer.mp4');
  pending = (fs.existsSync(src) ? Promise.resolve() : download(SOURCE, src)).then(() => {
    fs.writeFileSync(OUT, build(fs.readFileSync(src)));
    return OUT;
  });
  pending.catch(() => { pending = null; });
  return pending;
}

module.exports = { ensure, build };
