#!/usr/bin/env node
/*
 * Development server — no dependencies, just Node.js.
 *
 *   node tools/dev-server.js        (or: npm start)
 *
 * 1. Serves the app (./app) at http://localhost:8765 so you can try it in a desktop browser.
 * 2. /proxy?url=...  CORS proxy, so the browser can talk to a real IPTV server while testing.
 *    (On the TV itself the app talks to the server directly; the proxy is not used there.)
 * 3. A DEMO IPTV provider (Xtream Codes API + M3U) with free public test videos:
 *      server: http://localhost:8765   username: demo   password: demo
 *      M3U:    http://localhost:8765/demo.m3u
 *    Use your computer's network address (printed on start) to try the demo on the TV.
 */
'use strict';
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const testMp4 = require('./test-mp4');
const os = require('os');

const PORT = Number(process.env.PORT) || 8765;
const APP_DIR = path.join(__dirname, '..', 'app');
const DEMO_USER = 'demo';
const DEMO_PASS = 'demo';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon'
};

/* ------------------------------------------------------------------ */
/* Demo content                                                        */
/* ------------------------------------------------------------------ */
// Public test streams (checked Dec 2026). Live "channels" are HLS test streams.
const HLS = [
  'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
  'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_ts/master.m3u8',
  'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8',
  'https://demo.unified-streaming.com/k8s/live/stable/live.isml/.m3u8',
  'https://devstreaming-cdn.apple.com/videos/streaming/examples/bipbop_4x3/bipbop_4x3_variant.m3u8'
];
const MP4_LONG = [
  'https://media.w3.org/2010/05/video/movie_300.mp4',
  'https://download.blender.org/durian/trailer/sintel_trailer-720p.mp4',
  'https://media.w3.org/2010/05/sintel/trailer.mp4',
  'https://media.w3.org/2010/05/bunny/trailer.mp4'
];
const MP4_SHORT = [ // 10 second clips: handy to test "next episode"
  'https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/720/Big_Buck_Bunny_720_10s_1MB.mp4',
  'https://test-videos.co.uk/vids/jellyfish/mp4/h264/720/Jellyfish_720_10s_1MB.mp4',
  'https://test-videos.co.uk/vids/sintel/mp4/h264/720/Sintel_720_10s_1MB.mp4',
  'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4'
];

const LIVE_CATS = [
  { category_id: '1', category_name: 'Haber / News' },
  { category_id: '2', category_name: 'Spor / Sports' },
  { category_id: '3', category_name: 'Çocuk / Kids' },
  { category_id: '4', category_name: 'Müzik / Music' },
  { category_id: '5', category_name: 'Belgesel / Documentary' },
  { category_id: '9', category_name: 'XXX Adult 18+' } // hidden by default ("Hide adult categories")
];
const LIVE_NAMES = {
  1: ['Haber Merkezi', 'World News 24', 'Ekonomi TV', 'Gündem Plus', 'City News'],
  2: ['Spor Max', 'Futbol Arena', 'Basketbol HD', 'Sports One'],
  3: ['Çizgi Dünya', 'Kids Fun', 'Masal TV'],
  4: ['Müzik Kutusu', 'Türkü TV', 'Pop Hits', 'Klasik FM TV'],
  5: ['Doğa Belgesel', 'Tarih Kanalı', 'Ocean World'],
  9: ['Adult Test Channel']
};
const LIVE = [];
Object.keys(LIVE_NAMES).forEach((cat) => {
  LIVE_NAMES[cat].forEach((name) => {
    const n = LIVE.length + 1;
    LIVE.push({ num: n, name, stream_id: 100 + n, category_id: cat, url: HLS[n % HLS.length], hue: (n * 47) % 360 });
  });
});

