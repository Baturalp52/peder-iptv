/* Home: a few big, colorful buttons + "Continue watching". */
Screens.home = function () {
  'use strict';
  var h = U.h;

  function tile(label, iconName, cls, action) {
    return h('div', { class: 'tile focusable ' + cls, action: action, 'data-fkey': 'tile-' + cls },
      UI.icon(iconName), h('div', { class: 'tile-label', text: label }));
  }

  var tiles = h('div', { class: 'tiles', 'data-group': 'tiles' });
  if (Api.hasType('live')) tiles.appendChild(tile(T('liveTv'), 'tv', 'live', function () { UI.push(Screens.browse('live')); }));
  if (Api.hasType('movie')) tiles.appendChild(tile(T('movies'), 'film', 'movie', function () { UI.push(Screens.browse('movie')); }));
  if (Api.hasType('series')) tiles.appendChild(tile(T('series'), 'series', 'series', function () { UI.push(Screens.browse('series')); }));
  tiles.appendChild(tile(T('favorites'), 'star', 'fav', function () { UI.push(Screens.favorites()); }));

  var tools = h('div', { class: 'home-tools', 'data-group': 'tools' },
    UI.button(T('search'), 'search', function () { UI.push(Screens.search()); }, 'big'),
    UI.button(T('settings'), 'settings', function () { UI.push(Screens.settings()); }, 'big'));

  var contRow = h('div', { class: 'hrow', 'data-scroll': 'x', 'data-group': 'continue' });
  var contBox = h('div', { class: 'home-continue' }, h('h2', { text: T('continueWatching') }), contRow);

  var body = h('div', { class: 'body home-body', 'data-scroll': 'y' }, tiles, tools, contBox);
  var el = h('div', { class: 'home' }, UI.header(T('appName'), { back: false }), body);

  function buildContinue() {
    U.clear(contRow);
    var list = Store.history().filter(function (x) {
      if (x.type === 'live') return true;
      var p = Store.progress(Store.key(x));
      return p && !p.w && p.p > 0;
    });
    // show the last live channel first, then the rest
    var live = list.filter(function (x) { return x.type === 'live'; }).slice(0, 1);
    var other = list.filter(function (x) { return x.type !== 'live'; }).slice(0, 14);
    live.concat(other).forEach(function (item) {
      contRow.appendChild(UI.card(item, function () {
        if (item.type === 'live') App.play({ item: item });
        else App.play({ item: item, startAt: (Store.progress(Store.key(item)) || {}).p || 0 });
      }, { sub: item.type === 'live' ? (item.num ? T('channel') + ' ' + item.num : T('liveTv')) : null }));
    });
    if (!contRow.firstChild) contRow.appendChild(UI.message(T('nothingToContinue'), 'small'));
  }

  buildContinue();

  return {
    name: 'home',
    el: el,
    onShow: function (returning) { if (returning) buildContinue(); },
    initialFocus: function () { Nav.focus(tiles.firstChild); }
  };
};
