/* Movie details and Series details (seasons + episodes). */

Screens.movie = function (item) {
  'use strict';
  var h = U.h;
  var key = Store.key(item);
  var info = {};

  var posterBox = h('div', { class: 'd-poster' }, UI.picture(item.logo, item.name, 'poster'));
  var metaEl = h('div', { class: 'd-meta' });
  var plotEl = h('div', { class: 'd-plot' });
  var statusEl = h('div', { class: 'd-status' });
  var actions = h('div', { class: 'd-actions', 'data-group': 'actions' });
  var actions2 = h('div', { class: 'd-actions', 'data-group': 'actions2' });

  var el = h('div', { class: 'details' },
    UI.header(T('movie')),
    h('div', { class: 'body d-body' },
      posterBox,
      h('div', { class: 'd-info' },
        h('div', { class: 'd-title', text: item.name }),
        metaEl, statusEl, actions, actions2, plotEl)));

  function playable() {
    var it = Object.assign({}, item);
    if (info.ext) it.ext = info.ext;
    return it;
  }

  function paint() {
    var prog = Store.progress(key);
    var watched = !!(prog && prog.w);
    var resumeAt = prog && !prog.w ? prog.p : 0;
    U.clear(actions); U.clear(actions2); U.clear(statusEl);

    var main;
    if (resumeAt > 0) {
      main = UI.button(T('continueFrom', { time: U.fmtTime(resumeAt) }), 'play', function () {
        App.play({ item: playable(), startAt: resumeAt });
      }, 'primary big');
      actions.appendChild(main);
      actions.appendChild(UI.button(T('startOver'), 'restart', function () {
        App.play({ item: playable(), startAt: 0 });
      }, 'big'));
      statusEl.appendChild(UI.progressBar(Store.ratio(key)));
      statusEl.appendChild(h('div', { class: 'd-left', text: UI.leftText(key) }));
    } else {
      main = UI.button(T('play'), 'play', function () { App.play({ item: playable(), startAt: 0 }); }, 'primary big');
      actions.appendChild(main);
    }
    if (watched) statusEl.appendChild(h('div', { class: 'badge ok inline' }, UI.icon('check'), T('watched')));

    actions2.appendChild(UI.button(watched ? T('markUnwatched') : T('markWatched'), watched ? 'circle' : 'check', function () {
      Store.setWatched(key, !watched);
      paint();
      Nav.focus(actions2.firstChild);
    }));
    var favOn = Store.isFav(item);
    actions2.appendChild(UI.button(favOn ? T('removeFav') : T('addFav'), 'star', function () {
      var on = Store.toggleFav(item);
      UI.toast(on ? T('addedFav') : T('removedFav'));
      paint();
      Nav.focus(actions2.lastChild);
    }, favOn ? 'fav-on' : ''));
    actions.className = 'd-actions';
    return main;
  }

  function paintInfo() {
    var bits = [];
    if (info.year || item.year) bits.push(info.year || item.year);
    if (info.rating || item.rating) bits.push('★ ' + (info.rating || item.rating));
    var dur = Store.duration(key) || info.duration; // the length measured while playing is the most exact
    if (dur) bits.push(I18n.duration(dur));
    if (info.genre) bits.push(info.genre);
    metaEl.textContent = bits.join('   ·   ');
    plotEl.textContent = info.plot || '';
    if (info.cover && info.cover !== item.logo) {
      U.clear(posterBox);
      posterBox.appendChild(UI.picture(info.cover, item.name, 'poster'));
    }
  }

  var mainBtn = paint();
  if (!item.url) {
    Api.vodInfo(item.id).then(function (i) { info = i || {}; paintInfo(); }, function () { /* details are optional */ });
  }
  paintInfo();

  return {
    name: 'movie',
    el: el,
    initialFocus: function () { Nav.focus(mainBtn); },
    onShow: function (returning) {
      if (returning) { mainBtn = paint(); paintInfo(); }
    }
  };
};