const VOD_CATS = [
  { category_id: '11', category_name: 'Aksiyon / Action' },
  { category_id: '12', category_name: 'Komedi / Comedy' },
  { category_id: '13', category_name: 'Belgesel / Documentary' }
];
const MOVIES = [
  ['Steel Tears', '11', 2012, 'In a future Amsterdam, a group of scientists tries to save the world.', 0, 'm3u8'],
  ['Sintel', '11', 2010, 'A lonely young woman searches for a baby dragon she once cared for.', 1],
  ['The Bunny', '12', 2008, 'A large and lovable rabbit deals with three tiny bullies.', 3],
  ['Kayıp Ejderha', '11', 2010, 'Bir genç kadın, küçük ejderhasını bulmak için yola çıkar.', 2],
  ['Blue Ocean', '13', 2016, 'A slow, calm journey through the deep blue sea.', 0],
  ['Komik Tavşan', '12', 2008, 'Orman halkının en sevimli tavşanının komik maceraları.', 3],
  ['Mountains', '13', 2019, 'Beautiful mountains filmed over four seasons.', 0],
  ['Yaz Tatili', '12', 2021, 'Bir ailenin unutulmaz yaz tatili.', 1],
  // 5 audio languages + 4 subtitle languages: to test "Audio & subtitles"
  ['Angel One (languages)', '13', 2014, 'Test video with several audio languages and subtitles.', 0, 'm3u8',
    'https://storage.googleapis.com/shaka-demo-assets/angel-one-hls/hls.m3u8'],
  // an MP4 FILE with 2 audio tracks ("SoundHandler", Turkish + English) and 2 subtitle tracks inside (see test-mp4.js)
  ['Sintel (MP4 languages)', '11', 2010, 'MP4 file with Turkish and English audio and subtitles inside the file.', 0, 'mp4',
    'LOCAL:/mock/languages.mp4']
].map((m, i) => ({
  stream_id: 1000 + i, name: m[0], category_id: m[1], year: m[2], plot: m[3],
  url: m[6] || (m[5] === 'm3u8' ? HLS[2] : MP4_LONG[m[4] % MP4_LONG.length]), ext: m[5] || 'mp4', hue: (i * 61 + 20) % 360
}));

const SERIES_CATS = [
  { category_id: '21', category_name: 'Dram / Drama' },
  { category_id: '22', category_name: 'Çocuk / Kids' }
];
const SERIES = [
  ['Mahalle', '21', 2020, 'Bir İstanbul mahallesinde komşuların hikâyesi.', 3, 6],
  ['Kitchen Stories', '21', 2018, 'Every episode, a new family recipe and its story.', 2, 5],
  ['Little Explorers', '22', 2022, 'Two children explore nature in short episodes.', 2, 4]
].map((s, i) => ({ series_id: 500 + i, name: s[0], category_id: s[1], year: s[2], plot: s[3], seasons: s[4], eps: s[5], hue: (i * 90 + 200) % 360 }));

function episodesOf(series) {
  const out = {};
  let id = series.series_id * 100;
  for (let s = 1; s <= series.seasons; s++) {
    out[s] = [];
    for (let e = 1; e <= series.eps; e++) {
      id++;
      out[s].push({
        id: String(id), episode_num: e, season: s, title: `${series.name} ${s}x${e}`,
        container_extension: 'mp4', info: { duration_secs: 10, plot: 'Demo episode.' },
        _url: MP4_SHORT[(s + e) % MP4_SHORT.length]
      });
    }
  }
  return out;
}

