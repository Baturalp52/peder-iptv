/* Screen stack, dialogs, loading overlay, toast, icons and shared building blocks. */
var Screens = {};

var UI = (function () {
  'use strict';
  var h = U.h;

  var stack = [];
  var dialog = null;
  var busyCancel = null;
  var screensEl, layerEl, busyEl, toastEl;

  /* ---------------- icons (stroke icons, 24x24) ---------------- */
  var ICONS = {
    tv: '<rect x="2" y="7" width="20" height="15" rx="2"/><polyline points="17 2 12 7 7 2"/>',
    film: '<rect x="2" y="2" width="20" height="20" rx="2.2"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="2" y1="7" x2="7" y2="7"/><line x1="2" y1="17" x2="7" y2="17"/><line x1="17" y1="17" x2="22" y2="17"/><line x1="17" y1="7" x2="22" y2="7"/>',
    series: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
    settings: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
    back: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
    play: '<polygon points="6 3 20 12 6 21 6 3"/>',
    pause: '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    circle: '<circle cx="12" cy="12" r="9"/>',
    restart: '<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>',
    next: '<polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    refresh: '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
    clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    list: '<line x1="9" y1="6" x2="21" y2="6"/><line x1="9" y1="12" x2="21" y2="12"/><line x1="9" y1="18" x2="21" y2="18"/><circle cx="4" cy="6" r="1.2"/><circle cx="4" cy="12" r="1.2"/><circle cx="4" cy="18" r="1.2"/>',
    subtitles: '<rect x="2" y="4" width="20" height="16" rx="2.5"/><line x1="6" y1="12" x2="10" y2="12"/><line x1="13" y1="12" x2="18" y2="12"/><line x1="6" y1="16" x2="15" y2="16"/>',
    x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    up: '<polyline points="18 15 12 9 6 15"/>',
    down: '<polyline points="6 9 12 15 18 9"/>'
  };

  function icon(name, cls) {
    var span = document.createElement('span');
    span.className = 'icon' + (cls ? ' ' + cls : '');
    span.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
      'stroke-linecap="round" stroke-linejoin="round">' + (ICONS[name] || '') + '</svg>';
    return span;
  }

  /* ---------------- building blocks ---------------- */
  function button(label, iconName, action, cls) {
    return h('div', { class: 'btn focusable' + (cls ? ' ' + cls : ''), action: action, role: 'button' },
      iconName ? icon(iconName) : null, h('span', { class: 'btn-label', text: label }));
  }

  function clock() { return h('div', { class: 'clock', text: U.clockTime() }); }

  function header(title, opts) {
    opts = opts || {};
    return h('div', { class: 'header' },
      opts.back === false ? null : button(T('back'), 'back', function () { back(); }, 'back-btn'),
      h('h1', { class: 'title', text: title }),
      h('div', { class: 'spacer' }),
      opts.right || null,
      clock());
  }

  /** Picture with a nice fallback (first letter) if missing or broken. */
  function picture(src, name, cls) {
    var box = h('div', { class: 'pic ' + (cls || '') });
    var letter = h('div', { class: 'pic-ph', text: String(name || '?').replace(/^[^A-Za-z0-9ÇĞİÖŞÜçğıöşü]+/, '').charAt(0).toUpperCase() || '?' });
    box.appendChild(letter);
    if (src) {
      var img = h('img', { alt: '' });
      img.onload = function () { box.classList.add('loaded'); };
      img.onerror = function () { if (img.parentNode) img.parentNode.removeChild(img); };
      img.src = src;
      box.appendChild(img);
    }
    return box;
  }

  /** "12 min left" for a started video (from saved data), or ''. */
  function leftText(k) {
    var rem = Store.remaining(k);
    return rem > 0 ? T('timeLeft', { time: I18n.duration(rem) }) : '';
  }

  function progressBar(ratio) {
    var bar = h('div', { class: 'pbar' }, h('i', { style: 'width:' + Math.round(ratio * 100) + '%' }));
    return bar;
  }

  /** Poster card for movies / series / episodes. */
  function card(item, action, opts) {
    opts = opts || {};
    var k = Store.key(item);
    var watched = Store.isWatched(k);
    var ratio = Store.ratio(k);
    var pic = picture(item.logo, item.seriesName || item.name, 'poster' + (item.type === 'live' ? ' wide' : ''));
    if (watched) pic.appendChild(h('div', { class: 'badge ok' }, icon('check'), T('watched')));
    if (ratio > 0) pic.appendChild(progressBar(ratio));
    if (item.type === 'live') pic.appendChild(h('div', { class: 'badge live', text: T('liveTv') }));
    var title = item.type === 'episode' ? (item.seriesName || item.name) : item.name;
    var sub = opts.sub || (item.type === 'episode' ? T('seasonEpisode', { s: item.season, e: item.episode }) : '');
    var left = ratio > 0 ? leftText(k) : '';
    return h('div', { class: 'card focusable', action: action, 'data-fkey': k },
      pic,
      h('div', { class: 'card-title', text: title }),
      sub ? h('div', { class: 'card-sub', text: sub }) : null,
      left ? h('div', { class: 'card-sub left', text: left }) : null);
  }

  /** One line in a list (channels, search results, favorites). */
  function row(item, action, opts) {
    opts = opts || {};
    var k = Store.key(item);
    var watched = item.type !== 'live' && item.type !== 'series' && Store.isWatched(k);
    var ratio = item.type !== 'live' ? Store.ratio(k) : 0;
    var right = null;
    if (watched) right = h('div', { class: 'badge ok inline' }, icon('check'), T('watched'));
    var sub = [opts.sub, ratio > 0 ? leftText(k) : ''].filter(Boolean).join('  ·  ');
    return h('div', { class: 'row focusable', action: action, 'data-fkey': k },
      opts.num !== undefined ? h('div', { class: 'row-num', text: String(opts.num) }) : null,
      picture(item.logo, item.name, 'row-logo'),
      h('div', { class: 'row-text' },
        h('div', { class: 'row-name', text: item.name }),
        sub ? h('div', { class: 'row-sub', text: sub }) : null,
        ratio > 0 ? progressBar(ratio) : null),
      right);
  }

  /** Star button for adding / removing a favorite. */
  function favButton(item, onChange) {
    var btn = h('div', { class: 'star-btn focusable', role: 'button' }, icon('star'));
    function paint() { btn.classList.toggle('on', Store.isFav(item)); }
    btn._action = function () {
      var on = Store.toggleFav(item);
      paint();
      toast(on ? T('addedFav') : T('removedFav'));
      if (onChange) onChange(on);
    };
    paint();
    return btn;
  }

  function message(text, cls) { return h('div', { class: 'message ' + (cls || ''), text: text }); }

  /* ---------------- screen stack ---------------- */
  function top() { return stack[stack.length - 1] || null; }

  function topLayer() {
    if (dialog) return dialog.el;
    var t = top();
    return t ? t.el : null;
  }

  function restoreFocus(s) {
    var el = s.lastFocus;
    if (el && !s.el.contains(el) && s.lastFocusKey) {
      el = s.el.querySelector('[data-fkey="' + s.lastFocusKey + '"]');
    }
    if (el && s.el.contains(el) && Nav.isFocusable(el)) Nav.focus(el);
    else if (s.initialFocus) s.initialFocus(); else Nav.focusFirst(s.el);
  }

  function push(s) {
    var prev = top();
    if (prev) {
      prev.lastFocus = Nav.current();
      prev.lastFocusKey = prev.lastFocus && prev.lastFocus.getAttribute('data-fkey');
      prev.el.classList.add('hidden');
      if (prev.onHide) prev.onHide();
    }
    s.el.classList.add('screen');
    stack.push(s);
    screensEl.appendChild(s.el);
    if (s.onShow) s.onShow(false);
    if (s.initialFocus) s.initialFocus(); else Nav.focusFirst(s.el);
  }

  function destroy(s) {
    if (s.destroy) s.destroy();
    if (s.el.parentNode) s.el.parentNode.removeChild(s.el);
  }

  function pop() {
    if (stack.length < 2) return;
    destroy(stack.pop());
    var s = top();
    s.el.classList.remove('hidden');
    if (s.onShow) s.onShow(true);
    restoreFocus(s);
  }

  /** Replace the whole stack with one screen (e.g. after sign in). */
  function reset(s) {
    closeDialog();
    while (stack.length) destroy(stack.pop());
    push(s);
  }

  function back() {
    if (dialog) { if (dialog.opts.cancel !== false) { var c = dialog.opts.cancel; closeDialog(); if (typeof c === 'function') c(); } return; }
    var s = top();
    if (s && s.onBack && s.onBack()) return;
    if (stack.length > 1) pop(); else App.askExit();
  }

  function handleKey(e) {
    if (dialog) {
      if (dialog.opts.onKey && dialog.opts.onKey(e)) return true;
      return false;
    }
    var s = top();
    return !!(s && s.onKey && s.onKey(e));
  }

  /* ---------------- dialog ---------------- */
  /**
   * showDialog({ title, text, buttons: [{label, icon, action, primary}], cancel: fn|false })
   * Back closes the dialog (unless cancel === false).
   */
  function showDialog(opts) {
    closeDialog();
    var prevFocus = Nav.current();
    var btns = h('div', { class: 'dialog-buttons', 'data-group': 'dlg' });
    var textEl = h('div', { class: 'dialog-text', text: opts.text || '' });
    var first = null;
    (opts.buttons || [{ label: T('ok') }]).forEach(function (b, i) {
      var el = button(b.label, b.icon, function () {
        closeDialog(true);
        if (b.action) b.action();
      }, b.primary ? 'primary' : '');
      if (b.primary || i === 0) { if (!first || b.primary) first = el; }
      btns.appendChild(el);
    });
    var inner;
    var box = h('div', { class: 'dialog-back' },
      inner = h('div', { class: 'dialog' },
        opts.title ? h('div', { class: 'dialog-title', text: opts.title }) : null,
        textEl,
        btns));
    layerEl.appendChild(box);
    dialog = { el: box, opts: opts, prevFocus: prevFocus, textEl: textEl };
    // a click outside the box = Back (if this dialog may be cancelled)
    var d = dialog;
    d.endPopup = Nav.popup(inner, function () { if (dialog === d && opts.cancel !== false) back(); });
    Nav.focus(first);
    return dialog;
  }

  function closeDialog(byButton) {
    if (!dialog) return;
    var d = dialog;
    dialog = null;
    if (d.endPopup) d.endPopup();
    if (d.opts.onClose) d.opts.onClose();
    if (d.el.parentNode) d.el.parentNode.removeChild(d.el);
    if (d.prevFocus && Nav.isFocusable(d.prevFocus)) Nav.focus(d.prevFocus, { noScroll: true });
    else { var t = top(); if (t) restoreFocus(t); }
    return byButton;
  }

  /* ---------------- busy overlay & toast ---------------- */
  function busy(text, onCancel) {
    busyEl.querySelector('.busy-text').textContent = text || T('loading');
    busyEl.classList.remove('hidden');
    busyCancel = onCancel || null;
  }
  function idle() { busyEl.classList.add('hidden'); busyCancel = null; }
  function isBusy() { return !busyEl.classList.contains('hidden'); }
  function cancelBusy() { if (busyCancel) { var c = busyCancel; idle(); c(); } }

  var toastTimer = null;
  function toast(text) {
    toastEl.textContent = text;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.add('hidden'); }, 2500);
  }

  function init() {
    screensEl = document.getElementById('screens');
    layerEl = document.getElementById('layer');
    busyEl = document.getElementById('busy');
    toastEl = document.getElementById('toast');
    setInterval(function () {
      var t = U.clockTime();
      var list = document.querySelectorAll('.clock');
      for (var i = 0; i < list.length; i++) list[i].textContent = t;
    }, 10000);
  }

  return {
    init: init,
    icon: icon, button: button, header: header, picture: picture, progressBar: progressBar, leftText: leftText,
    card: card, row: row, favButton: favButton, message: message, clock: clock,
    push: push, pop: pop, reset: reset, back: back, top: top, topLayer: topLayer, handleKey: handleKey,
    stackSize: function () { return stack.length; },
    showDialog: showDialog, closeDialog: closeDialog, dialogOpen: function () { return !!dialog; },
    busy: busy, idle: idle, isBusy: isBusy, cancelBusy: cancelBusy, toast: toast
  };
})();
