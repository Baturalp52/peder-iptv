/*
 * Full-screen player for live channels, movies and episodes.
 *  Live:  ▲▼ / P+ P-  change channel, number keys jump to a channel, OK shows info.
 *  Video: OK pause/play, ◀▶ move along the progress bar (hold to go faster; it jumps when you let go), ⏪⏩ 1 min.
 *         ▼ goes to the small buttons next to the bar (play/pause, audio & subtitles),
 *         ▲ goes to the buttons above the bar (Episodes on the left, Next episode on the right).
 *  Near the end of an episode the "Next episode" button lights up and gets the focus; nothing starts by itself.
 *  Magic Remote: point and click the buttons, click or drag on the progress bar, click the picture to pause.
 *  The position is saved every 10 s.
 */
Screens.player = function (opts) {
  'use strict';
  var h = U.h;
  var HLS_JS = 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js'; // desktop browser testing only

  var queue = opts.queue && opts.queue.length ? opts.queue : [opts.item];
  var index = opts.index || 0;
  if (queue[index] !== opts.item) { var found = queue.indexOf(opts.item); index = found >= 0 ? found : 0; }
  var item = queue[index];

  // Android: ExoPlayer draws the picture under the page (android/web/android.js); webOS / browsers: <video>
  var video = window.NativeVideo ? window.NativeVideo.create() : h('video', { class: 'video' });
  video.autoplay = true;
  video.preload = 'auto';

  /* ---------- elements ---------- */
  var logoBox = h('div', { class: 'p-logo' });
  var titleEl = h('div', { class: 'p-title' });
  var subEl = h('div', { class: 'p-sub' });
  var epgEl = h('div', { class: 'p-epg' });

  // row above the bar: Episodes (left) ... Next episode (right). Live: previous / next channel.
  var btnEpisodes = UI.button(T('episodes'), 'list', function () { openEpisodes(); }, 'p-btn');
  var nextFill = h('i');
  var btnNext = UI.button(T('nextEp'), 'next', function () { playNext(); }, 'p-btn p-next');
  btnNext.appendChild(h('div', { class: 'p-nextbar' }, nextFill));
  var btnPrevCh = UI.button(T('prevChannel'), 'up', function () { zap(-1); }, 'p-btn');
  var btnNextCh = UI.button(T('nextChannel'), 'down', function () { zap(1); }, 'p-btn');
  var btnChannels = UI.button(T('channels'), 'list', function () { openChannels(); }, 'p-btn');
  var topRow = h('div', { class: 'p-actions' }, btnEpisodes, btnPrevCh, btnNextCh, h('div', { class: 'spacer' }), btnChannels, btnNext);

  // the bar row: [play/pause] [audio & subtitles] 0:12 ━━━━━●━━━━ 45:00
  var ppBtn = h('div', { class: 'p-icon focusable', role: 'button', action: function () { togglePause(true); } }, UI.icon('pause'));
  var tracksBtn = h('div', { class: 'p-icon focusable hidden', role: 'button', action: function () { openTracks(); } }, UI.icon('subtitles'));
  var timeCur = h('span', { class: 'p-time' });
  var timeDur = h('span', { class: 'p-time' });
  var barFill = h('i', { class: 'p-fill' });
  var thumb = h('div', { class: 'p-thumb' });
  var bubble = h('div', { class: 'p-bubble hidden' });
  var bar = h('div', { class: 'p-bar' }, h('div', { class: 'p-track' }, barFill), thumb, bubble);
  var barRow = h('div', { class: 'p-progress' }, ppBtn, tracksBtn, timeCur, bar, timeDur);

  var hintEl = h('div', { class: 'p-hint' });
  var leftEl = h('div', { class: 'p-left' });
  var bottomRow = h('div', { class: 'p-bottomrow' }, hintEl, h('div', { class: 'spacer' }), leftEl);

  var errText = h('div', { class: 'p-err-title' });
  var errBtns = h('div', { class: 'd-actions', 'data-group': 'perr' },
    UI.button(T('tryAgain'), 'refresh', function () { retry(); }, 'primary big'),
    UI.button(T('back'), 'back', function () { exit(); }, 'big'));
  var errorBox = h('div', { class: 'p-error hidden' }, errText, h('div', { class: 'p-err-hint', text: T('errorHint') }), errBtns);
  var numBox = h('div', { class: 'p-num hidden' });
  var panelEl = h('div', { class: 'p-panel hidden' });
  var loadMsg = h('div', { class: 'p-loadmsg' });

  var el = h('div', { class: 'player loading' },
    video,
    h('div', { class: 'ov ov-top' },
      UI.button(T('back'), 'back', function () { exit(); }, 'p-btn p-backbtn'),
      logoBox, h('div', { class: 'p-titles' }, titleEl, subEl), h('div', { class: 'spacer' }), UI.clock()),
    h('div', { class: 'p-center' }, h('div', { class: 'spinner' }), loadMsg, h('div', { class: 'p-pause' }, UI.icon('pause'))),
    h('div', { class: 'ov ov-bottom' }, epgEl, topRow, barRow, bottomRow),
    panelEl, errorBox, numBox);

  /* ---------- state ---------- */
  var hls = null;
  var currentUrl = '';
  var attachedAt = 0;          // when the current stream was opened
  var started = false;         // has the current stream shown a picture yet?
  var triedAlt = false;
  var retries = 0;
  var pendingStart = 0;
  var lastSave = 0;
  var ovTimer = null;
  var numBuf = '', numTimer = null;
  var epgReq = 0;
  var destroyed = false;
  var lastPos = -1, lastMove = Date.now();
  var watchTimer = null;
  var scrub = null;            // { t: target seconds, n: presses in a row, last: time of last press }
  var scrubTimer = null;
  var dragging = false;
  var lastOk = 0;
  var panel = null;            // { items: [] } while a side panel is open
  var prefsDone = { audio: false, sub: false };
  var lastTrackCheck = 0;
  var soonDismissed = false;   // BACK hid the "next episode" highlight for this episode
  // what the TV's own media player says about the tracks inside the file (webOS only, see webos-media.js)
  var tvWatch = null, tvTracks = null, tvRaw = null, tvSel = { audio: 0, sub: -1 };
  // subtitles inside MP4 files, read by the app itself (see mp4-subs.js)
  var mp4Info = null, mp4Req = 0, mp4Sel = -1, mp4Loader = null, ownTracks = [];

  function isLive() { return item.type === 'live'; }
  function errorVisible() { return !errorBox.classList.contains('hidden'); }
  function canSeek() { return !isLive() && isFinite(video.duration) && video.duration > 0; }
  function isSoon() { return el.classList.contains('end-soon'); }
  function shown(b) { return !b.classList.contains('hidden'); }

  function setIcon(btn, iconName) {
    var old = btn.querySelector('.icon');
    if (old) btn.replaceChild(UI.icon(iconName), old);
  }

  /* ---------- overlay ---------- */
  function showOverlay(ms) {
    el.classList.add('show-ov');
    updateTime();
    clearTimeout(ovTimer);
    if (ms !== 0) ovTimer = setTimeout(hideOverlay, ms || (inControls() ? 8000 : 5000));
  }
  function hideOverlay() {
    if (panel || dragging || scrub) { showOverlay(); return; }
    if (video.paused && !isLive()) return;
    el.classList.remove('show-ov');
    // the lit "Next episode" button stays on screen (and keeps the focus); other buttons let go of it
    if (inControls() && !(isSoon() && Nav.current() === btnNext)) Nav.blur();
  }

  function updateControls() {
    var ep = item.type === 'episode';
    btnEpisodes.classList.toggle('hidden', !ep || queue.length < 2);
    btnNext.classList.toggle('hidden', !ep || !queue[index + 1]);
    btnPrevCh.classList.toggle('hidden', !isLive() || queue.length < 2);
    btnNextCh.classList.toggle('hidden', !isLive() || queue.length < 2);
    btnChannels.classList.toggle('hidden', !isLive() || queue.length < 2);
    ppBtn.classList.toggle('hidden', isLive());
    refreshTrackButton();
  }
  function updateHint() {
    if (isLive()) return;
    hintEl.textContent = visibleRow(topRow).length || shown(tracksBtn) ? T('hintVod') : T('hintVodShort');
  }

  function updateInfo() {
    U.clear(logoBox);
    if (isLive()) {
      logoBox.appendChild(UI.picture(item.logo, item.name, 'row-logo'));
      titleEl.textContent = item.name;
      subEl.textContent = item.num ? T('channel') + ' ' + item.num : '';
      hintEl.textContent = T('hintLive');
    } else if (item.type === 'episode') {
      titleEl.textContent = item.seriesName || item.name;
      subEl.textContent = T('seasonEpisode', { s: item.season, e: item.episode }) + (item.name ? '  ·  ' + item.name : '');
    } else {
      titleEl.textContent = item.name;
      subEl.textContent = '';
    }
    logoBox.classList.toggle('hidden', !isLive());
    barRow.classList.toggle('hidden', isLive());
    leftEl.classList.toggle('hidden', isLive());
    epgEl.classList.toggle('hidden', !isLive());
    epgEl.textContent = '';
    paintBar(0, 0);
    timeCur.textContent = timeDur.textContent = leftEl.textContent = '';
    updateControls();
    updateHint();
  }

  function loadEpg() {
    if (!isLive() || !Api.isXtream()) return;
    var my = ++epgReq;
    var it = item;
    Api.shortEpg(it.id).then(function (list) {
      if (my !== epgReq || destroyed) return;
      U.clear(epgEl);
      list.slice(0, 2).forEach(function (p, i) {
        var tm = U.clockTime(new Date(p.start)) + ' – ' + U.clockTime(new Date(p.end));
        epgEl.appendChild(h('div', { class: 'epg-line' + (i === 0 ? ' now' : '') },
          h('span', { class: 'epg-when', text: i === 0 ? T('now') : T('next') }),
          h('span', { class: 'epg-time', text: tm }),
          h('span', { class: 'epg-title', text: p.title })));
      });
    }, function () { /* no guide, fine */ });
  }

  /* ---------- "Next episode" lights up near the end ---------- */
  /** The end titles usually take the last 1–2 minutes. Servers don't say where they start, so we use the last 90 s
      (or the last 15% of a short video). */
  function soonWindow(dur) { return Math.min(90, dur * 0.15); }

  function updateSoon() {
    var next = item.type === 'episode' ? queue[index + 1] : null;
    var dur = video.duration, cur = scrub ? scrub.t : video.currentTime;
    var on = !!next && !soonDismissed && !panel && !errorVisible() && isFinite(dur) && dur > 0 &&
      (video.ended || dur - cur <= soonWindow(dur));
    if (on) {
      if (!isSoon()) {
        el.classList.add('end-soon');
        btnNext.classList.add('primary');
        btnNext.querySelector('.btn-label').textContent = T('nextEpBtn', { ep: T('seasonEpisode', { s: next.season, e: next.episode }) });
        if (!inControls()) Nav.focus(btnNext, { noScroll: true });
      }
      nextFill.style.width = (video.ended ? 100 : Math.max(0, Math.min(100, (1 - (dur - cur) / soonWindow(dur)) * 100))) + '%';
    } else if (isSoon()) {
      endSoon();
    }
  }
  function endSoon() {
    el.classList.remove('end-soon');
    btnNext.classList.remove('primary');
    btnNext.querySelector('.btn-label').textContent = T('nextEp');
    if (Nav.current() === btnNext && !el.classList.contains('show-ov')) Nav.blur();
  }

  /* ---------- progress bar ---------- */
  function paintBar(t, dur) {
    var pct = dur > 0 ? Math.max(0, Math.min(100, t / dur * 100)) : 0;
    barFill.style.width = pct + '%';
    thumb.style.left = pct + '%';
  }

  function updateTime() {
    if (isLive()) return;
    var cur = video.currentTime || 0, dur = video.duration;
    var at = scrub ? scrub.t : cur;
    timeCur.textContent = U.fmtTime(cur);
    if (dur && isFinite(dur)) {
      timeDur.textContent = U.fmtTime(dur);
      paintBar(at, dur);
      var rem = Math.max(0, dur - at);
      leftEl.textContent = T('timeLeft', { time: I18n.duration(rem) }) + '   ·   ' +
        T('endsAt', { time: U.clockTime(new Date(Date.now() + rem * 1000)) });
    }
  }

  function showBubble(t) {
    var dur = video.duration;
    bubble.textContent = U.fmtTime(t);
    bubble.style.left = (dur > 0 ? Math.max(0, Math.min(100, t / dur * 100)) : 0) + '%';
    bubble.classList.remove('hidden');
  }
  function hideBubble() { bubble.classList.add('hidden'); }

  /** Remote: each ◀▶ press moves the target; holding the key goes faster. The video jumps when you stop. */
  function scrubBy(delta) {
    if (!canSeek()) { showOverlay(); return; }
    var now = Date.now();
    if (!scrub) scrub = { t: video.currentTime || 0, n: 0, last: 0 };
    scrub.n = now - scrub.last < 600 ? scrub.n + 1 : 0;
    scrub.last = now;
    var speed = scrub.n > 14 ? 6 : scrub.n > 6 ? 3 : 1;
    scrubTo(scrub.t + delta * speed);
    clearTimeout(scrubTimer);
    scrubTimer = setTimeout(commitScrub, 900);
  }

  function scrubTo(t) {
    if (!canSeek()) return;
    if (!scrub) scrub = { t: 0, n: 0, last: 0 };
    scrub.t = Math.max(0, Math.min(video.duration - 2, t));
    bar.classList.add('scrubbing');
    showBubble(scrub.t);
    updateTime();
    showOverlay();
  }

  function commitScrub() {
    clearTimeout(scrubTimer);
    if (!scrub) return;
    var t = scrub.t;
    scrub = null;
    bar.classList.remove('scrubbing');
    hideBubble();
    try { video.currentTime = t; } catch (e) { /* ignore */ }
    updateTime();
    updateSoon();
    showOverlay();
  }

  // Magic Remote / mouse: click or drag on the bar; hovering shows the time under the pointer.
  function timeAt(e) {
    var r = bar.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (video.duration || 0);
  }
  bar.addEventListener('mousedown', function (e) {
    if (!canSeek()) return;
    e.preventDefault();
    dragging = true;
    scrubTo(timeAt(e));
  });
  bar.addEventListener('mousemove', function (e) { if (!dragging && canSeek()) showBubble(timeAt(e)); });
  bar.addEventListener('mouseleave', function () { if (!dragging && !scrub) hideBubble(); });
  el.addEventListener('mousemove', function (e) {
    showOverlay();
    if (dragging) scrubTo(timeAt(e));
  });
  function endDrag() { if (dragging) { dragging = false; commitScrub(); } }
  el.addEventListener('mouseup', endDrag);
  el.addEventListener('mouseleave', endDrag);
  // clicking the picture = OK
  video.addEventListener('click', function () { okPressed(); });

  /* ---------- media ---------- */
  function needsHlsJs(url) {
    // Desktop browsers: use hls.js for HLS, so audio / subtitle choices work there too. The TV plays HLS itself.
    return !U.isWebOS && !window.NativeVideo && /\.m3u8($|\?)/i.test(url) && (!!window.MediaSource || !video.canPlayType('application/vnd.apple.mpegurl'));
  }

  function cleanupMedia() {
    if (hls) { try { hls.destroy(); } catch (e) { /* ignore */ } hls = null; }
    video.removeAttribute('src');
    try { video.load(); } catch (e) { /* ignore */ }
  }

  function attach(url) {
    currentUrl = url;
    attachedAt = Date.now();
    started = false;
    el.classList.add('loading'); // before cleanup: the 'pause' event it fires is ignored while loading
    loadMsg.textContent = '';
    cleanupMedia();
    lastMove = Date.now(); lastPos = -1;
    stopTvWatch();
    stopMp4();
    refreshTrackButton();
    if (needsHlsJs(url)) {
      var go = function () {
        if (destroyed || currentUrl !== url) return;
        if (!window.Hls || !window.Hls.isSupported()) { video.src = url; playSafe(); return; }
        var E = window.Hls.Events;
        // start as soon as the first piece is there; don't buffer more than needed
        hls = new window.Hls({ startFragPrefetch: true, maxBufferLength: 20, startPosition: pendingStart > 0 ? pendingStart : -1 });
        hls.on(E.ERROR, function (ev, d) { if (d && d.fatal) onError(); });
        [E.MANIFEST_PARSED, E.AUDIO_TRACKS_UPDATED, E.SUBTITLE_TRACKS_UPDATED, E.AUDIO_TRACK_SWITCHED].forEach(function (name) {
          hls.on(name, function () { setTimeout(onTracksChanged, 0); });
        });
        hls.loadSource(U.proxify(url));
        hls.attachMedia(video);
        playSafe();
      };
      if (window.Hls) go(); else U.loadScript(HLS_JS).then(go, function () { video.src = url; playSafe(); });
      return;
    }
    // Movies / episodes continuing in the middle: ask for that point straight away (#t=…),
    // so the TV does not first load the beginning and then jump.
    var src = url;
    if (!isLive() && pendingStart > 0 && url.indexOf('#') < 0) src += '#t=' + Math.floor(pendingStart);
    video.src = src;
    playSafe();
  }

  function playSafe() {
    var p = video.play();
    if (p && p.catch) p.catch(function () { /* autoplay can be refused; ignore */ });
  }

  function startItem(it, startAt) {
    saveProgress();
    if (scrub) { scrub = null; clearTimeout(scrubTimer); bar.classList.remove('scrubbing'); hideBubble(); }
    item = it;
    triedAlt = false;
    retries = 0;
    prefsDone = { audio: false, sub: false };
    soonDismissed = false;
    endSoon();
    pendingStart = startAt > 0 ? startAt : 0;
    hideError();
    updateInfo();
    showOverlay();
    attach(Api.streamUrl(item));
    Store.addHistory(item);
    loadEpg();
  }

  function playIndex(i) {
    if (!queue[i]) return;
    closePanel();
    index = i;
    var p = Store.progress(Store.key(queue[i]));
    var at = p && !p.w && p.p > 0 ? p.p : 0;
    if (Nav.current() === btnNext || Nav.current() === btnEpisodes) Nav.blur();
    startItem(queue[i], at);
    if (at > 0) UI.toast(T('continuingFrom', { time: U.fmtTime(at) }));
    if (opts.onChange) opts.onChange(index, queue[index]);
  }

  function playNext() { if (!destroyed && queue[index + 1]) playIndex(index + 1); }

  /** Where to continue after a reload: keep the position of a movie / episode. */
  function keepPosition() {
    if (!isLive() && !pendingStart && video.currentTime > 0) pendingStart = video.currentTime;
  }

  function retry() {
    hideError();
    triedAlt = false;
    retries = 0;
    keepPosition();
    attach(Api.streamUrl(item));
  }

  function onError() {
    if (destroyed || !currentUrl) return;
    if (started && !video.error && video.readyState >= 3) return; // it is playing fine after all
    if (!triedAlt && Api.hasAltStream(item)) {
      triedAlt = true;
      attach(Api.streamUrl(item, true));
      return;
    }
    if (retries < 2) {
      retries++;
      var url = currentUrl;
      keepPosition();
      setTimeout(function () { if (!destroyed && currentUrl === url) attach(url); }, 1500 * retries);
      return;
    }
    showError();
  }

  function showError() {
    closePanel();
    endSoon();
    el.classList.remove('loading');
    errText.textContent = isLive() ? T('liveError') : T('playError');
    errorBox.classList.remove('hidden');
    showOverlay(0);
    Nav.focus(errBtns.firstChild);
    // the stream is left open: if it starts after all, the message goes away by itself
  }
  function hideError() {
    if (errorBox.contains(Nav.current())) Nav.blur();
    errorBox.classList.add('hidden');
  }

  function saveProgress() {
    if (!item || isLive()) return;
    var dur = video.duration, cur = video.currentTime;
    if (dur && isFinite(dur) && cur > 0) Store.setProgress(Store.key(item), cur, dur);
  }

  /* ---------- audio & subtitles ---------- */
  /**
   * A name people understand: the language ("Türkçe"), plus the track's own name only if it says something
   * ("English – Commentary"). Technical names that files often carry are ignored: "SoundHandler",
   * "GPAC ISO Audio Handler", "stream_4", "Track 2", "eng"…
   */
  function trackLabel(name, lang, i) {
    name = String(name || '').trim();
    var ln = I18n.langName(lang);
    var junk = !name || /handler/i.test(name) || /^core media/i.test(name) || /^iso media/i.test(name) ||
      /^(stream|track|audio|sound|sub|subs|subtitle|subtitles|text|und|unknown|default|video)?[\s_#-]*\d*$/i.test(name) ||
      (lang && name.toLowerCase() === String(lang).toLowerCase()) || (!!ln && I18n.langName(name) === ln);
    if (ln) return junk || name.toLowerCase().indexOf(ln.toLowerCase()) >= 0 ? ln : ln + ' – ' + name;
    if (!junk) return name;
    return lang && lang !== 'und' ? String(lang).toUpperCase() : T('trackN', { n: i + 1 });
  }
  function numberDuplicates(list) {
    var seen = {};
    list.forEach(function (t) {
      seen[t.label] = (seen[t.label] || 0) + 1;
      if (seen[t.label] > 1) t.label += ' (' + seen[t.label] + ')';
    });
    return list;
  }

  function isMp4File() {
    // Android: ExoPlayer shows the subtitles inside MP4 files itself (android/web/android.js)
    return !isLive() && !hls && !window.NativeVideo && /\.(mp4|m4v|mov)($|[?#])/i.test(currentUrl);
  }
  function stopMp4() {
    mp4Req++;
    if (mp4Loader) mp4Loader.stop();
    mp4Loader = null; mp4Info = null; mp4Sel = -1;
    ownTracks.forEach(function (t) { t.track.mode = 'disabled'; });
  }
  /** Read the index of an MP4 file once (a few KB), to find its subtitles and the languages of its audio. */
  function readMp4() {
    if (!isMp4File() || mp4Info || mp4Req < 0) return;
    var my = ++mp4Req, url = currentUrl.split('#')[0];
    mp4Info = { audio: [], subs: [], loading: true };
    Mp4Subs.read(url).then(function (info) {
      if (my !== mp4Req || destroyed) return;
      mp4Info = info;
      if (window.console && console.info) console.info('[tracks] MP4 file index:', info.audio.length + ' audio,', info.subs.length + ' subtitles');
      onTracksChanged();
    }, function (e) {
      if (my !== mp4Req) return;
      mp4Info = { audio: [], subs: [], error: String(e && e.message) };
    });
  }
  /** Our own subtitle track for MP4 subtitle number i (made once, reused). */
  function ownTrack(i, sub, label) {
    var url = currentUrl.split('#')[0];
    for (var k = 0; k < ownTracks.length; k++) if (ownTracks[k].url === url && ownTracks[k].i === i) return ownTracks[k];
    var tr = video.addTextTrack('subtitles', label, sub.lang || '');
    tr._own = true;
    var o = { url: url, i: i, track: tr, loader: new Mp4Subs.Loader(url, sub, tr) };
    ownTracks.push(o);
    return o;
  }
  function showMp4Sub(i, label) {
    ownTracks.forEach(function (t) { t.track.mode = 'disabled'; });
    if (mp4Loader) mp4Loader.stop();
    mp4Loader = null;
    mp4Sel = i;
    if (i < 0 || !mp4Info || !mp4Info.subs[i]) return;
    var o = ownTrack(i, mp4Info.subs[i], label);
    o.loader.stopped = false;
    o.track.mode = 'showing';
    mp4Loader = o.loader;
    mp4Loader.tick(video.currentTime || 0);
  }

  function stopTvWatch() {
    if (tvWatch) tvWatch.stop();
    tvWatch = null; tvTracks = null; tvRaw = null; tvSel = { audio: 0, sub: -1 };
  }
  /** On the TV: ask its media player which audio tracks and subtitles are inside the file. */
  function watchTv() {
    if (tvWatch || !U.isWebOS || !WebOSMedia.available() || !video.mediaId) return;
    tvWatch = WebOSMedia.watch(video.mediaId, function (info, raw) {
      tvTracks = info; tvRaw = raw;
      if (window.console && console.info) console.info('[tracks] TV media player:', JSON.stringify(raw).slice(0, 3000));
      onTracksChanged();
    });
  }

  /** What the video offers: { audio: [{id, label, lang, on}], subs: [...] } */
  function getTracks() {
    var audio = [], subs = [], i;
    if (hls) {
      (hls.audioTracks || []).forEach(function (t, j) {
        audio.push({ id: j, label: trackLabel(t.name, t.lang, j), lang: t.lang || '', on: hls.audioTrack === j });
      });
      (hls.subtitleTracks || []).forEach(function (t, j) {
        subs.push({ id: j, label: trackLabel(t.name, t.lang, j), lang: t.lang || '', on: hls.subtitleTrack === j && hls.subtitleDisplay !== false });
      });
    } else {
      var at = video.audioTracks;
      if (at) for (i = 0; i < at.length; i++) {
        // no language from the browser: take it from the file's own index (same order)
        var al = at[i].language || (mp4Info && mp4Info.audio[i] ? mp4Info.audio[i].lang : '');
        audio.push({ id: i, label: trackLabel(at[i].label, al, i), lang: al, on: !!at[i].enabled });
      }
      var tt = video.textTracks;
      if (tt) for (i = 0; i < tt.length; i++) {
        if ((tt[i].kind !== 'subtitles' && tt[i].kind !== 'captions') || tt[i]._own) continue;
        subs.push({ id: i, label: trackLabel(tt[i].label, tt[i].language, subs.length), lang: tt[i].language || '', on: tt[i].mode === 'showing' });
      }
      // the browser did not list them, but the TV's media player did (tracks inside MKV / MP4 files)
      if (tvTracks) {
        if (!audio.length) tvTracks.audio.forEach(function (t, j) { audio.push({ id: t.index, tv: true, label: trackLabel('', t.lang, j), lang: t.lang, on: t.index === tvSel.audio }); });
        if (!subs.length) tvTracks.subs.forEach(function (t, j) { subs.push({ id: t.index, tv: true, label: trackLabel('', t.lang, j), lang: t.lang, on: t.index === tvSel.sub }); });
      }
      // subtitles inside an MP4 file, which the browser does not show: the app shows them itself
      if (!subs.length && mp4Info && mp4Info.subs.length) {
        mp4Info.subs.forEach(function (t, j) { subs.push({ id: j, mp4: true, label: trackLabel(t.name, t.lang, j), lang: t.lang, on: j === mp4Sel }); });
      }
    }
    return { audio: numberDuplicates(audio), subs: numberDuplicates(subs) };
  }

  function setAudio(t, auto) {
    if (t.tv) { WebOSMedia.selectAudio(video.mediaId, t.id); tvSel.audio = t.id; }
    else if (hls) hls.audioTrack = t.id;
    else if (video.audioTracks) for (var i = 0; i < video.audioTracks.length; i++) video.audioTracks[i].enabled = i === t.id;
    if (!auto && t.lang) Store.setSetting('audioLang', t.lang);
  }

  /** t = null turns subtitles off. */
  function setSub(t, auto) {
    if ((t && t.mp4) || (!t && mp4Sel >= 0)) {
      showMp4Sub(t ? t.id : -1, t ? t.label : '');
      if (!auto) Store.setSetting('subLang', t ? (t.lang || '') : 'off');
      return;
    }
    if (mp4Sel >= 0) showMp4Sub(-1);
    if (t ? t.tv : (tvTracks && tvTracks.subs.length && !(video.textTracks && video.textTracks.length))) {
      if (t) { WebOSMedia.selectSubtitle(video.mediaId, t.id); tvSel.sub = t.id; } else { WebOSMedia.subtitlesOff(video.mediaId); tvSel.sub = -1; }
    } else if (hls) {
      hls.subtitleTrack = t ? t.id : -1;
      hls.subtitleDisplay = !!t;
    } else if (video.textTracks) {
      for (var i = 0; i < video.textTracks.length; i++) {
        var tr = video.textTracks[i];
        if ((tr.kind === 'subtitles' || tr.kind === 'captions') && !tr._own) tr.mode = t && i === t.id ? 'showing' : 'disabled';
      }
    }
    if (!auto) Store.setSetting('subLang', t ? (t.lang || '') : 'off');
  }

  function sameLang(a, b) {
    if (!a || !b) return false;
    a = String(a).toLowerCase(); b = String(b).toLowerCase();
    return a === b || (!!I18n.langName(a) && I18n.langName(a) === I18n.langName(b));
  }

  /** Use the language chosen last time (so the next episode keeps the same audio / subtitles). */
  function applyPreferences(tr) {
    var st = Store.settings();
    if (!prefsDone.audio && tr.audio.length > 1) {
      prefsDone.audio = true;
      var a = st.audioLang ? tr.audio.filter(function (x) { return sameLang(x.lang, st.audioLang); })[0] : null;
      if (a && !a.on) setAudio(a, true);
    }
    if (!prefsDone.sub && tr.subs.length) {
      prefsDone.sub = true;
      if (st.subLang === 'off') setSub(null, true);
      else if (st.subLang) {
        var s = tr.subs.filter(function (x) { return sameLang(x.lang, st.subLang); })[0];
        if (s && !s.on) setSub(s, true);
      }
    }
  }

  function refreshTrackButton(tr) {
    tr = tr || (currentUrl ? getTracks() : { audio: [], subs: [] });
    var has = !isLive() && (tr.audio.length > 1 || tr.subs.length > 0);
    if (!has && Nav.current() === tracksBtn) Nav.focus(ppBtn);
    if (has === shown(tracksBtn)) return;
    tracksBtn.classList.toggle('hidden', !has);
    updateHint();
  }

  function onTracksChanged() {
    if (destroyed || isLive()) return;
    watchTv();
    var tr = getTracks();
    applyPreferences(tr);
    refreshTrackButton(tr);
  }

  if (video.audioTracks && video.audioTracks.addEventListener) video.audioTracks.addEventListener('addtrack', function () { setTimeout(onTracksChanged, 0); });
  if (video.textTracks && video.textTracks.addEventListener) video.textTracks.addEventListener('addtrack', function () { setTimeout(onTracksChanged, 0); });

  /* ---------- side panel (episodes, audio & subtitles) ---------- */
  /** build(list, add): add(element, selected) adds a choosable line. Back or ◀ closes the panel. */
  function openPanel(title, build, focusIdx) {
    endSoon();
    U.clear(panelEl);
    var list = h('div', { class: 'pp-list', 'data-scroll': 'y' });
    panelEl.appendChild(h('div', { class: 'pp-head' },
      h('div', { class: 'pp-title', text: title }),
      UI.button(T('close'), 'x', function () { closePanel(); }, 'p-btn pp-close')));
    panelEl.appendChild(list);
    if (panel && panel.endPopup) panel.endPopup();
    panel = { items: [] };
    panel.endPopup = Nav.popup(panelEl, function () { closePanel(); }); // click outside = close
    var selected = 0;
    build(list, function (node, isSelected) {
      if (isSelected) selected = panel.items.length;
      panel.items.push(node);
      list.appendChild(node);
    });
    panelEl.classList.remove('hidden');
    el.classList.add('panel-open');
    showOverlay();
    panelFocus(focusIdx !== undefined ? focusIdx : selected);
  }

  function panelFocus(i) {
    if (!panel || !panel.items.length) return;
    Nav.focus(panel.items[Math.max(0, Math.min(panel.items.length - 1, i))]);
  }

  function closePanel() {
    if (!panel) return;
    if (panel.endPopup) panel.endPopup();
    if (panel.onClose) panel.onClose();
    panel = null;
    panelEl.classList.add('hidden');
    el.classList.remove('panel-open');
    U.clear(panelEl);
    Nav.blur();
    showOverlay();
    updateSoon();
  }

  function openEpisodes() {
    openPanel(T('episodes'), function (list, add) {
      var season = null;
      queue.forEach(function (ep, i) {
        if (ep.season !== season) {
          season = ep.season;
          list.appendChild(h('div', { class: 'pp-section', text: T('season', { n: season }) }));
        }
        var k = Store.key(ep);
        var watched = Store.isWatched(k);
        var ratio = Store.ratio(k);
        var sub = [];
        if (i === index) sub.push(T('nowPlaying'));
        var dur = Store.duration(k) || ep.duration;
        if (dur) sub.push(I18n.duration(dur));
        if (ratio > 0 && i !== index) sub.push(UI.leftText(k));
        add(h('div', { class: 'pp-item focusable' + (i === index ? ' current' : '') + (watched ? ' watched' : ''),
          action: function () { if (i === index) closePanel(); else playIndex(i); } },
          h('div', { class: 'ep-num', text: String(ep.episode || '') }),
          h('div', { class: 'ep-text' },
            h('div', { class: 'ep-name', text: ep.name || T('episodeN', { n: ep.episode }) }),
            h('div', { class: 'ep-sub', text: sub.join('  ·  ') }),
            ratio > 0 && i !== index ? UI.progressBar(ratio) : null),
          watched ? h('div', { class: 'badge ok inline' }, UI.icon('check'), T('watched')) : null), i === index);
      });
    });
  }

  /** Live TV: all channels of the list we came from. Logos load only when they scroll into view. */
  function openChannels() {
    if (queue.length < 2) return;
    var watcher = window.IntersectionObserver ? new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        watcher.unobserve(en.target);
        var src = en.target._logo;
        if (!src) return;
        var img = h('img', { alt: '' });
        img.onload = function () { en.target.classList.add('loaded'); };
        img.onerror = function () { if (img.parentNode) img.parentNode.removeChild(img); };
        img.src = src;
        en.target.appendChild(img);
      });
    }, { root: null, rootMargin: '300px 0px' }) : null;
    openPanel(T('channels'), function (list, add) {
      queue.forEach(function (ch, i) {
        var pic = UI.picture(watcher ? '' : ch.logo, ch.name, 'row-logo');
        if (watcher && ch.logo) { pic._logo = ch.logo; watcher.observe(pic); }
        add(h('div', { class: 'pp-item pp-ch focusable' + (i === index ? ' current' : ''),
          action: function () {
            closePanel();
            if (i === index) return;
            index = i;
            startItem(queue[i], 0);
            if (opts.onChange) opts.onChange(index, queue[index]);
          } },
          ch.num ? h('div', { class: 'ch-num', text: String(ch.num) }) : null,
          pic,
          h('div', { class: 'ep-text' },
            h('div', { class: 'ep-name', text: ch.name }),
            i === index ? h('div', { class: 'ep-sub', text: T('nowPlaying') }) : null)), i === index);
      });
    });
    if (watcher && panel) panel.onClose = function () { watcher.disconnect(); };
  }

  function openTracks() {
    var tr = getTracks();
    openPanel(T('audioSubs'), function (list, add) {
      function option(label, on, group, choose) {
        var node = h('div', { class: 'pp-item pp-opt focusable' + (on ? ' on' : ''), action: function () {
          choose();
          group.forEach(function (n) { n.classList.remove('on'); });
          node.classList.add('on');
        } }, h('span', { class: 'pp-check' }, UI.icon('check')), h('span', { class: 'pp-label', text: label }));
        group.push(node);
        add(node, on);
      }
      if (tr.audio.length > 1) {
        list.appendChild(h('div', { class: 'pp-section', text: T('audio') }));
        var ga = [];
        tr.audio.forEach(function (t) { option(t.label, t.on, ga, function () { setAudio(t); }); });
      }
      if (tr.subs.length) {
        list.appendChild(h('div', { class: 'pp-section', text: T('subtitles') }));
        var gs = [];
        var anyOn = tr.subs.some(function (t) { return t.on; });
        option(T('off'), !anyOn, gs, function () { setSub(null); });
        tr.subs.forEach(function (t) { option(t.label, t.on, gs, function () { setSub(t); }); });
      }
    }, 0);
  }

  /* ---------- the buttons around the bar (remote) ---------- */
  function visibleRow(row) {
    return Array.prototype.filter.call(row.querySelectorAll('.focusable'), function (b) { return shown(b); });
  }
  function rowOf(b) { return topRow.contains(b) ? topRow : barRow.contains(b) ? barRow : null; }
  function inControls() { var c = Nav.current(); return !!c && !!rowOf(c); }
  function focusRow(row) {
    var list = visibleRow(row);
    if (list.length) Nav.focus(list[0]);
    showOverlay();
    return list.length > 0;
  }
  function moveInRow(d) {
    var list = visibleRow(rowOf(Nav.current()));
    var i = list.indexOf(Nav.current());
    if (list[i + d]) Nav.focus(list[i + d]);
    showOverlay();
  }

  /* ---------- actions ---------- */
  function togglePause(fromButton) {
    if (video.ended && isSoon()) return;
    if (video.paused) playSafe(); else video.pause();
    showOverlay();
    if (fromButton) lastOk = Date.now();
  }

  /** OK on the remote, or a click on the picture (the Magic Remote can send both for one press). */
  function okPressed() {
    var now = Date.now();
    if (now - lastOk < 400) return;
    lastOk = now;
    if (scrub) { commitScrub(); return; }
    if (isLive()) {
      if (el.classList.contains('show-ov')) el.classList.remove('show-ov'); else showOverlay();
      return;
    }
    togglePause();
  }

  function zap(d) {
    if (queue.length < 2) { showOverlay(); return; }
    index = (index + d + queue.length) % queue.length;
    startItem(queue[index], 0);
    if (opts.onChange) opts.onChange(index, queue[index]);
  }

  function digit(n) {
    numBuf = (numBuf + n).slice(-4);
    numBox.textContent = numBuf;
    numBox.classList.remove('hidden');
    clearTimeout(numTimer);
    numTimer = setTimeout(jumpToNumber, 1800);
  }

  function jumpToNumber() {
    var n = parseInt(numBuf, 10);
    numBuf = '';
    numBox.classList.add('hidden');
    if (!n) return;
    function find(list) {
      for (var i = 0; i < list.length; i++) if (Number(list[i].num) === n) return i;
      return -1;
    }
    var i = find(queue);
    if (i >= 0) {
      index = i;
      startItem(queue[i], 0);
      if (opts.onChange) opts.onChange(index, queue[index]);
      return;
    }
    Api.items('live', 'all').then(function (all) {
      var j = find(all);
      if (j < 0) { UI.toast(T('chNotFound', { n: n })); return; }
      queue = all; index = j;
      opts.onChange = null; // the list we came from no longer matches
      startItem(all[j], 0);
    }, function () { UI.toast(T('chNotFound', { n: n })); });
  }

  /** At the end: an episode with a next one keeps showing "Next episode" (nothing starts by itself). */
  function onEnded() {
    if (isLive()) { onError(); return; }
    closePanel();
    Store.setWatched(Store.key(item), true);
    if (item.type === 'episode' && queue[index + 1]) {
      soonDismissed = false;
      updateSoon();
      showOverlay(0);
      Nav.focus(btnNext);
      return;
    }
    exit();
  }

  function exit() {
    if (destroyed) return;
    if (UI.top() === self) UI.pop();
  }

  /* ---------- video events ---------- */
  function onPictureMoving() {
    if (!started) { started = true; el.classList.remove('loading'); }
    if (errorVisible()) { hideError(); showOverlay(); } // it started after all: take the error message away
  }
  video.addEventListener('playing', function () { el.classList.remove('loading', 'paused'); retries = 0; onPictureMoving(); });
  video.addEventListener('waiting', function () { el.classList.add('loading'); });
  video.addEventListener('canplay', function () { if (!video.paused) el.classList.remove('loading'); });
  video.addEventListener('pause', function () {
    setIcon(ppBtn, 'play');
    if (!video.ended && !el.classList.contains('loading')) { el.classList.add('paused'); showOverlay(0); }
  });
  video.addEventListener('play', function () { setIcon(ppBtn, 'pause'); el.classList.remove('paused'); showOverlay(); });
  video.addEventListener('loadedmetadata', function () {
    if (pendingStart > 0 && isFinite(video.duration) && Math.abs(video.currentTime - pendingStart) > 3) {
      try { video.currentTime = Math.min(pendingStart, video.duration - 5); } catch (e) { /* ignore */ }
    }
    pendingStart = 0;
    updateTime();
    onTracksChanged();
    readMp4();
  });
  video.addEventListener('timeupdate', function () {
    if (el.classList.contains('show-ov')) updateTime();
    var now = Date.now();
    if (!isLive() && now - lastSave > 10000) { lastSave = now; saveProgress(); }
    if (!isLive()) updateSoon();
    if (mp4Loader) mp4Loader.tick(video.currentTime);
    if (now - lastTrackCheck > 3000) { lastTrackCheck = now; onTracksChanged(); } // some TVs add tracks late, without an event
  });
  video.addEventListener('ended', onEnded);
  video.addEventListener('error', function () {
    if (!video.getAttribute('src')) return;
    if (video.error && video.error.code === 1) return; // stopped on purpose (aborted)
    onError();
  });

  /*
   * Watchdog, every 2 s:
   *  - while starting, tell the person what is happening ("Loading…", then "The server is slow…");
   *  - only give up on a stream that never starts after 60 s, or that froze for 30 s after it was playing.
   */
  watchTimer = setInterval(function () {
    if (destroyed || !currentUrl) return;
    var now = Date.now();
    if (!started && !errorVisible()) {
      var waited = now - attachedAt;
      loadMsg.textContent = waited > 20000 ? T('slowServer') : waited > 4000 ? T('loadingVideo') : '';
      if (waited > 60000) { attachedAt = now; onError(); }
      return;
    }
    if (errorVisible() || video.paused || video.ended) { lastMove = now; return; }
    if (video.currentTime !== lastPos) { lastPos = video.currentTime; lastMove = now; return; }
    if (now - lastMove > 30000) { lastMove = now; onError(); }
  }, 2000);

  /* ---------- keys ---------- */
  function isDigit(k) { return (k >= 48 && k <= 57) || (k >= 96 && k <= 105); }

  function onKey(e) {
    var k = e.keyCode;

    if (panel) {
      var pi = panel.items.indexOf(Nav.current());
      if (Nav.isBack(k) || k === Keys.LEFT) { closePanel(); return true; }
      if (k === Keys.UP) { panelFocus(pi - 1); return true; }
      if (k === Keys.DOWN) { panelFocus(pi + 1); return true; }
      if (k === Keys.ENTER) { Nav.activate(); return true; }
      return true;
    }

    // first BACK only turns off the lit "Next episode" button
    if (Nav.isBack(k) && isSoon() && !video.ended) { soonDismissed = true; endSoon(); Nav.blur(); return true; }
    if (Nav.isBack(k) || k === Keys.STOP) { exit(); return true; }

    if (errorVisible()) {
      var eb = Array.prototype.slice.call(errBtns.children);
      var ei = eb.indexOf(Nav.current());
      if (k === Keys.LEFT && ei > 0) Nav.focus(eb[ei - 1]);
      else if (k === Keys.RIGHT && ei < eb.length - 1) Nav.focus(eb[ei + 1]);
      else if (k === Keys.ENTER) Nav.activate(ei >= 0 ? eb[ei] : eb[0]);
      return true;
    }

    if (isLive()) {
      if (numBuf && k === Keys.ENTER) { clearTimeout(numTimer); jumpToNumber(); return true; }
      if (k === Keys.UP || k === Keys.CHUP) { zap(1); return true; }
      if (k === Keys.DOWN || k === Keys.CHDOWN) { zap(-1); return true; }
      if (isDigit(k)) { digit(String(k >= 96 ? k - 96 : k - 48)); return true; }
      if ((k === Keys.RIGHT || k === Keys.LEFT) && !inControls() && queue.length > 1) { openChannels(); return true; }
      if (k === Keys.ENTER) {
        if (inControls()) Nav.activate(); else okPressed();
        return true;
      }
      showOverlay();
      return true;
    }

    // movies & episodes: a button has the focus
    if (inControls()) {
      var row = rowOf(Nav.current());
      switch (k) {
        case Keys.LEFT: moveInRow(-1); return true;
        case Keys.RIGHT: moveInRow(1); return true;
        case Keys.UP:
          if (row === barRow && focusRow(topRow)) return true;
          Nav.blur(); showOverlay(); return true;
        case Keys.DOWN:
          if (row === topRow && focusRow(barRow)) return true;
          Nav.blur(); showOverlay(); return true;
        case Keys.ENTER: lastOk = Date.now(); Nav.activate(); showOverlay(); return true;
        default: break;
      }
    }
    switch (k) {
      case Keys.ENTER: okPressed(); return true;
      case Keys.PLAYPAUSE: togglePause(); return true;
      case Keys.PLAY: playSafe(); showOverlay(); return true;
      case Keys.PAUSE: video.pause(); return true;
      case Keys.LEFT: scrubBy(-10); return true;
      case Keys.RIGHT: scrubBy(10); return true;
      case Keys.RW: scrubBy(-60); return true;
      case Keys.FF: scrubBy(60); return true;
      case Keys.UP: if (!focusRow(topRow)) showOverlay(); return true;
      case Keys.DOWN: focusRow(barRow); return true;
      default: showOverlay(); return true;
    }
  }

  /* ---------- fill the channel list / episode list if we came without one ---------- */
  if (!opts.queue) {
    if (item.type === 'episode' && item.seriesId) {
      Api.seriesInfo(item.seriesId).then(function (d) {
        var flat = [];
        d.seasons.forEach(function (s) { flat = flat.concat(s.episodes); });
        for (var i = 0; i < flat.length; i++) {
          if (String(flat[i].id) === String(item.id)) { queue = flat; index = i; queue[i] = item; break; }
        }
        if (!destroyed) { updateControls(); updateHint(); }
      }, function () { /* fine */ });
    } else if (item.type === 'live') {
      Api.items('live', item.cat || 'all').then(function (list) {
        for (var i = 0; i < list.length; i++) {
          if (String(list[i].id) === String(item.id)) { queue = list; index = i; break; }
        }
        if (!destroyed) updateControls();
      }, function () { /* fine */ });
    }
  }

  var self = {
    name: 'player',
    el: el,
    onKey: onKey,
    initialFocus: function () { Nav.blur(); },
    suspend: function () { saveProgress(); video.pause(); },
    resume: function () { if (isLive()) startItem(item, 0); },
    destroy: function () {
      destroyed = true;
      saveProgress();
      clearTimeout(ovTimer); clearTimeout(numTimer); clearTimeout(scrubTimer); clearInterval(watchTimer);
      currentUrl = '';
      stopTvWatch();
      stopMp4();
      if (window.PlayerDebug && PlayerDebug._owner === self) window.PlayerDebug = null;
      cleanupMedia();
    }
  };

  /** For checking on the TV (npm run tv:debug → Console):  PlayerDebug.tracks() */
  window.PlayerDebug = {
    _owner: self,
    tracks: function () {
      var at = video.audioTracks, tt = video.textTracks, a = [], t = [], i;
      if (at) for (i = 0; i < at.length; i++) a.push({ label: at[i].label, language: at[i].language, enabled: at[i].enabled });
      if (tt) for (i = 0; i < tt.length; i++) t.push({ kind: tt[i].kind, label: tt[i].label, language: tt[i].language, mode: tt[i].mode });
      return {
        url: currentUrl, usingHlsJs: !!hls, webOS: U.isWebOS, lunaBridge: WebOSMedia.available(), mediaId: video.mediaId || null,
        browserAudioTracks: at ? a : 'not available in this browser', browserTextTracks: t,
        tvMediaPlayer: tvRaw || 'no answer (yet)',
        mp4FileIndex: mp4Info ? { audio: mp4Info.audio, subs: mp4Info.subs.map(function (x) { return { lang: x.lang, name: x.name, codec: x.codec, lines: x.samples.length }; }), error: mp4Info.error } : 'not read',
        shownInMenu: getTracks()
      };
    }
  };

  startItem(item, opts.startAt || 0);
  return self;
};
