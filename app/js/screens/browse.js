/*
 * Browse Live TV / Movies / Series: categories on the left, content on the right.
 * Remembers the chosen category and position (also after the TV is turned off).
 */
Screens.browse = function (type) {
  'use strict';
  var h = U.h;
  var stateKey = 'browse.' + type;
  var state = Store.ui(stateKey, { cat: 'all', idx: 0 });
  var title = { live: T('liveTv'), movie: T('movies'), series: T('series') }[type];
  var isList = type === 'live';
  var CHUNK = isList ? 40 : 48;

  var catsEl = h('div', { class: 'cats', 'data-scroll': 'y', 'data-group': 'cats' });
  var itemsEl = h('div', { class: isList ? 'list' : 'grid' });
  var content = h('div', { class: 'content', 'data-scroll': 'y', 'data-group': 'items' }, itemsEl);
  var searchBtn = UI.button(T('search'), 'search', function () { UI.push(Screens.search({ type: type })); });
  var el = h('div', { class: 'browse browse-' + type },
    UI.header(title, { right: searchBtn }),
    h('div', { class: 'browse-main' }, catsEl, content));

  var items = [];
  var itemEls = [];
  var curCat = null;
  var reqId = 0;
  var catEls = {};
  var self;

  // scrolling with the Magic Remote wheel: draw more items before reaching the end
  content.addEventListener('scroll', function () {
    if (content.scrollTop + content.clientHeight > content.scrollHeight - 700) renderMore();
  });

  function saveState() { Store.setUi(stateKey, { cat: state.cat, idx: state.idx }); }

  var focusSelect = U.debounce(function (id) { if (id !== curCat) select(id, false, 0); }, 700);

  function addCat(id, name, iconName) {
    var c = h('div', { class: 'cat focusable', 'data-fkey': 'cat-' + id, action: function () { select(id, true, 0); } },
      iconName ? UI.icon(iconName) : null, h('span', { class: 'cat-name', text: name }));
    // arrow keys: moving onto a category shows it after a moment.
    // pointer: just pointing at a category does nothing; it opens only when clicked.
    c._onFocus = function () { if (!Nav.byPointer()) focusSelect(id); };
    catsEl.appendChild(c);
    catEls[id] = c;
  }

  function openItem(i) {
    var item = items[i];
    if (type === 'live') {
      App.play({
        item: item, queue: items, index: i,
        onChange: function (idx) {
          state.idx = idx; saveState();
          while (idx >= itemEls.length && renderMore()) { /* render up to the channel */ }
          if (itemEls[idx]) { self.lastFocus = itemEls[idx]; self.lastFocusKey = null; }
        }
      });
    } else if (type === 'movie') {
      UI.push(Screens.movie(item));
    } else {
      UI.push(Screens.series(item));
    }
  }

  function makeItemEl(item, i) {
    var node, focusEl;
    if (isList) {
      focusEl = UI.row(item, function () { openItem(i); }, { num: item.num });
      node = h('div', { class: 'lrow' }, focusEl, UI.favButton(item, function () {
        if (curCat === 'fav') refresh();
      }));
    } else {
      focusEl = node = UI.card(item, function () { openItem(i); }, {
        sub: item.year || ''
      });
    }
    focusEl._idx = i;
    itemEls[i] = focusEl;
    return node;
  }

  /** Render the next chunk; returns false when everything is rendered. */
  function renderMore() {
    var start = itemEls.length;
    if (start >= items.length) return false;
    var end = Math.min(items.length, start + CHUNK);
    var frag = document.createDocumentFragment();
    for (var i = start; i < end; i++) frag.appendChild(makeItemEl(items[i], i));
    itemsEl.appendChild(frag);
    return true;
  }

  function renderAll(focusIdx, focusItems) {
    U.clear(itemsEl);
    itemEls = [];
    if (!items.length) {
      itemsEl.appendChild(UI.message(curCat === 'fav' ? T('noFavorites') : T('noItems')));
      return;
    }
    renderMore();
    while (focusIdx >= itemEls.length && renderMore()) { /* make sure the remembered item exists */ }
    var target = itemEls[Math.min(focusIdx, itemEls.length - 1)];
    content._navLast = target;
    var cur = Nav.current();
    // only move the focus if the person is still on this category (did not move on meanwhile)
    if (focusItems && (cur === catEls[curCat] || !el.contains(cur))) Nav.focus(target);
  }

  function select(id, focusItems, focusIdx) {
    focusSelect.cancel();
    curCat = id;
    Object.keys(catEls).forEach(function (k) { catEls[k].classList.toggle('active', k === id); });
    if (state.cat !== id) { state.cat = id; state.idx = 0; saveState(); }
    var my = ++reqId;
    U.clear(itemsEl);
    itemEls = [];
    itemsEl.appendChild(UI.message(T('loading')));
    content.scrollTop = 0;
    var p = id === 'fav'
      ? Promise.resolve(Store.favorites().filter(function (x) { return x.type === type; }))
      : Api.items(type, id);
    p.then(function (list) {
      if (my !== reqId) return;
      items = list;
      renderAll(focusIdx || 0, focusItems);
    }, function (e) {
      if (my !== reqId) return;
      U.clear(itemsEl);
      itemsEl.appendChild(UI.message(App.errorText(e), 'error'));
      itemsEl.appendChild(UI.button(T('tryAgain'), 'refresh', function () { select(id, true, 0); }));
    });
  }

  /** Re-draw the visible items (after watching something), keeping the scroll position. */
  function refresh() {
    if (curCat === 'fav') {
      items = Store.favorites().filter(function (x) { return x.type === type; });
    }
    var top = content.scrollTop;
    var count = itemEls.length;
    U.clear(itemsEl);
    itemEls = [];
    if (!items.length) { itemsEl.appendChild(UI.message(curCat === 'fav' ? T('noFavorites') : T('noItems'))); return; }
    while (itemEls.length < count && renderMore()) { /* same amount as before */ }
    if (!itemEls.length) renderMore();
    content.scrollTop = top;
  }

  function loadCategories() {
    addCat('fav', T('favorites'), 'star');
    addCat('all', T('all'));
    var loadingEl = UI.message(T('loading'), 'small');
    catsEl.appendChild(loadingEl);
    Api.categories(type).then(function (cats) {
      catsEl.removeChild(loadingEl);
      cats.forEach(function (c) { addCat(c.id, c.name); });
      start();
    }, function () {
      if (loadingEl.parentNode) catsEl.removeChild(loadingEl);
      start();
    });
  }

  function start() {
    var cat = catEls[state.cat] ? state.cat : 'all';
    Nav.focus(catEls[cat]);
    // go straight back to the remembered item
    select(cat, true, state.idx || 0);
  }

  self = {
    name: 'browse',
    el: el,
    initialFocus: function () { /* set in start() */ },
    onShow: function (returning) { if (returning && type !== 'live') refresh(); else if (returning && curCat === 'fav') refresh(); },
    onFocus: function (f) {
      if (f._idx === undefined) return;
      state.idx = f._idx;
      saveState();
      if (f._idx >= itemEls.length - (isList ? 8 : 12)) renderMore();
    },
    destroy: function () { focusSelect.cancel(); reqId++; }
  };

  loadCategories();
  return self;
};
