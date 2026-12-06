/*
 * Content sources.
 *  - Xtream Codes API (server + username + password): the usual "IPTV login".
 *  - M3U / M3U8 playlist link.
 * Both return the same normalized items:
 *  { type: 'live'|'movie'|'series'|'episode', id, name, logo, cat, num, ext, url, ... }
 */
var Api = (function () {
  'use strict';

  var ADULT = /(adult|xxx|18\s*\+|\+\s*18|porn|erotic|yeti[sş]kin)/i;
  var src = null;

  /* ================= Xtream Codes ================= */
  function Xtream(acc) {
    this.acc = acc;
    this.base = acc.server;
    this.cache = {};
  }

  Xtream.prototype.apiUrl = function (q) {
    return this.base + '/player_api.php?username=' + encodeURIComponent(this.acc.user) +
      '&password=' + encodeURIComponent(this.acc.pass) + (q ? '&' + q : '');
  };

  Xtream.prototype.call = function (q, noCache) {
    var self = this;
    if (!noCache && self.cache[q]) return Promise.resolve(self.cache[q]);
    return U.getJSON(this.apiUrl(q), 60000).then(function (d) {
      if (!noCache) self.cache[q] = d;
      return d;
    });
  };

  Xtream.prototype.login = function () {
    return U.getJSON(this.apiUrl(''), 20000).then(function (d) {
      if (!d || !d.user_info) throw U.err('auth');
      var ui = d.user_info;
      if (String(ui.auth) !== '1') throw U.err('auth');
      if (ui.status && /expired/i.test(ui.status)) throw U.err('expired');
      if (ui.status && /banned|disabled/i.test(ui.status)) throw U.err('auth');
      return {
        expires: ui.exp_date ? Number(ui.exp_date) * 1000 : 0,
        maxConnections: ui.max_connections,
        status: ui.status
      };
    }, function (e) {
      if (e.code === 'parse' || e.code === 'http') {
        // Not an Xtream server (or wrong address). 401/403 usually means bad credentials.
        if (e.status === 401 || e.status === 403) throw U.err('auth');
        throw U.err('network');
      }
      throw e;
    });
  };

  var CAT_ACTION = { live: 'get_live_categories', movie: 'get_vod_categories', series: 'get_series_categories' };
  var LIST_ACTION = { live: 'get_live_streams', movie: 'get_vod_streams', series: 'get_series' };

  Xtream.prototype.hasType = function () { return true; };

  Xtream.prototype.categories = function (type) {
    return this.call('action=' + CAT_ACTION[type]).then(function (list) {
      return (Array.isArray(list) ? list : []).map(function (c) {
        return { id: String(c.category_id), name: String(c.category_name || '').trim() };
      });
    });
  };

  function mapXtreamItem(type, s, i) {
    if (type === 'live') {
      return {
        type: 'live', id: s.stream_id, name: String(s.name || '').trim(), logo: s.stream_icon || '',
        num: s.num ? Number(s.num) : i + 1, cat: String(s.category_id), epg: s.epg_channel_id || ''
      };
    }
    if (type === 'movie') {
      return {
        type: 'movie', id: s.stream_id, name: String(s.name || '').trim(), logo: s.stream_icon || '',
        cat: String(s.category_id), ext: s.container_extension || 'mp4', rating: s.rating || '',
        added: Number(s.added) || 0
      };
    }
    return {
      type: 'series', id: s.series_id, name: String(s.name || '').trim(), logo: s.cover || '',
      cat: String(s.category_id), rating: s.rating || '', plot: s.plot || '',
      year: String(s.releaseDate || s.release_date || '').slice(0, 4)
    };
  }

  /**
   * The whole list of a type is downloaded ONCE (per app start, or after "Reload channel lists").
   * Categories, search and favorites are then worked out on the TV, without asking the server again.
   */
  Xtream.prototype.allItems = function (type) {
    var self = this;
    var k = 'items|' + type;
    if (self.cache[k]) return Promise.resolve(self.cache[k]);
    if (!self.pending) self.pending = {};
    if (self.pending[k]) return self.pending[k]; // already downloading: share the same request
    var p = this.call('action=' + LIST_ACTION[type], true).then(function (list) {
      var out = (Array.isArray(list) ? list : []).map(function (s, i) { return mapXtreamItem(type, s, i); });
      self.cache[k] = out;
      delete self.pending[k];
      return out;
    }, function (e) { delete self.pending[k]; throw e; });
    self.pending[k] = p;
    return p;
  };

  Xtream.prototype.items = function (type, cat) {
    return this.allItems(type).then(function (all) {
      return cat === 'all' ? all : all.filter(function (x) { return x.cat === cat; });
    });
  };

  Xtream.prototype.vodInfo = function (id) {
    return this.call('action=get_vod_info&vod_id=' + id).then(function (d) {
      var i = (d && d.info) || {};
      var m = (d && d.movie_data) || {};
      var back = i.backdrop_path;
      return {
        plot: i.plot || i.description || '',
        year: String(i.releasedate || i.release_date || '').slice(0, 4),
        genre: i.genre || '',
        duration: Number(i.duration_secs) || 0,
        rating: i.rating || '',
        cover: i.movie_image || i.cover_big || '',
        backdrop: Array.isArray(back) ? back[0] : (back || ''),
        ext: m.container_extension || ''
      };
    });
  };

  Xtream.prototype.seriesInfo = function (id, seriesItem) {
    return this.call('action=get_series_info&series_id=' + id).then(function (d) {
      d = d || {};
      var info = d.info || {};
      var name = info.name || (seriesItem && seriesItem.name) || '';
      var cover = info.cover || (seriesItem && seriesItem.logo) || '';
      var raw = [];
      var eps = d.episodes || {};
      if (Array.isArray(eps)) {
        eps.forEach(function (x) { if (Array.isArray(x)) raw = raw.concat(x); else if (x) raw.push(x); });
      } else {
        Object.keys(eps).forEach(function (sn) {
          (eps[sn] || []).forEach(function (e) { if (e.season === undefined) e.season = sn; raw.push(e); });
        });
      }
      var bySeason = {};
      raw.forEach(function (e) {
        var ei = e.info || {};
        var sn = Number(e.season) || 1;
        var ep = {
          type: 'episode', id: e.id, name: String(e.title || '').trim(), ext: e.container_extension || 'mp4',
          season: sn, episode: Number(e.episode_num) || 0, plot: ei.plot || '', image: ei.movie_image || '',
          duration: Number(ei.duration_secs) || 0, seriesId: id, seriesName: name, logo: cover
        };
        (bySeason[sn] = bySeason[sn] || []).push(ep);
      });
      var seasons = Object.keys(bySeason).map(Number).sort(function (a, b) { return a - b; }).map(function (n) {
        return { num: n, episodes: bySeason[n].sort(function (a, b) { return a.episode - b.episode; }) };
      });
      return {
        name: name, cover: cover, plot: info.plot || '', genre: info.genre || '',
        year: String(info.releaseDate || info.release_date || '').slice(0, 4), rating: info.rating || '',
        seasons: seasons
      };
    });
  };

  Xtream.prototype.streamUrl = function (item, alt) {
    var u = encodeURIComponent(this.acc.user), p = encodeURIComponent(this.acc.pass);
    if (item.type === 'live') {
      var fmt = Store.settings().liveFormat === 'ts' ? 'ts' : 'm3u8';
      if (alt) fmt = fmt === 'ts' ? 'm3u8' : 'ts';
      return this.base + '/live/' + u + '/' + p + '/' + item.id + '.' + fmt;
    }
    if (item.type === 'movie') return this.base + '/movie/' + u + '/' + p + '/' + item.id + '.' + (item.ext || 'mp4');
    return this.base + '/series/' + u + '/' + p + '/' + item.id + '.' + (item.ext || 'mp4');
  };

  Xtream.prototype.hasAltStream = function (item) { return item.type === 'live'; };

  Xtream.prototype.shortEpg = function (id) {
    return this.call('action=get_short_epg&stream_id=' + id + '&limit=3', true).then(function (d) {
      var list = (d && d.epg_listings) || [];
      return list.map(function (x) {
        return {
          title: U.b64decode(x.title),
          start: Number(x.start_timestamp) * 1000,
          end: Number(x.stop_timestamp) * 1000
        };
      }).filter(function (x) { return x.end > Date.now(); });
    });
  };

  /* ================= M3U playlist ================= */
  function M3U(acc) {
    this.acc = acc;
    this.data = null;
  }

  M3U.prototype.login = function () {
    var self = this;
    return U.request(this.acc.url, 120000).then(function (text) {
      self.data = parseM3U(text);
      if (!self.data.count) throw U.err('empty');
      return { expires: 0 };
    }, function (e) {
      if (e.status === 401 || e.status === 403) throw U.err('auth');
      throw U.err('network');
    });
  };

  function parseAttrs(line) {
    var attrs = {}, re = /([\w-]+)="([^"]*)"/g, m;
    while ((m = re.exec(line))) attrs[m[1].toLowerCase()] = m[2];
    // title: text after the first comma that is outside quotes
    var inQ = false, title = '';
    for (var i = 0; i < line.length; i++) {
      var c = line.charAt(i);
      if (c === '"') inQ = !inQ;
      else if (c === ',' && !inQ) { title = line.slice(i + 1); break; }
    }
    attrs._title = title.trim();
    return attrs;
  }

  var SXE = /^(.*?)[\s._-]*\bS(\d{1,2})[\s._-]*E(\d{1,4})\b(.*)$/i;

  /** Put one playlist line "Name S01 E02 [- title]" under its series. */
  function addEpisode(series, index, cat, sxe, url, logo) {
    var name = sxe[1].replace(/[\s._:-]+$/, '').trim() || '?';
    var key = cat + '|' + U.norm(name);
    var s = index[key];
    if (!s) {
      s = index[key] = { type: 'series', id: 'm' + U.hash(key), name: name, logo: logo, cat: cat };
      series.items.push(s);
      series.eps[s.id] = [];
    }
    if (!s.logo && logo) s.logo = logo;
    var ext = (/\.(\w{2,4})(\?|$)/.exec(url) || [])[1] || 'mp4';
    series.eps[s.id].push({
      type: 'episode', id: U.hash(url), name: sxe[4].replace(/^[\s._:-]+/, '').trim(),
      season: Number(sxe[2]) || 1, episode: Number(sxe[3]) || 0, url: url, ext: ext,
      seriesId: s.id, seriesName: name, logo: s.logo
    });
  }

  function parseM3U(text) {
    var lines = String(text || '').split(/\r?\n/);
    var data = { live: { cats: [], items: [] }, movie: { cats: [], items: [] }, series: { cats: [], items: [], eps: {} }, count: 0 };
    var seriesIndex = {};
    var catIndex = {};
    var cur = null, group = '';
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      if (line.indexOf('#EXTINF') === 0) { cur = parseAttrs(line); group = ''; continue; }
      if (line.indexOf('#EXTGRP:') === 0) { group = line.slice(8).trim(); continue; }
      if (line.charAt(0) === '#') continue;
      if (!cur) cur = { _title: line.split('/').pop() };
      var url = line;
      var title = cur['tvg-name'] && !cur._title ? cur['tvg-name'] : (cur._title || cur['tvg-name'] || '?');
      // series episodes: "Name S01 E02" (and usually a /series/ link)
      var sxe = SXE.exec(title);
      var isVod = /\/(movie|series)\//i.test(url) || /\.(mp4|mkv|avi|mov|m4v|wmv)(\?|$)/i.test(url);
      var type = sxe && (isVod || /\/series\//i.test(url)) ? 'series' : isVod ? 'movie' : 'live';
      var g = cur['group-title'] || group || '-';
      var ck = type + '|' + g;
      if (!catIndex[ck]) {
        catIndex[ck] = 'g' + U.hash(g);
        data[type].cats.push({ id: catIndex[ck], name: g === '-' ? T('all') : g });
      }
      if (type === 'series') {
        addEpisode(data.series, seriesIndex, catIndex[ck], sxe, url, cur['tvg-logo'] || '');
        data.count++;
        cur = null;
        continue;
      }
      var item = {
        type: type, id: U.hash(url), name: title,
        logo: cur['tvg-logo'] || '', cat: catIndex[ck], url: url
      };
      if (type === 'live') item.num = data.live.items.length + 1;
      data[type].items.push(item);
      data.count++;
      cur = null;
    }
    return data;
  }

  M3U.prototype.hasType = function (type) {
    return !!(this.data && this.data[type] && this.data[type].items.length);
  };
  M3U.prototype.categories = function (type) {
    return Promise.resolve(this.hasType(type) ? this.data[type].cats.slice() : []);
  };
  M3U.prototype.items = function (type, cat) {
    if (!this.hasType(type)) return Promise.resolve([]);
    var all = this.data[type].items;
    return Promise.resolve(cat === 'all' ? all : all.filter(function (x) { return x.cat === cat; }));
  };
  M3U.prototype.vodInfo = function () { return Promise.resolve({}); };
  M3U.prototype.seriesInfo = function (id) {
    var eps = (this.data && this.data.series.eps[id]) || [];
    var by = {};
    eps.forEach(function (e) { (by[e.season] = by[e.season] || []).push(e); });
    var seasons = Object.keys(by).map(Number).sort(function (a, b) { return a - b; }).map(function (n) {
      return { num: n, episodes: by[n].sort(function (a, b) { return a.episode - b.episode; }) };
    });
    return Promise.resolve({ seasons: seasons });
  };
  M3U.prototype.streamUrl = function (item) { return item.url; };
  M3U.prototype.hasAltStream = function () { return false; };
  M3U.prototype.shortEpg = function () { return Promise.resolve([]); };

  /* ================= public, with adult filter ================= */
  function adultIds(type) {
    if (!Store.settings().hideAdult) return Promise.resolve(null);
    return src.categories(type).then(function (cats) {
      var ids = {};
      cats.forEach(function (c) { if (ADULT.test(c.name)) ids[c.id] = 1; });
      return ids;
    }, function () { return null; });
  }

  return {
    create: function (acc) {
      src = acc.type === 'm3u' ? new M3U(acc) : new Xtream(acc);
      return src;
    },
    reset: function () { src = null; },
    clearCache: function () { if (src) { src.cache = {}; src.pending = {}; } },
    login: function () { return src.login(); },
    hasType: function (type) { return !!src && src.hasType(type); },
    categories: function (type) {
      return src.categories(type).then(function (cats) {
        if (!Store.settings().hideAdult) return cats;
        return cats.filter(function (c) { return !ADULT.test(c.name); });
      });
    },
    items: function (type, cat) {
      return Promise.all([src.items(type, cat || 'all'), adultIds(type)]).then(function (r) {
        var list = r[0], bad = r[1];
        if (!bad) return list;
        return list.filter(function (x) { return !bad[x.cat]; });
      });
    },
    vodInfo: function (id) { return src.vodInfo(id); },
    seriesInfo: function (id, item) { return src.seriesInfo(id, item); },
    streamUrl: function (item, alt) { return item.url && !alt ? item.url : src.streamUrl(item, alt); },
    hasAltStream: function (item) { return !item.url && src.hasAltStream(item); },
    shortEpg: function (id) { return src.shortEpg(id); },
    isXtream: function () { return src instanceof Xtream; },
    _parseM3U: parseM3U
  };
})();
