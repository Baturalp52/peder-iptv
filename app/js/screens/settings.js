/* Settings: each line changes its value when OK is pressed. */
Screens.settings = function () {
  'use strict';
  var h = U.h;
  var list = h('div', { class: 'settings-list', 'data-scroll': 'y', 'data-group': 'settings' });
  var el = h('div', { class: 'settings' }, UI.header(T('settings')), h('div', { class: 'body' }, list));

  function option(id, label, hint, values, onChange) {
    var cur = Store.settings()[id];
    var idx = 0;
    values.forEach(function (v, i) { if (v.id === cur) idx = i; });
    var valEl = h('div', { class: 'set-value', text: values[idx].name });
    var rowEl = h('div', { class: 'set-row focusable', 'data-fkey': 'set-' + id, action: function () {
      idx = (idx + 1) % values.length;
      Store.setSetting(id, values[idx].id);
      valEl.textContent = values[idx].name;
      if (onChange) onChange(values[idx].id);
    } },
      h('div', { class: 'set-text' }, h('div', { class: 'set-label', text: label }), hint ? h('div', { class: 'set-hint', text: hint }) : null),
      valEl);
    return rowEl;
  }

  function action(label, hint, iconName, fn, fkey) {
    return h('div', { class: 'set-row focusable', action: fn, 'data-fkey': fkey || null },
      h('div', { class: 'set-text' }, h('div', { class: 'set-label', text: label }), hint ? h('div', { class: 'set-hint', text: hint }) : null),
      h('div', { class: 'set-value' }, UI.icon(iconName)));
  }

  function info(label, value) {
    return h('div', { class: 'set-row info' }, h('div', { class: 'set-text' }, h('div', { class: 'set-label', text: label })),
      h('div', { class: 'set-value muted', text: value }));
  }

  function rebuild() {
    U.clear(list);
    var onOff = [{ id: true, name: T('on') }, { id: false, name: T('off') }];
    list.appendChild(option('lang', T('language'), null,
      I18n.languages.map(function (l) { return { id: l.id, name: l.name }; }),
      function (v) { I18n.set(v); App.restartUi(); }));
    list.appendChild(option('textSize', T('textSize'), null,
      [{ id: 'normal', name: T('sizeNormal') }, { id: 'large', name: T('sizeLarge') }, { id: 'xl', name: T('sizeXL') }],
      function () { App.applyTextSize(); }));
    if (Api.isXtream()) {
      list.appendChild(option('liveFormat', T('liveFormat'), T('liveFormatHint'),
        [{ id: 'm3u8', name: 'HLS (m3u8)' }, { id: 'ts', name: 'MPEG-TS (ts)' }]));
    }
    list.appendChild(option('startup', T('startup'), null,
      [{ id: 'home', name: T('startupHome') }, { id: 'live', name: T('startupLast') }]));
    list.appendChild(option('hideAdult', T('hideAdult'), null, onOff));
    list.appendChild(action(T('reload'), T('reloadHint'), 'refresh', function () { App.reload(); }));
    list.appendChild(action(T('clearHistory'), null, 'restart', function () {
      UI.showDialog({
        title: T('clearHistory'), text: T('clearHistoryQ'),
        buttons: [
          { label: T('no') },
          { label: T('yes'), action: function () { Store.clearHistory(); UI.toast(T('done')); } }
        ]
      });
    }));
    list.appendChild(action(T('signOut'), null, 'logout', function () {
      UI.showDialog({
        title: T('signOut'), text: T('signOutQ'),
        buttons: [
          { label: T('no') },
          { label: T('signOut'), icon: 'logout', action: function () { App.signOut(); } }
        ]
      });
    }));

    storageSection();

    var acc = Store.account() || {};
    var ai = App.accountInfo() || {};
    list.appendChild(h('h2', { class: 'list-head', text: T('account') }));
    if (acc.type === 'm3u') list.appendChild(info(T('m3uUrl'), acc.url));
    else {
      list.appendChild(info(T('server'), acc.server || ''));
      list.appendChild(info(T('username'), acc.user || ''));
      list.appendChild(info(T('expires'), ai.expires ? new Date(ai.expires).toLocaleDateString(I18n.locale()) : T('unlimited')));
    }
    list.appendChild(info(T('version'), App.version));
  }

  function size(n) {
    if (n < 1000) return n + ' B';
    if (n < 1000 * 1000) return (n / 1000).toFixed(n < 10000 ? 1 : 0) + ' KB';
    return (n / 1000 / 1000).toFixed(2) + ' MB';
  }

  /** How much is saved on the TV, and buttons to clean it. */
  function storageSection() {
    var u = Store.usage();
    var MAX = 5 * 1000 * 1000; // the TV browser allows about 5 MB per app
    list.appendChild(h('h2', { class: 'list-head', text: T('storage') }));
    var meter = h('div', { class: 'set-row info storage-meter' },
      h('div', { class: 'set-text' },
        h('div', { class: 'set-label', text: T('storageUsed') }),
        h('div', { class: 'pbar storage-bar' }, h('i', { style: 'width:' + Math.max(1, Math.min(100, u.total / MAX * 100)).toFixed(1) + '%' }))),
      h('div', { class: 'set-value', text: T('storageOf', { used: size(u.total), max: '5 MB' }) }));
    list.appendChild(meter);
    [['progress', 'storageProgress'], ['favs', 'storageFavs'], ['history', 'storageHistory'], ['ui', 'storageUi'],
      ['settings', 'storageSettings'], ['other', 'storageOther']].forEach(function (p) {
      var part = u.parts[p[0]];
      if (p[0] === 'other' && !part.size) return;
      var val = size(part.size) + (part.count ? '   (' + (part.count === 1 ? T('itemsOne') : T('itemsN', { n: part.count })) + ')' : '');
      list.appendChild(info(T(p[1]), val));
    });
    list.appendChild(h('div', { class: 'set-note', text: T('storageHint') }));
    list.appendChild(action(T('cleanUp'), T('cleanUpHint'), 'refresh', function () {
      var before = Store.usage().total;
      Store.cleanUp();
      var freed = Math.max(0, before - Store.usage().total);
      UI.toast(T('cleanedUp', { size: size(freed) }));
      rebuildAndFocus('st-clean');
    }, 'st-clean'));
    list.appendChild(action(T('clearAll'), T('clearAllHint'), 'x', function () {
      UI.showDialog({
        title: T('clearAll'), text: T('clearAllQ'),
        buttons: [
          { label: T('no') },
          { label: T('yes'), action: function () { Store.clearAll(); UI.toast(T('done')); rebuildAndFocus('st-all'); } }
        ]
      });
    }, 'st-all'));
  }

  function rebuildAndFocus(fkey) {
    var top = list.scrollTop;
    rebuild();
    list.scrollTop = top;
    var f = list.querySelector('[data-fkey="' + fkey + '"]');
    if (f) Nav.focus(f, { noScroll: true });
  }

  rebuild();

  return {
    name: 'settings',
    el: el,
    initialFocus: function () { Nav.focus(list.querySelector('.focusable')); }
  };
};
