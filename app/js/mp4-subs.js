/*
 * Subtitles inside MP4 files ("mov_text" / tx3g, what ffmpeg writes).
 *
 * Browsers do not show these, so the app reads them itself:
 *  1. read()   downloads only the index of the file (the "moov" box: usually 20 KB – 2 MB, never the video itself)
 *              and lists its audio tracks (language) and subtitle tracks (language + where each line is stored);
 *  2. Loader   when a subtitle is chosen, downloads just the few bytes of each line near the current time
 *              (with HTTP Range requests, one at a time) and shows them as normal subtitles.
 * Needs a server that supports Range requests (all normal video servers do). If not, nothing happens.
 */
var Mp4Subs = (function () {
  'use strict';

  var HEAD = 64 * 1024;
  var MAX_MOOV = 30 * 1024 * 1024;

  /** Download bytes start..end of url. Resolves an ArrayBuffer. Refuses servers that send the whole file. */
  function getRange(url, start, end) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      var done = false;
      xhr.open('GET', U.proxify(url), true);
      xhr.responseType = 'arraybuffer';
      xhr.timeout = 20000;
      xhr.setRequestHeader('Range', 'bytes=' + start + '-' + end);
      xhr.onreadystatechange = function () {
        if (xhr.readyState === 2 && xhr.status === 200) {
          // the server ignores Range and would send the whole movie: stop
          var len = Number(xhr.getResponseHeader('Content-Length') || 0);
          if (!len || len > (end - start + 1) * 2) { done = true; xhr.abort(); reject(new Error('no range support')); }
        }
      };
      xhr.onload = function () {
        if (done) return;
        if (xhr.status === 206 || xhr.status === 200) resolve(xhr.response);
        else reject(new Error('http ' + xhr.status));
      };
      xhr.onerror = xhr.ontimeout = function () { if (!done) reject(new Error('network')); };
      xhr.send();
    });
  }

  /* ---------- MP4 boxes ---------- */
  function str(dv, off, len) {
    var s = '';
    for (var i = 0; i < len; i++) s += String.fromCharCode(dv.getUint8(off + i));
    return s;
  }
  function boxAt(dv, off, limit) {
    if (off + 8 > limit) return null;
    var size = dv.getUint32(off), type = str(dv, off + 4, 4), hdr = 8;
    if (size === 1) {
      if (off + 16 > limit) return { type: type, start: off, size: -1, hdr: 16 };
      size = dv.getUint32(off + 8) * 4294967296 + dv.getUint32(off + 12);
      hdr = 16;
    } else if (size === 0) size = limit - off;
    if (size < hdr) return null;
    return { type: type, start: off, size: size, hdr: hdr };
  }
  function kids(dv, b) {
    var out = [], off = b.start + b.hdr, end = b.start + b.size, c;
    while ((c = boxAt(dv, off, end))) { out.push(c); off += c.size; }
    return out;
  }
  function child(dv, b, type) {
    var list = kids(dv, b);
    for (var i = 0; i < list.length; i++) if (list[i].type === type) return list[i];
    return null;
  }
  function path(dv, b, types) {
    for (var i = 0; i < types.length && b; i++) b = child(dv, b, types[i]);
    return b;
  }

  function language(dv, mdhd) {
    var p = mdhd.start + mdhd.hdr, v = dv.getUint8(p);
    var l = dv.getUint16(p + (v === 1 ? 32 : 20));
    var code = String.fromCharCode(((l >> 10) & 31) + 96, ((l >> 5) & 31) + 96, (l & 31) + 96);
    return /^[a-z]{3}$/.test(code) && code !== 'und' ? code : '';
  }
  function timescale(dv, mdhd) {
    var p = mdhd.start + mdhd.hdr, v = dv.getUint8(p);
    return dv.getUint32(p + (v === 1 ? 20 : 12)) || 1000;
  }
  function handler(dv, hdlr) {
    var p = hdlr.start + hdlr.hdr;
    var name = '';
    for (var i = p + 24; i < hdlr.start + hdlr.size; i++) { var c = dv.getUint8(i); if (!c) break; name += String.fromCharCode(c); }
    return { type: str(dv, p + 8, 4), name: name };
  }

  /** Where each sample (= one subtitle line) is in the file, and when it is shown. */
  function samples(dv, stbl, scale) {
    var stts = child(dv, stbl, 'stts'), stsc = child(dv, stbl, 'stsc'), stsz = child(dv, stbl, 'stsz');
    var stco = child(dv, stbl, 'stco'), co64 = child(dv, stbl, 'co64');
    if (!stts || !stsc || !stsz || !(stco || co64)) return [];
    var i, p;
    // sizes
    p = stsz.start + stsz.hdr;
    var fixed = dv.getUint32(p + 4), count = dv.getUint32(p + 8), sizes = [];
    for (i = 0; i < count; i++) sizes.push(fixed || dv.getUint32(p + 12 + i * 4));
    // chunk offsets
    var offs = [], co = stco || co64;
    p = co.start + co.hdr;
    var nChunks = dv.getUint32(p + 4);
    for (i = 0; i < nChunks; i++) {
      offs.push(co64 ? dv.getUint32(p + 8 + i * 8) * 4294967296 + dv.getUint32(p + 12 + i * 8) : dv.getUint32(p + 8 + i * 4));
    }
    // samples per chunk
    p = stsc.start + stsc.hdr;
    var nRuns = dv.getUint32(p + 4), runs = [];
    for (i = 0; i < nRuns; i++) runs.push({ first: dv.getUint32(p + 8 + i * 12), per: dv.getUint32(p + 12 + i * 12) });
    // times
    p = stts.start + stts.hdr;
    var nT = dv.getUint32(p + 4), deltas = [];
    for (i = 0; i < nT && deltas.length < count; i++) {
      var n = dv.getUint32(p + 8 + i * 8), d = dv.getUint32(p + 12 + i * 8);
      for (var k = 0; k < n && deltas.length < count; k++) deltas.push(d);
    }
    var out = [], s = 0, t = 0;
    for (var c = 0; c < offs.length && s < count; c++) {
      var per = 1;
      for (var r = 0; r < runs.length; r++) if (runs[r].first <= c + 1) per = runs[r].per;
      var off = offs[c];
      for (var j = 0; j < per && s < count; j++, s++) {
        var dur = deltas[s] || 0;
        out.push({ t: t / scale, d: dur / scale, off: off, size: sizes[s] });
        off += sizes[s];
        t += dur;
      }
    }
    return out;
  }

  function parseMoov(buf) {
    var dv = new DataView(buf);
    var moov = boxAt(dv, 0, buf.byteLength);
    var info = { audio: [], subs: [] };
    kids(dv, moov).forEach(function (trak) {
      if (trak.type !== 'trak') return;
      var mdia = child(dv, trak, 'mdia');
      var mdhd = mdia && child(dv, mdia, 'mdhd'), hdlr = mdia && child(dv, mdia, 'hdlr');
      if (!mdhd || !hdlr) return;
      var hd = handler(dv, hdlr), lang = language(dv, mdhd);
      if (hd.type === 'soun') { info.audio.push({ lang: lang, name: hd.name }); return; }
      if (hd.type !== 'sbtl' && hd.type !== 'text' && hd.type !== 'subt') return;
      var stbl = path(dv, mdia, ['minf', 'stbl']);
      var stsd = stbl && child(dv, stbl, 'stsd');
      var codec = stsd ? str(dv, stsd.start + stsd.hdr + 12, 4) : '';
      if (codec !== 'tx3g' && codec !== 'text') return; // only plain text subtitles can be read this way
      info.subs.push({ lang: lang, name: hd.name, codec: codec, samples: samples(dv, stbl, timescale(dv, mdhd)) });
    });
    return info;
  }

  /** Find the moov box: at the start of the file, or after the video data (then a few small jumps are needed). */
  function read(url) {
    function look(start, hops) {
      if (hops > 8) return Promise.reject(new Error('no index found'));
      return getRange(url, start, start + HEAD - 1).then(function (buf) {
        var dv = new DataView(buf), off = 0, b;
        while ((b = boxAt(dv, off, buf.byteLength))) {
          if (b.type === 'moov') {
            if (b.size > MAX_MOOV) throw new Error('index too big');
            if (off + b.size <= buf.byteLength) return parseMoov(buf.slice(off, off + b.size));
            return getRange(url, start + off, start + off + b.size - 1).then(parseMoov);
          }
          if (b.size < 0 || off + b.size > buf.byteLength) return look(start + off + b.size, hops + 1); // jump over the video data
          off += b.size;
        }
        throw new Error('no index found');
      });
    }
    return look(0, 0);
  }

  /* ---------- show one subtitle track ---------- */
  function decode(buf, at, size) {
    if (size < 2) return '';
    var dv = new DataView(buf, at, size);
    var len = dv.getUint16(0);
    if (!len || len > size - 2) return '';
    try { return new TextDecoder('utf-8').decode(new Uint8Array(buf, at + 2, len)); } catch (e) { return ''; }
  }

  /** Loads the lines of `sub` near the playing time into `textTrack`. Call tick(time) often (e.g. on timeupdate). */
  function Loader(url, sub, textTrack) {
    this.url = url;
    this.list = sub.samples;
    this.track = textTrack;
    this.done = {};
    this.busy = false;
    this.stopped = false;
    this.failed = 0;
  }
  Loader.prototype.tick = function (time) {
    if (this.busy || this.stopped || this.failed > 3) return;
    var self = this, list = this.list, group = [];
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (this.done[i] || s.t + s.d < time - 5) continue;
      if (s.t > time + 180) break;                    // only what is needed for the next 3 minutes
      if (s.size <= 2) { this.done[i] = 1; continue; } // empty line (gap between subtitles)
      if (group.length) {
        var last = list[group[group.length - 1]];
        var gap = s.off - (last.off + last.size);
        if (gap < 0 || gap > 32 * 1024 || s.off + s.size - list[group[0]].off > 256 * 1024 || group.length >= 40) break;
      }
      group.push(i);
    }
    if (!group.length) return;
    var first = list[group[0]], lastS = list[group[group.length - 1]];
    this.busy = true;
    getRange(this.url, first.off, lastS.off + lastS.size - 1).then(function (buf) {
      self.busy = false;
      if (self.stopped) return;
      group.forEach(function (idx) {
        var s = list[idx];
        self.done[idx] = 1;
        var text = decode(buf, s.off - first.off, s.size);
        if (text && s.d > 0) { try { self.track.addCue(new VTTCue(s.t, s.t + s.d, text)); } catch (e) { /* ignore */ } }
      });
      self.tick(time); // continue with the next lines
    }, function () {
      self.busy = false;
      self.failed++;
    });
  };
  Loader.prototype.stop = function () { this.stopped = true; };

  return { read: read, Loader: Loader };
})();
