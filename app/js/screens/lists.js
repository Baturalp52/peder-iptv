/* Search and Favorites: simple vertical lists. */

function typeLabel(item) {
  return { live: T('channel'), movie: T('movie'), series: T('seriesOne'), episode: T('episode') }[item.type] || '';
}

/** Open whatever was chosen in a list. `list` = the live channels around it (for ▲▼ zapping). */
function openFromList(item, liveList) {
  if (item.type === 'live') {
    var idx = liveList ? liveList.indexOf(item) : -1;
    App.play(idx >= 0 ? { item: item, queue: liveList, index: idx } : { item: item });
  } else if (item.type === 'movie') UI.push(Screens.movie(item));
  else if (item.type === 'series') UI.push(Screens.series(item));
  else App.playWithResume({ item: item });
}

Screens.search = function (opts) {
  'use strict';
  opts = opts || {};
  var h = U.h;
  var types = ['live', 'movie', 'series'].filter(function (t) { return Api.hasType(t); });
  var filter = opts.type || 'all';
  var pool = {};          // type -> items
  var ready = false;
  var MAX = 80;

  var input = h('input', { type: 'text', placeholder: T('searchPh'), autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false' });
  input._onEnter = function () { run(); var f = results.querySelector('.focusable'); if (f) Nav.focus(f); };
  var field = h('div', { class: 'field search-field focusable default-focus', action: function () { input.focus(); } }, UI.icon('search'), input);

  var filters = h('div', { class: 'tabs', 'data-group': 'filters' });
  var filterBtns = {};
  [['all', T('all')], ['live', T('liveTv')], ['movie', T('movies')], ['series', T('series')]].forEach(function (f) {
    if (f[0] !== 'all' && types.indexOf(f[0]) < 0) return;
    var b = UI.button(f[1], null, function () { filter = f[0]; paintFilters(); prepare(); }, 'tab');
    filterBtns[f[0]] = b;
    filters.appendChild(b);
  });

  var results = h('div', { class: 'list results', 'data-scroll': 'y', 'data-group': 'results' }, UI.message(T('searchHint'), 'small'));
  var el = h('div', { class: 'search' },
    UI.header(T('search')),
    h('div', { class: 'body search-body' }, h('div', { class: 'search-top' }, field, filters), results));

  function paintFilters() {
    Object.keys(filterBtns).forEach(function (k) { filterBtns[k].classList.toggle('active', k === filter); });
  }

  function wanted() { return filter === 'all' ? types : [filter]; }

  /** Load the full lists needed for searching (once). */
  function prepare() {
    var missing = wanted().filter(function (t) { return !pool[t]; });
    if (!missing.length) { ready = true; run(); return; }
    ready = false;
    U.clear(results);
    results.appendChild(UI.message(T('preparingSearch'), 'small'));
    Promise.all(missing.map(function (t) {
      return Api.items(t, 'all').then(function (list) {
        list.forEach(function (x) { x._n = x._n || U.norm(x.name); });
        pool[t] = list;
      }, function () { pool[t] = []; });
    })).then(function () { ready = true; run(); });
  }

  var lastRun = null;
  function run(force) {
    if (!ready) return;
    var q = U.norm(input.value);
    if (!force && lastRun === q + '|' + filter) return; // nothing changed: keep the focus where it is
    lastRun = q + '|' + filter;
    var hadFocus = results.contains(Nav.current());
    U.clear(results);
    if (q.length < 2) { results.appendChild(UI.message(T('searchHint'), 'small')); return; }
    var words = q.split(' ');
    var count = 0;
    wanted().forEach(function (t) {
      var found = [];
      var list = pool[t] || [];
      for (var i = 0; i < list.length && found.length < MAX; i++) {
        var n = list[i]._n;
        var ok = true;
        for (var w = 0; w < words.length; w++) if (n.indexOf(words[w]) < 0) { ok = false; break; }
        if (ok) found.push(list[i]);
      }
      // names starting with the search text first
      found.sort(function (a, b) { return (a._n.indexOf(q) === 0 ? 0 : 1) - (b._n.indexOf(q) === 0 ? 0 : 1); });
      found.forEach(function (item) {
        results.appendChild(UI.row(item, function () { openFromList(item, t === 'live' ? found : null); }, {
          sub: typeLabel(item) + (item.year ? '  ·  ' + item.year : ''),
          num: t === 'live' ? item.num : undefined
        }));
        count++;
      });
    });
    if (!count) results.appendChild(UI.message(T('noResults'), 'small'));
    else if (hadFocus) Nav.focus(results.querySelector('.focusable'));
  }

  input.addEventListener('input', U.debounce(run, 450));

  paintFilters();
  prepare();

  return {
    name: 'search',
    el: el,
    onShow: function (returning) { if (returning) run(true); /* refresh watched marks */ }
  };
};

Screens.favorites = function () {
  'use strict';
  var h = U.h;
  var list = h('div', { class: 'list fav-list', 'data-scroll': 'y', 'data-group': 'favs' });
  var el = h('div', { class: 'favorites' },
    UI.header(T('favorites')),
    h('div', { class: 'body' }, list));

  function paint() {
    U.clear(list);
    var favs = Store.favorites();
    if (!favs.length) { list.appendChild(UI.message(T('noFavorites'))); return; }
    var order = ['live', 'movie', 'series', 'episode'];
    var titles = { live: T('liveTv'), movie: T('movies'), series: T('series'), episode: T('episode') };
    order.forEach(function (t) {
      var group = favs.filter(function (f) { return f.type === t; });
      if (!group.length) return;
      list.appendChild(h('h2', { class: 'list-head', text: titles[t] }));
      group.forEach(function (item) {
        var rowEl = UI.row(item, function () { openFromList(item, t === 'live' ? group : null); }, {
          num: t === 'live' ? item.num : undefined, sub: typeLabel(item)
        });
        list.appendChild(h('div', { class: 'lrow' }, rowEl, UI.favButton(item, function (on) {
          if (!on) { paint(); Nav.focusFirst(list.querySelector('.focusable') ? list : el); }
        })));
      });
    });
  }
  paint();

  return {
    name: 'favorites',
    el: el,
    onShow: function (returning) { if (returning) paint(); }
  };
};