function findEpisode(id) {
  for (const s of SERIES) {
    const eps = episodesOf(s);
    for (const k of Object.keys(eps)) for (const e of eps[k]) if (e.id === String(id)) return e;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */
function send(res, status, body, type, extra) {
  res.writeHead(status, Object.assign({ 'Content-Type': type || 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }, extra || {}));
  res.end(body);
}
function json(res, data) { send(res, 200, JSON.stringify(data), 'application/json; charset=utf-8'); }
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function base(req) { return `http://${req.headers.host}`; }
function img(req, kind, text, hue) { return `${base(req)}/mock/${kind}.svg?t=${encodeURIComponent(text)}&h=${hue}`; }

/* ------------------------------------------------------------------ */
/* Mock Xtream API                                                     */
/* ------------------------------------------------------------------ */
function mockApi(req, res, q) {
  const ok = q.get('username') === DEMO_USER && q.get('password') === DEMO_PASS;
  if (!ok) return json(res, { user_info: { auth: 0 } });
  const action = q.get('action');
  const cat = q.get('category_id');
  const now = Math.floor(Date.now() / 1000);
  switch (action) {
    case null:
    case '':
      return json(res, {
        user_info: { username: DEMO_USER, auth: 1, status: 'Active', exp_date: String(now + 30 * 86400), max_connections: '1', is_trial: '1' },
        server_info: { url: req.headers.host, timezone: 'Europe/Istanbul', timestamp_now: now }
      });
    case 'get_live_categories': return json(res, LIVE_CATS.map((c) => Object.assign({ parent_id: 0 }, c)));
    case 'get_vod_categories': return json(res, VOD_CATS);
    case 'get_series_categories': return json(res, SERIES_CATS);
    case 'get_live_streams':
      return json(res, LIVE.filter((c) => !cat || c.category_id === cat).map((c) => ({
        num: c.num, name: c.name, stream_type: 'live', stream_id: c.stream_id,
        stream_icon: c.num % 4 === 0 ? '' : img(req, 'logo', c.name, c.hue), // some without logo on purpose
        epg_channel_id: 'demo' + c.num, category_id: c.category_id
      })));
    case 'get_vod_streams':
      return json(res, MOVIES.filter((m) => !cat || m.category_id === cat).map((m) => ({
        num: m.stream_id, name: m.name, stream_type: 'movie', stream_id: m.stream_id,
        stream_icon: img(req, 'poster', m.name, m.hue), rating: '7.' + (m.stream_id % 10),
        added: String(now - m.stream_id), category_id: m.category_id, container_extension: m.ext
      })));
    case 'get_vod_info': {
      const m = MOVIES.find((x) => String(x.stream_id) === q.get('vod_id'));
      if (!m) return json(res, {});
      return json(res, {
        info: { movie_image: img(req, 'poster', m.name, m.hue), plot: m.plot, releasedate: `${m.year}-01-01`, genre: 'Demo', rating: '7.5', duration_secs: 300 },
        movie_data: { stream_id: m.stream_id, name: m.name, container_extension: m.ext }
      });
    }
    case 'get_series':
      return json(res, SERIES.filter((s) => !cat || s.category_id === cat).map((s) => ({
        series_id: s.series_id, name: s.name, cover: img(req, 'poster', s.name, s.hue), plot: s.plot,
        releaseDate: `${s.year}-05-01`, rating: '8.1', category_id: s.category_id
      })));
    case 'get_series_info': {
      const s = SERIES.find((x) => String(x.series_id) === q.get('series_id'));
      if (!s) return json(res, { episodes: {} });
      const eps = episodesOf(s);
      Object.keys(eps).forEach((k) => eps[k].forEach((e) => { delete e._url; }));
      return json(res, {
        seasons: Object.keys(eps).map((n) => ({ season_number: Number(n), name: `Season ${n}` })),
        info: { name: s.name, cover: img(req, 'poster', s.name, s.hue), plot: s.plot, genre: 'Demo', releaseDate: `${s.year}-05-01`, rating: '8.1' },
        episodes: eps
      });
    }
    case 'get_short_epg': {
      const hour = Math.floor(now / 3600) * 3600;
      const id = Number(q.get('stream_id'));
      const shows = ['Ana Haber', 'Morning Show', 'Belgesel Saati', 'Film: Demo', 'Spor Özetleri', 'Music Hour'];
      const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
      return json(res, {
        epg_listings: [0, 1, 2].map((i) => ({
          id: String(i), title: b64(shows[(id + i) % shows.length]), description: b64('Demo program'),
          start_timestamp: String(hour + i * 3600), stop_timestamp: String(hour + (i + 1) * 3600)
        }))
      });
    }
    default:
      return json(res, []);
  }
}

function mockM3u(req, res, q) {
  if (q.get('username') !== DEMO_USER || q.get('password') !== DEMO_PASS) return send(res, 403, 'Forbidden');
  const b = base(req);
  const lines = ['#EXTM3U'];
  LIVE.forEach((c) => {
    const cat = LIVE_CATS.find((x) => x.category_id === c.category_id).category_name;
    lines.push(`#EXTINF:-1 tvg-id="demo${c.num}" tvg-name="${c.name}" tvg-logo="${img(req, 'logo', c.name, c.hue)}" group-title="${cat}",${c.name}`);
    lines.push(`${b}/live/${DEMO_USER}/${DEMO_PASS}/${c.stream_id}.m3u8`);
  });
  MOVIES.forEach((m) => {
    const cat = VOD_CATS.find((x) => x.category_id === m.category_id).category_name;
    lines.push(`#EXTINF:-1 tvg-name="${m.name}" tvg-logo="${img(req, 'poster', m.name, m.hue)}" group-title="${cat}",${m.name}`);
    lines.push(`${b}/movie/${DEMO_USER}/${DEMO_PASS}/${m.stream_id}.${m.ext}`);
  });
  // series episodes, written the way IPTV panels do it: "Name S01 E02" + a /series/ link
  const pad = (n) => String(n).padStart(2, '0');
  SERIES.forEach((s) => {
    const cat = SERIES_CATS.find((x) => x.category_id === s.category_id).category_name;
    const eps = episodesOf(s);
    Object.keys(eps).forEach((sn) => eps[sn].forEach((e) => {
      const title = `${s.name} S${pad(sn)} E${pad(e.episode_num)}`;
      lines.push(`#EXTINF:-1 tvg-name="${title}" tvg-logo="${img(req, 'poster', s.name, s.hue)}" group-title="${cat}",${title}`);
      lines.push(`${b}/series/${DEMO_USER}/${DEMO_PASS}/${e.id}.${e.container_extension}`);
    }));
  });
  send(res, 200, lines.join('\n') + '\n', 'audio/x-mpegurl; charset=utf-8');
}

function mockStream(req, res, kind, user, pass, id) {
  if (user !== DEMO_USER || pass !== DEMO_PASS) return send(res, 403, 'Forbidden');
  let target = null;
  if (kind === 'live') { const c = LIVE.find((x) => String(x.stream_id) === id); target = c && c.url; }
  if (kind === 'movie') { const m = MOVIES.find((x) => String(x.stream_id) === id); target = m && m.url; }
  if (kind === 'series') { const e = findEpisode(id); target = e && e._url; }
  if (!target) return send(res, 404, 'Not found');
  if (target.indexOf('LOCAL:') === 0) target = base(req) + target.slice(6);
  send(res, 302, '', 'text/plain', { Location: target });
}

function mockImage(res, kind, q) {
  const t = q.get('t') || '?';
  const hue = Number(q.get('h')) || 200;
  const wide = kind === 'logo';
  const w = wide ? 320 : 300, hgt = wide ? 200 : 450;
  const words = t.split(' ');
  const lines = [];
  words.forEach((wd) => { if (lines.length && (lines[lines.length - 1] + ' ' + wd).length <= 12) lines[lines.length - 1] += ' ' + wd; else lines.push(wd); });
  const fs_ = wide ? 40 : 44;
  const startY = hgt / 2 - ((lines.length - 1) * fs_ * 1.15) / 2 + fs_ / 3;
  const text = lines.map((l, i) => `<text x="50%" y="${startY + i * fs_ * 1.15}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="bold" font-size="${fs_}" fill="#fff">${esc(l)}</text>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hgt}" viewBox="0 0 ${w} ${hgt}">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},65%,45%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360},70%,22%)"/></linearGradient></defs>` +
    `<rect width="100%" height="100%" rx="${wide ? 24 : 0}" fill="url(#g)"/>${text}</svg>`;
  send(res, 200, svg, 'image/svg+xml', { 'Cache-Control': 'max-age=3600' });
}

/* ------------------------------------------------------------------ */
/* CORS proxy (desktop browser testing only)                          */
/* ------------------------------------------------------------------ */
function proxy(req, res, target, depth) {
  depth = depth || 0;
  if (!target || !/^https?:\/\//i.test(target)) return send(res, 400, 'Missing or bad ?url=');
  let u;
  try { u = new URL(target); } catch (e) { return send(res, 400, 'Bad url'); }
  const mod = u.protocol === 'https:' ? https : http;
  const headers = { 'User-Agent': 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/68.0 Safari/537.36' };
  if (req.headers.range) headers.Range = req.headers.range;
  const up = mod.get(u, { headers }, (r) => {
    if ([301, 302, 303, 307, 308].includes(r.statusCode) && r.headers.location && depth < 6) {
      r.resume();
      return proxy(req, res, new URL(r.headers.location, target).toString(), depth + 1);
    }
    const ct = String(r.headers['content-type'] || '');
    const maybePlaylist = /mpegurl/i.test(ct) || /\.m3u8?$/i.test(u.pathname);
    if (maybePlaylist) {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => {
        let body = Buffer.concat(chunks).toString('utf8');
        // HLS playlists: make segment / variant links go through the proxy too
        if (/#EXT-X-/.test(body)) {
          const abs = (s) => '/proxy?url=' + encodeURIComponent(new URL(s, target).toString());
          body = body.split(/\r?\n/).map((line) => {
            if (!line.trim()) return line;
            if (line[0] !== '#') return abs(line.trim());
            return line.replace(/URI="([^"]+)"/g, (m, p1) => `URI="${abs(p1)}"`);
          }).join('\n');
        }
        send(res, r.statusCode, body, ct || 'application/vnd.apple.mpegurl', { 'Access-Control-Allow-Origin': '*' });
      });
      return;
    }
    const pass = { 'Access-Control-Allow-Origin': '*' };
    ['content-type', 'content-length', 'content-range', 'accept-ranges'].forEach((h) => { if (r.headers[h]) pass[h] = r.headers[h]; });
    res.writeHead(r.statusCode, pass);
    r.pipe(res);
  });
  up.setTimeout(45000, () => up.destroy(new Error('timeout')));
  up.on('error', (e) => { if (!res.headersSent) send(res, 502, 'Proxy error: ' + e.message); else res.end(); });
  req.on('close', () => up.destroy());
}

/* ------------------------------------------------------------------ */
/* static files                                                        */
/* ------------------------------------------------------------------ */
/** A file with Range support (video players ask for parts of the file). */
function serveRange(req, res, file, type) {
  const total = fs.statSync(file).size;
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  const head = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Range' };
  if (!m) { res.writeHead(200, Object.assign(head, { 'Content-Length': total })); return fs.createReadStream(file).pipe(res); }
  let start = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2]));
  let end = m[1] && m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
  if (start >= total || start > end) { res.writeHead(416, { 'Content-Range': 'bytes */' + total }); return res.end(); }
  res.writeHead(206, Object.assign(head, { 'Content-Range': 'bytes ' + start + '-' + end + '/' + total, 'Content-Length': end - start + 1 }));
  fs.createReadStream(file, { start, end }).pipe(res);
}

