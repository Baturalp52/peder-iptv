/*
 * Everything is saved on the TV itself (localStorage). Nothing is sent anywhere.
 * Per-account data (progress, favorites, history, screen positions) is kept separate per account.
 */
var Store = (function () {
  'use strict';

  var P = 'piptv.';
  var MAX_PROGRESS = 3000;
  var MAX_HISTORY = 40;

  function get(k, d) {
    try {
      var v = localStorage.getItem(P + k);
      return v === null ? d : JSON.parse(v);
    } catch (e) { return d; }
  }
  function set(k, v) {
    try { localStorage.setItem(P + k, JSON.stringify(v)); } catch (e) { /* storage full: ignore */ }
  }
  function del(k) { try { localStorage.removeItem(P + k); } catch (e) { /* ignore */ } }

  var defaults = { lang: null, textSize: 'large', liveFormat: 'm3u8', startup: 'home', hideAdult: true };
  var settings = Object.assign({}, defaults, get('settings', {}));

  var accId = null;
  var cache = {};

  function scoped(name) { return 'a.' + accId + '.' + name; }
  function load(name, d) {
    if (!cache.hasOwnProperty(name)) cache[name] = get(scoped(name), d);
    return cache[name];
  }
  function save(name) { if (accId) set(scoped(name), cache[name]); }

  /** Stable key for an item: l:123 (live), m:5 (movie), s:9 (series), e:77 (episode) */
  function key(item) { return (item.type || 'x').charAt(0) + ':' + item.id; }

  /** The small part of an item we keep for favorites / history. */
  function summary(item) {
    var out = {};
    ['type', 'id', 'name', 'logo', 'num', 'cat', 'ext', 'url', 'seriesId', 'seriesName', 'season', 'episode', 'rating', 'year']
      .forEach(function (f) { if (item[f] !== undefined && item[f] !== null && item[f] !== '') out[f] = item[f]; });
    return out;
  }

  function isDone(pos, dur) {
    if (!dur || !isFinite(dur)) return false;
    return pos / dur >= 0.93 || (dur > 900 && dur - pos < 180);
  }

  var api = {
    key: key,
    summary: summary,

    /* ---- settings (shared by all accounts) ---- */
    settings: function () { return settings; },
    setSetting: function (k, v) { settings[k] = v; set('settings', settings); },

    /* ---- account ---- */
    account: function () { return get('account', null); },
    setAccount: function (acc) {
      if (acc) set('account', acc); else del('account');
      accId = acc ? acc.id : null;
      cache = {};
    },

    /* ---- progress / watched ---- */
    progress: function (k) { return load('progress', {})[k] || null; },
    setProgress: function (k, pos, dur) {
      var all = load('progress', {});
      var rec = all[k] || { p: 0, d: 0, w: 0 };
      if (isDone(pos, dur)) { rec.w = 1; rec.p = 0; } else if (pos > 15) { rec.p = Math.floor(pos); }
      if (dur && isFinite(dur)) rec.d = Math.floor(dur);
      rec.t = Date.now();
      all[k] = rec;
      var keys = Object.keys(all);
      if (keys.length > MAX_PROGRESS) {
        keys.sort(function (a, b) { return (all[a].t || 0) - (all[b].t || 0); });
        keys.slice(0, keys.length - MAX_PROGRESS).forEach(function (x) { delete all[x]; });
      }
      save('progress');
      return rec;
    },
    setWatched: function (k, watched) {
      var all = load('progress', {});
      var rec = all[k] || { p: 0, d: 0 };
      rec.w = watched ? 1 : 0;
      rec.p = 0;
      rec.t = Date.now();
      all[k] = rec;
      save('progress');
    },
    isWatched: function (k) { var r = api.progress(k); return !!(r && r.w); },
    /** 0..1 how far into the video, or 0. */
    ratio: function (k) { var r = api.progress(k); return r && !r.w && r.d ? Math.min(1, r.p / r.d) : 0; },
    /** Seconds still to watch of a started (not finished) video, or 0. Uses the saved length, so no need to open the video. */
    remaining: function (k) { var r = api.progress(k); return r && !r.w && r.d && r.p > 0 ? Math.max(0, r.d - r.p) : 0; },
    /** Saved length of a video in seconds (known once it has been played), or 0. */
    duration: function (k) { var r = api.progress(k); return (r && r.d) || 0; },

    /* ---- favorites ---- */
    favorites: function () { return load('favs', []); },
    isFav: function (item) { var k = key(item); return api.favorites().some(function (f) { return key(f) === k; }); },
    toggleFav: function (item) {
      var favs = api.favorites(), k = key(item);
      var i = -1;
      favs.forEach(function (f, idx) { if (key(f) === k) i = idx; });
      if (i >= 0) favs.splice(i, 1); else favs.push(summary(item));
      save('favs');
      return i < 0;
    },

    /* ---- history (what was watched, newest first) ---- */
    history: function () { return load('history', []); },
    addHistory: function (item) {
      var list = api.history(), k = key(item);
      for (var i = list.length - 1; i >= 0; i--) {
        var same = key(list[i]) === k;
        // keep only the newest episode per series and only one live channel
        var sameSeries = item.type === 'episode' && list[i].type === 'episode' && list[i].seriesId === item.seriesId;
        var bothLive = item.type === 'live' && list[i].type === 'live';
        if (same || sameSeries || bothLive) list.splice(i, 1);
      }
      var s = summary(item);
      s.at = Date.now();
      list.unshift(s);
      if (list.length > MAX_HISTORY) list.length = MAX_HISTORY;
      save('history');
    },
    lastChannel: function () {
      var l = api.history().filter(function (x) { return x.type === 'live'; });
      return l[0] || null;
    },
    clearHistory: function () {
      cache.progress = {}; save('progress');
      cache.history = []; save('history');
    },

    /* ---- storage used on the TV ---- */
    /**
     * How much this app keeps in the TV's storage. Sizes are in characters (≈ bytes for this kind of data).
     * { total, parts: { progress: {size, count}, favs, history, ui, settings, other } }
     */
    usage: function () {
      var parts = { progress: { size: 0, count: 0 }, favs: { size: 0, count: 0 }, history: { size: 0, count: 0 },
        ui: { size: 0, count: 0 }, settings: { size: 0, count: 0 }, other: { size: 0, count: 0 } };
      var total = 0;
      var mine = accId ? P + 'a.' + accId + '.' : null;
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!k || k.indexOf(P) !== 0) continue;
        var v = localStorage.getItem(k) || '';
        var size = k.length + v.length;
        total += size;
        var part = 'other';
        if (mine && k.indexOf(mine) === 0) {
          var name = k.slice(mine.length);
          if (parts[name]) part = name;
        } else if (k === P + 'settings' || k === P + 'account') part = 'settings';
        parts[part].size += size;
        if (part !== 'settings' && part !== 'other') {
          try { var d = JSON.parse(v); parts[part].count += Array.isArray(d) ? d.length : Object.keys(d).length; } catch (e) { /* ignore */ }
        }
      }
      return { total: total, parts: parts };
    },

    /** Remove what is not needed: data of accounts that are signed out, and unused progress lines. Keeps watched marks, positions and favorites. */
    cleanUp: function () {
      var keep = accId ? P + 'a.' + accId + '.' : null;
      var drop = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(P + 'a.') === 0 && (!keep || k.indexOf(keep) !== 0)) drop.push(k);
      }
      drop.forEach(function (k) { localStorage.removeItem(k); });
      var all = load('progress', {});
      Object.keys(all).forEach(function (k) { if (!all[k].w && !(all[k].p > 0)) delete all[k]; });
      save('progress');
    },

    /** Delete everything saved for this account (progress, watched, favorites, history, positions). Sign-in and settings stay. */
    clearAll: function () {
      var drop = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k && k.indexOf(P + 'a.') === 0) drop.push(k);
      }
      drop.forEach(function (k) { localStorage.removeItem(k); });
      cache = {};
    },

    /* ---- remembered screen positions ---- */
    ui: function (name, d) { var all = load('ui', {}); return all.hasOwnProperty(name) ? all[name] : d; },
    setUi: function (name, value) { var all = load('ui', {}); all[name] = value; save('ui'); }
  };
  return api;
})();
