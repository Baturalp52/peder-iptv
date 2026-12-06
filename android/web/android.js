/*
 * Android glue for the shared app in ../app. Only the Android build loads it, before js/util.js.
 *
 *  - AndroidApp.proxy(url): IPTV servers don't allow web pages from other sites (CORS), so the
 *    app's requests go to http://localhost/_proxy?url=…, which the Android side fetches itself.
 *  - AndroidApp.key(code): BACK and remote keys (P+/P−, ⏪⏩, ▶⏸, colors) arrive from the Android side
 *    as the same key codes as on the LG TV, so nav.js and the screens need no changes.
 *  - NativeVideo.create(): a stand-in for <video>. The picture comes from ExoPlayer (it plays
 *    MPEG-TS, HLS, MKV, MP4 and their audio/subtitle tracks), drawn under the see-through web page.
 *    It offers the parts of HTMLVideoElement that screens/player.js uses.
 *  - Phones and tablets: lists can be scrolled with a finger.
 */
(function () {
  'use strict';
  var cap = window.Capacitor;
  if (!cap || !cap.isNativePlatform || !cap.isNativePlatform()) return;

  var PLUGIN = 'PederNative';
  function call(method, args) {
    return cap.nativePromise(PLUGIN, method, args || {}).catch(function (e) {
      console.warn('PederNative.' + method + ' failed', e);
    });
  }

  /* ---------- app ---------- */
  function sendKey(code) {
    var e;
    try { e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true }); } catch (x) {
      e = document.createEvent('Event'); e.initEvent('keydown', true, true);
    }
    Object.defineProperty(e, 'keyCode', { value: code });
    Object.defineProperty(e, 'which', { value: code });
    (document.activeElement || document.body).dispatchEvent(e);
  }

  /** The on-screen keyboard covers the bottom of the page: slide the page up so the box being typed in shows. */
  var keyboardH = 0;
  function keepInputVisible() {
    var ae = document.activeElement;
    var typing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA');
    var shift = 0;
    if (keyboardH > 0 && typing) {
      document.body.style.transform = '';
      var r = ae.getBoundingClientRect();
      var free = window.innerHeight - keyboardH;
      if (r.bottom + 16 > free) shift = Math.min(r.top - 8, r.bottom + 16 - free);
    }
    document.body.style.transform = shift > 0 ? 'translateY(' + (-shift) + 'px)' : '';
  }
  document.addEventListener('focusin', function () { setTimeout(keepInputVisible, 0); });
  document.addEventListener('focusout', function () { setTimeout(keepInputVisible, 0); });

  window.AndroidApp = {
    proxy: function (url) { return location.origin + '/_proxy?url=' + encodeURIComponent(url); },
    exit: function () { call('exitApp'); },
    key: sendKey,
    keyboard: function (h) { keyboardH = h || 0; keepInputVisible(); }
  };

  /* ---------- video ---------- */
  var active = null;       // the stand-in that owns the native player right now
  var sessionId = 0;

  function TrackList() { this.length = 0; this._l = []; }
  TrackList.prototype.addEventListener = function (type, fn) { if (type === 'addtrack') this._l.push(fn); };
  TrackList.prototype.removeEventListener = function () {};
  TrackList.prototype._set = function (items) {
    var i;
    for (i = 0; i < this.length; i++) delete this[i];
    for (i = 0; i < items.length; i++) this[i] = items[i];
    this.length = items.length;
    var self = this;
    this._l.forEach(function (fn) { try { fn.call(self, { type: 'addtrack' }); } catch (e) { console.error(e); } });
  };

  function create() {
    var v = document.createElement('div');
    v.className = 'video native-video';
    var st = fresh();
    var audioTracks = new TrackList();
    var textTracks = new TrackList();

    function fresh() {
      return { s: 0, paused: true, ended: false, cur: 0, dur: NaN, ready: 0, playing: false,
        buffering: false, meta: false, error: null, wantPlay: false, cmdAt: 0 };
    }
    function fire(type) { v.dispatchEvent(new Event(type)); }

    function open(url) {
      stop();
      var startAt = 0;
      var m = /#t=(\d+(\.\d+)?)$/.exec(url);
      if (m) { startAt = parseFloat(m[1]); url = url.slice(0, m.index); }
      st = fresh();
      st.s = ++sessionId;
      st.cur = startAt;
      st.wantPlay = !!v.autoplay;
      st.paused = !st.wantPlay;
      st.cmdAt = Date.now();
      active = v;
      document.documentElement.classList.add('native-video-on');
      watchControls();
      call('open', { s: st.s, url: url, startAt: startAt, play: st.wantPlay });
      fire('loadstart');
    }

    // subtitles move up while the player's buttons are on screen
    var lifted = null, observer = null;
    function watchControls() {
      var player = v.parentNode;
      if (observer || !player || !window.MutationObserver) return;
      var check = function () {
        var up = player.classList.contains('show-ov');
        if (up !== lifted) { lifted = up; call('liftSubtitles', { up: up }); }
      };
      observer = new MutationObserver(check);
      observer.observe(player, { attributes: true, attributeFilter: ['class'] });
      check();
    }

    function stop() {
      if (active === v) {
        active = null;
        document.documentElement.classList.remove('native-video-on');
        call('stop');
      }
      st = fresh();
      audioTracks._set([]);
      textTracks._set([]);
    }

    /** a state report from ExoPlayer */
    v._native = function (d) {
      if (d.s !== st.s) return;
      if (d.type === 'error') {
        st.error = { code: d.code || 4, message: d.msg || '' };
        fire('error');
        return;
      }
      if (d.type === 'tracks') { setTracks(d); return; }

      var wasPlaying = st.playing;
      // reports sent before our last play / pause / seek reached the player are out of date
      var fresh = Date.now() - st.cmdAt > 600;
      if (fresh || Math.abs(d.pos - st.cur) < 2) st.cur = d.pos;
      if (fresh && d.st !== 4) {
        // paused or resumed from outside the page (e.g. the app went to the background)
        if (!d.pwr && !st.paused) { st.paused = true; fire('pause'); }
        else if (d.pwr && st.paused) { st.paused = false; fire('play'); }
      }
      st.dur = d.dur === -2 ? Infinity : (d.dur >= 0 ? d.dur : NaN);
      if (!st.meta && (d.dur === -2 || d.dur > 0)) {
        st.meta = true;
        st.ready = Math.max(st.ready, 1);
        fire('durationchange');
        fire('loadedmetadata');
      }
      if (d.st === 3 && st.ready < 4) { st.ready = 4; fire('loadeddata'); fire('canplay'); }
      var buffering = d.st === 2 && d.pwr;
      if (buffering && !st.buffering) { if (st.ready === 4) st.ready = 2; fire('waiting'); }
      if (!buffering && st.buffering && d.st === 3) st.ready = 4;
      st.buffering = buffering;
      st.playing = !!d.playing;
      if (st.playing && !wasPlaying) fire('playing');
      if (d.st === 4 && !st.ended) {
        st.ended = true;
        if (!st.paused) { st.paused = true; fire('pause'); }
        fire('timeupdate');
        fire('ended');
        return;
      }
      if (d.st !== 4) st.ended = false;
      fire('timeupdate');
    };

    function setTracks(d) {
      audioTracks._set((d.audio || []).map(function (t, i) {
        var on = !!t.on;
        return {
          id: String(i), kind: 'main', label: t.label || '', language: t.lang || '',
          get enabled() { return on; },
          set enabled(x) {
            if (!x || on) { on = !!x && on; return; }
            for (var j = 0; j < audioTracks.length; j++) if (audioTracks[j] !== this) audioTracks[j]._off();
            on = true;
            call('setAudio', { index: i });
          },
          _off: function () { on = false; }
        };
      }));
      textTracks._set((d.text || []).map(function (t, i) {
        var mode = t.on ? 'showing' : 'disabled';
        return {
          id: String(i), kind: 'subtitles', label: t.label || '', language: t.lang || '',
          get mode() { return mode; },
          set mode(x) {
            if (x === mode) return;
            if (x === 'showing') {
              for (var j = 0; j < textTracks.length; j++) if (textTracks[j] !== this) textTracks[j]._off();
              call('setText', { index: i });
            } else if (mode === 'showing') call('setText', { index: -1 });
            mode = x;
          },
          _off: function () { mode = 'disabled'; }
        };
      }));
    }

    Object.defineProperties(v, {
      src: {
        get: function () { return v.getAttribute('src') || ''; },
        set: function (url) { v.setAttribute('src', url); open(String(url)); }
      },
      currentTime: {
        get: function () { return st.cur; },
        set: function (t) {
          if (!st.s || !isFinite(t)) return;
          st.cur = Math.max(0, t);
          st.ended = false;
          st.cmdAt = Date.now();
          call('seek', { t: st.cur });
          fire('seeking');
          fire('timeupdate');
        }
      },
      duration: { get: function () { return st.dur; } },
      paused: { get: function () { return st.paused; } },
      ended: { get: function () { return st.ended; } },
      readyState: { get: function () { return st.ready; } },
      error: { get: function () { return st.error; } },
      audioTracks: { get: function () { return audioTracks; } },
      textTracks: { get: function () { return textTracks; } }
    });
    v.canPlayType = function () { return 'maybe'; };
    v.load = function () {
      // like <video>: with no src it stops; with a src it starts again
      var src = v.getAttribute('src');
      if (src) open(src); else stop();
    };
    v.play = function () {
      if (st.s && st.paused) {
        st.paused = false;
        st.ended = false;
        st.cmdAt = Date.now();
        call('play');
        fire('play');
      }
      return Promise.resolve();
    };
    v.pause = function () {
      if (st.s && !st.paused) {
        st.paused = true;
        st.cmdAt = Date.now();
        call('pause');
        fire('pause');
      }
    };
    return v;
  }

  window.NativeVideo = { create: create };

  cap.addListener(PLUGIN, 'video', function (d) {
    if (active && active._native) active._native(d);
  });

  /* ---------- page ---------- */
  var css =
    // while a video plays, the web page is see-through so the ExoPlayer picture underneath shows
    'html.native-video-on, html.native-video-on body, html.native-video-on #app,' +
    'html.native-video-on .player, .native-video { background: transparent !important; }' +
    // phones: no grey flash when a button is tapped
    '* { -webkit-tap-highlight-color: transparent; }';
  document.addEventListener('DOMContentLoaded', function () {
    var style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
  });

  /* ---------- touch screens ---------- */
  // A tap also sends a mouse move and a click. The mouse move is meant for the LG Magic Remote pointer
  // (it shows the player buttons), so after a touch it is dropped. A tap on the video then shows
  // the buttons first; the next tap works like OK (pause a movie, hide the info of a channel).
  var lastTouch = 0;
  var synthetic = false;
  function byTouch() { return Date.now() - lastTouch < 1000; }
  document.addEventListener('mousemove', function (e) {
    if (!synthetic && byTouch()) e.stopImmediatePropagation();
  }, true);
  document.addEventListener('click', function (e) {
    if (!byTouch()) return;
    var v = e.target.closest ? e.target.closest('.native-video') : null;
    var player = v && v.parentNode;
    if (!player || player.classList.contains('show-ov')) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    synthetic = true;
    try { player.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })); } finally { synthetic = false; }
  }, true);

  // finger scrolling of lists
  var drag = null;
  document.addEventListener('touchstart', function (e) {
    lastTouch = Date.now();
    var sc = e.target.closest ? e.target.closest('[data-scroll]') : null;
    if (!sc || e.touches.length !== 1) { drag = null; return; }
    var t = e.touches[0];
    var r = sc.getBoundingClientRect();
    drag = { sc: sc, x: t.clientX, y: t.clientY, moved: false,
      scale: sc.offsetHeight ? r.height / sc.offsetHeight : 1,
      axis: sc.getAttribute('data-scroll') === 'x' ? 'x' : 'y' };
  }, { passive: true });
  document.addEventListener('touchmove', function (e) {
    if (!drag || e.touches.length !== 1) return;
    var t = e.touches[0];
    var dx = t.clientX - drag.x, dy = t.clientY - drag.y;
    if (!drag.moved && Math.abs(drag.axis === 'x' ? dx : dy) < 8) return;
    drag.moved = true;
    e.preventDefault(); // a drag is not a tap
    if (drag.axis === 'x') drag.sc.scrollLeft -= dx / (drag.scale || 1);
    else drag.sc.scrollTop -= dy / (drag.scale || 1);
    drag.x = t.clientX; drag.y = t.clientY;
  }, { passive: false });
  document.addEventListener('touchend', function () { drag = null; }, { passive: true });
})();