function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(APP_DIR, rel));
  if (!file.startsWith(APP_DIR)) return send(res, 403, 'Forbidden');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found');
    send(res, 200, data, MIME[path.extname(file).toLowerCase()] || 'application/octet-stream');
  });
}

/* ------------------------------------------------------------------ */
const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  let u;
  try { u = new URL(req.url, 'http://localhost'); } catch (e) { return send(res, 400, 'Bad request'); }
  const p = u.pathname;
  if (p === '/__dev') return json(res, { dev: true });
  if (p === '/proxy') return proxy(req, res, u.searchParams.get('url'));
  if (p === '/player_api.php') return mockApi(req, res, u.searchParams);
  if (p === '/get.php') return mockM3u(req, res, u.searchParams);
  if (p === '/demo.m3u') return mockM3u(req, res, new URLSearchParams({ username: DEMO_USER, password: DEMO_PASS }));
  let m = /^\/(live|movie|series)\/([^/]+)\/([^/]+)\/(\d+)\.\w+$/.exec(p);
  if (m) return mockStream(req, res, m[1], decodeURIComponent(m[2]), decodeURIComponent(m[3]), m[4]);
  if (p === '/mock/languages.mp4') {
    return testMp4.ensure().then((file) => serveRange(req, res, file, 'video/mp4'), (e) => send(res, 502, 'Could not make the test video: ' + e.message));
  }
  m = /^\/mock\/(logo|poster)\.svg$/.exec(p);
  if (m) return mockImage(res, m[1], u.searchParams);
  return serveStatic(req, res, p);
});

server.listen(PORT, '0.0.0.0', () => {
  const ips = [];
  Object.values(os.networkInterfaces()).forEach((list) => (list || []).forEach((a) => {
    if (a.family === 'IPv4' && !a.internal) ips.push(a.address);
  }));
  console.log('');
  console.log('  Peder IPTV dev server');
  console.log(`  App in this computer's browser:  http://localhost:${PORT}`);
  console.log('');
  console.log('  Demo login (Username & password):');
  console.log(`    Server:   http://localhost:${PORT}   (on the TV use: ${ips.map((ip) => `http://${ip}:${PORT}`).join('  or  ') || 'your computer IP'})`);
  console.log(`    Username: ${DEMO_USER}`);
  console.log(`    Password: ${DEMO_PASS}`);
  console.log(`  Demo playlist link (M3U):  http://localhost:${PORT}/demo.m3u`);
  console.log('');
});