Screens.series = function (item) {
  'use strict';
  var h = U.h;
  var data = null;
  var mainRef = null;
  var seasonIdx = 0;
  var flat = [];

  var metaEl = h('div', { class: 'd-meta' });
  var plotEl = h('div', { class: 'd-plot small' });
  var mainBtnBox = h('div', { class: 'd-actions', 'data-group': 'main' });
  var seasonsEl = h('div', { class: 'seasons', 'data-scroll': 'x', 'data-group': 'seasons' });
  var epsEl = h('div', { class: 'episodes', 'data-scroll': 'y', 'data-group': 'eps' }, UI.message(T('loading')));
  var posterBox = h('div', { class: 'd-poster small' }, UI.picture(item.logo, item.name, 'poster'));
  var favBtn = UI.button('', 'star', function () {
    var on = Store.toggleFav(item);
    UI.toast(on ? T('addedFav') : T('removedFav'));
    paintFav();
  });
  function paintFav() {
    var on = Store.isFav(item);
    favBtn.querySelector('.btn-label').textContent = on ? T('removeFav') : T('addFav');
    favBtn.classList.toggle('fav-on', on);
  }
  paintFav();

  var el = h('div', { class: 'details series-details' },
    UI.header(T('seriesOne')),
    h('div', { class: 'body s-body' },
      h('div', { class: 's-left' },
        posterBox,
        h('div', { class: 'd-title', text: item.name }),
        metaEl,
        h('div', { class: 'd-actions', 'data-group': 'fav' }, favBtn),
        plotEl),
      h('div', { class: 's-right' }, mainBtnBox, seasonsEl, epsEl)));

  /** The episode to suggest: the one in progress, or the one after the last watched. */
  function suggestion() {
    var lastIdx = -1;
    var lastT = 0;
    flat.forEach(function (ep, i) {
      var p = Store.progress(Store.key(ep));
      if (p && (p.w || p.p > 0) && (p.t || 0) >= lastT) { lastT = p.t || 0; lastIdx = i; }
    });
    if (lastIdx < 0) return { idx: 0, mode: 'play' };
    var p = Store.progress(Store.key(flat[lastIdx]));
    if (!p.w && p.p > 0) return { idx: lastIdx, mode: 'continue', at: p.p };
    if (lastIdx + 1 < flat.length) return { idx: lastIdx + 1, mode: 'play' };
    return { idx: lastIdx, mode: 'play' };
  }

  function paintMain() {
    U.clear(mainBtnBox);
    if (!flat.length) return null;
    var s = suggestion();
    var ep = flat[s.idx];
    var label = s.mode === 'continue'
      ? T('continueEp', { s: ep.season, e: ep.episode }) + '  (' + U.fmtTime(s.at) + ')'
      : T('playEp', { s: ep.season, e: ep.episode });
    var btn = UI.button(label, 'play', function () {
      App.play({ item: ep, queue: flat, index: s.idx, startAt: s.mode === 'continue' ? s.at : 0 });
    }, 'primary big');
    mainBtnBox.appendChild(btn);
    mainRef = { btn: btn, ep: ep };
    return mainRef;
  }

  function paintSeasons() {
    U.clear(seasonsEl);
    data.seasons.forEach(function (s, i) {
      var b = UI.button(T('season', { n: s.num }), null, function () { selectSeason(i, true); }, 'season-btn');
      b.setAttribute('data-fkey', 'season-' + i);
      if (i === seasonIdx) { b.classList.add('active'); seasonsEl._navLast = b; }
      seasonsEl.appendChild(b);
    });
  }

  function episodeRow(ep) {
    var k = Store.key(ep);
    var idx = flat.indexOf(ep);
    var prog = Store.progress(k);
    var watched = !!(prog && prog.w);
    var ratio = Store.ratio(k);
    var sub = [];
    var dur = Store.duration(k) || ep.duration;
    if (dur) sub.push(I18n.duration(dur));
    if (ratio > 0) sub.push(UI.leftText(k));
    var mainEl = h('div', { class: 'ep-main focusable', 'data-fkey': k, action: function () {
      App.playWithResume({ item: ep, queue: flat, index: idx });
    } },
      h('div', { class: 'ep-num', text: String(ep.episode || '') }),
      h('div', { class: 'ep-text' },
        h('div', { class: 'ep-name', text: ep.name || T('episodeN', { n: ep.episode }) }),
        sub.length ? h('div', { class: 'ep-sub', text: sub.join('  ·  ') }) : null,
        ratio > 0 ? UI.progressBar(ratio) : null),
      watched ? h('div', { class: 'badge ok inline' }, UI.icon('check'), T('watched')) : null);
    var toggle = UI.button(watched ? T('markUnwatched') : T('markWatched'), watched ? 'circle' : 'check', function () {
      Store.setWatched(k, !watched);
      repaintEpisodes(k + '|t');
      paintMain();
    }, 'ep-toggle');
    toggle.setAttribute('data-fkey', k + '|t');
    return h('div', { class: 'ep' + (watched ? ' watched' : '') }, mainEl, toggle);
  }

  function repaintEpisodes(focusKey) {
    var top = epsEl.scrollTop;
    U.clear(epsEl);
    var season = data.seasons[seasonIdx];
    if (!season) { epsEl.appendChild(UI.message(T('noItems'))); return; }
    season.episodes.forEach(function (ep) { epsEl.appendChild(episodeRow(ep)); });
    epsEl.scrollTop = top;
    if (focusKey) {
      var f = epsEl.querySelector('[data-fkey="' + focusKey + '"]');
      if (f) Nav.focus(f);
    }
  }

  function selectSeason(i, focusFirst) {
    seasonIdx = i;
    Store.setUi('season.' + item.id, i);
    Array.prototype.forEach.call(seasonsEl.children, function (b, j) {
      b.classList.toggle('active', j === i);
      if (j === i) seasonsEl._navLast = b;
    });
    epsEl.scrollTop = 0;
    repaintEpisodes();
    if (focusFirst) {
      var first = epsEl.querySelector('.ep-main');
      if (first) Nav.focus(first);
    }
  }

  function load() {
    Api.seriesInfo(item.id, item).then(function (d) {
      data = d;
      flat = [];
      d.seasons.forEach(function (s) { flat = flat.concat(s.episodes); });
      var bits = [];
      if (d.year || item.year) bits.push(d.year || item.year);
      if (d.rating || item.rating) bits.push('★ ' + (d.rating || item.rating));
      if (d.genre) bits.push(d.genre);
      metaEl.textContent = bits.join('   ·   ');
      plotEl.textContent = d.plot || item.plot || '';
      if (d.cover && d.cover !== item.logo) { U.clear(posterBox); posterBox.appendChild(UI.picture(d.cover, item.name, 'poster')); }
      if (!flat.length) { U.clear(epsEl); epsEl.appendChild(UI.message(T('noItems'))); return; }

      var sug = suggestion();
      var sugEp = flat[sug.idx];
      seasonIdx = 0;
      d.seasons.forEach(function (s, i) { if (s.num === sugEp.season) seasonIdx = i; });
      paintSeasons();
      repaintEpisodes();
      var m = paintMain();
      if (m) Nav.focus(m.btn);
      // when moving down into the list, land on the suggested episode
      var sugEl = epsEl.querySelector('[data-fkey="' + Store.key(sugEp) + '"]');
      if (sugEl) epsEl._navLast = sugEl;
    }, function (e) {
      U.clear(epsEl);
      epsEl.appendChild(UI.message(App.errorText(e), 'error'));
      epsEl.appendChild(UI.button(T('tryAgain'), 'refresh', function () { U.clear(epsEl); epsEl.appendChild(UI.message(T('loading'))); load(); }));
    });
  }

  load();

  return {
    name: 'series',
    el: el,
    initialFocus: function () { Nav.focus(mainRef ? mainRef.btn : favBtn); },
    onShow: function (returning) {
      if (!returning || !data) return;
      // the player may have moved on to other episodes / seasons
      var sug = suggestion();
      var sugEp = flat[sug.idx];
      data.seasons.forEach(function (s, i) { if (s.num === sugEp.season) seasonIdx = i; });
      paintSeasons();
      repaintEpisodes();
      paintMain();
    }
  };
};
