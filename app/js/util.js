/*
 * Small helpers.
 * IMPORTANT: webOS TV 5.x runs Chromium 68. Do not use ?. ?? .flat() replaceAll()
 * Object.fromEntries, class fields, flexbox `gap` (CSS) etc. Run `npm run check`.
 */
var U = (function () {
  'use strict';

  var isWebOS = !!window.PalmSystem || /web0s|webos/i.test(navigator.userAgent);
  var devProxy = false;
  var android = window.AndroidApp || null; // set by the Android build (android/web/android.js)

  /* ---------- DOM ---------- */
  function h(tag, props) {
    var el = document.createElement(tag);
    if (props) {
      for (var k in props) {
        if (!props.hasOwnProperty(k)) continue;
        var v = props[k];
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k === 'html') el.innerHTML = v;
        else if (k === 'style') el.setAttribute('style', v);
        else if (k === 'action') el._action = v;
        else if (k === 'value') el.value = v;
        else if (k.indexOf('on') === 0) el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }

  function append(el, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { append(el, x); }); return; }
    if (typeof c === 'string' || typeof c === 'number') c = document.createTextNode(String(c));
    el.appendChild(c);
  }

  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

  /* ---------- text ---------- */
  function hash(str) {
    var x = 5381;
    str = String(str);
    for (var i = 0; i < str.length; i++) x = ((x << 5) + x + str.charCodeAt(i)) | 0;
    return (x >>> 0).toString(36);
  }

  var TR_MAP = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'İ': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' };
  /** Lower-case, Turkish-aware, accent-free text for searching. */
  function norm(s) {
    s = String(s || '').replace(/[çğıİöşüâîû]/gi, function (c) {
      return TR_MAP[c] || TR_MAP[c.toLowerCase()] || c;
    }).toLowerCase();
    if (s.normalize) s = s.normalize('NFD').replace(/[̀-ͯ]/g, '');
    return s.replace(/\s+/g, ' ').trim();
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  /** 75 -> "1:15", 3725 -> "1:02:05" */
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    var hh = Math.floor(sec / 3600), mm = Math.floor((sec % 3600) / 60), ss = sec % 60;
    return hh > 0 ? hh + ':' + pad(mm) + ':' + pad(ss) : mm + ':' + pad(ss);
  }

  function clockTime(d) { d = d || new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }

  function debounce(fn, ms) {
    var t = null;
    var f = function () {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
    f.cancel = function () { clearTimeout(t); };
    return f;
  }

  function b64decode(s) {
    if (!s) return '';
    try { return decodeURIComponent(escape(atob(s))); } catch (e) {
      try { return atob(s); } catch (e2) { return s; }
    }
  }

  /* ---------- network ---------- */
  function err(code, msg) { var e = new Error(msg || code); e.code = code; return e; }

  function isSameOrigin(url) {
    return location.protocol.indexOf('http') === 0 && url.indexOf(location.origin + '/') === 0;
  }

  /** In a desktop browser with tools/dev-server.js running, route requests through its CORS proxy. */
  function proxify(url) {
    if (android && !isSameOrigin(url)) return android.proxy(url);
    if (!devProxy || isSameOrigin(url)) return url;
    return location.origin + '/proxy?url=' + encodeURIComponent(url);
  }

  function request(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      try { xhr.open('GET', proxify(url), true); } catch (e) { reject(err('network', e.message)); return; }
      xhr.timeout = timeoutMs || 30000;
      xhr.onload = function () {
        if (xhr.status === 599) { reject(err('network')); return; } // Android proxy: server not reachable
        if ((xhr.status >= 200 && xhr.status < 300) || (xhr.status === 0 && xhr.responseText)) resolve(xhr.responseText);
        else { var e = err('http', 'HTTP ' + xhr.status); e.status = xhr.status; reject(e); }
      };
      xhr.onerror = function () { reject(err('network')); };
      xhr.ontimeout = function () { reject(err('timeout')); };
      xhr.send();
    });
  }

  function getJSON(url, timeoutMs) {
    return request(url, timeoutMs).then(function (text) {
      if (!text || !text.trim()) return null;
      try { return JSON.parse(text); } catch (e) { throw err('parse'); }
    });
  }

  function detectDevProxy() {
    if (isWebOS || android || location.protocol.indexOf('http') !== 0) return Promise.resolve(false);
    return request(location.origin + '/__dev', 3000).then(function () {
      devProxy = true;
      return true;
    }, function () { return false; });
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  return {
    isWebOS: isWebOS,
    isAndroid: !!android,
    h: h, append: append, clear: clear,
    hash: hash, norm: norm, pad: pad, fmtTime: fmtTime, clockTime: clockTime,
    debounce: debounce, b64decode: b64decode,
    err: err, request: request, getJSON: getJSON, proxify: proxify,
    detectDevProxy: detectDevProxy, loadScript: loadScript,
    hasDevProxy: function () { return devProxy; }
  };
})();
