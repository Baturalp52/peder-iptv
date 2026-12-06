/*
 * Remote-control navigation.
 * Every element with class "focusable" can be reached with the arrow keys.
 * The element's `_action` function runs on OK / Enter or on a Magic Remote click.
 * Containers with data-group remember their last focused child, so moving back into
 * a list returns to where you were. Containers with data-scroll scroll to keep focus visible.
 */
var Keys = {
  LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13,
  BACK: 461, ESC: 27, BACKSPACE: 8,
  PLAY: 415, PAUSE: 19, PLAYPAUSE: 179, STOP: 413, FF: 417, RW: 412,
  CHUP: 33, CHDOWN: 34,
  RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406
};

var Nav = (function () {
  'use strict';

  var current = null;
  var lastActivate = 0;
  var pointerMoved = false;
  var lastMouse = { x: -1, y: -1 };

  function visible(el) {
    return el.offsetParent !== null && !el.classList.contains('disabled');
  }

  function scope() { return UI.topLayer(); }

  function focusables(root) {
    var list = root.querySelectorAll('.focusable');
    var out = [];
    for (var i = 0; i < list.length; i++) if (visible(list[i])) out.push(list[i]);
    return out;
  }

  /** Remove the focus frame (e.g. the player hides its buttons). */
  function blur() {
    if (current) current.classList.remove('focused');
    current = null;
  }

  function focus(el, opts) {
    if (!el) return;
    if (current && current !== el) current.classList.remove('focused');
    current = el;
    el.classList.add('focused');
    var g = el.parentNode && el.parentNode.closest ? el.parentNode.closest('[data-group]') : null;
    if (g) g._navLast = el;
    if (!(opts && opts.noScroll)) ensureVisible(el);
    if (el._onFocus) el._onFocus(el);
    var screen = UI.top();
    if (screen && screen.onFocus && screen.el.contains(el)) screen.onFocus(el);
  }

  function focusFirst(root) {
    root = root || scope();
    if (!root) return null;
    var pref = root.querySelector('.focusable.default-focus');
    var el = pref && visible(pref) ? pref : focusables(root)[0];
    if (el) focus(el);
    return el || null;
  }

  /** Keep `el` inside its scroll container(s) with a margin. */
  function ensureVisible(el) {
    var sc = el.parentNode && el.parentNode.closest ? el.parentNode.closest('[data-scroll]') : null;
    while (sc) {
      var sr = sc.getBoundingClientRect();
      var er = el.getBoundingClientRect();
      var scale = sc.offsetHeight ? sr.height / sc.offsetHeight : 1;
      if (!scale) scale = 1;
      var axis = sc.getAttribute('data-scroll');
      if (axis === 'x') {
        var mx = sr.width * 0.12;
        if (er.left < sr.left + mx) sc.scrollLeft -= (sr.left + mx - er.left) / scale;
        else if (er.right > sr.right - mx) sc.scrollLeft += (er.right - (sr.right - mx)) / scale;
      } else {
        var my = Math.min(sr.height * 0.2, 160 * scale);
        if (er.top < sr.top + my) sc.scrollTop -= (sr.top + my - er.top) / scale;
        else if (er.bottom > sr.bottom - my) sc.scrollTop += (er.bottom - (sr.bottom - my)) / scale;
      }
      sc = sc.parentNode && sc.parentNode.closest ? sc.parentNode.closest('[data-scroll]') : null;
    }
  }

  function groupOf(el) { return el.parentNode && el.parentNode.closest ? el.parentNode.closest('[data-group]') : null; }

  function move(dir) {
    var root = scope();
    if (!root) return false;
    if (!current || !root.contains(current) || !visible(current)) { return !!focusFirst(root); }
    var cr = current.getBoundingClientRect();
    var ccx = (cr.left + cr.right) / 2, ccy = (cr.top + cr.bottom) / 2;
    var tol = 2;
    var best = null, bestScore = Infinity;
    var list = focusables(root);
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (el === current) continue;
      var r = el.getBoundingClientRect();
      var primary, gap, center;
      if (dir === 'right') {
        if (r.left < cr.right - tol) continue;
        primary = r.left - cr.right;
        gap = Math.max(0, Math.max(r.top, cr.top) - Math.min(r.bottom, cr.bottom));
        center = Math.abs((r.top + r.bottom) / 2 - ccy);
      } else if (dir === 'left') {
        if (r.right > cr.left + tol) continue;
        primary = cr.left - r.right;
        gap = Math.max(0, Math.max(r.top, cr.top) - Math.min(r.bottom, cr.bottom));
        center = Math.abs((r.top + r.bottom) / 2 - ccy);
      } else if (dir === 'down') {
        if (r.top < cr.bottom - tol) continue;
        primary = r.top - cr.bottom;
        gap = Math.max(0, Math.max(r.left, cr.left) - Math.min(r.right, cr.right));
        center = Math.abs((r.left + r.right) / 2 - ccx);
      } else {
        if (r.bottom > cr.top + tol) continue;
        primary = cr.top - r.bottom;
        gap = Math.max(0, Math.max(r.left, cr.left) - Math.min(r.right, cr.right));
        center = Math.abs((r.left + r.right) / 2 - ccx);
      }
      var score = Math.max(0, primary) + gap * 4 + center * 0.05;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    if (!best) return false;
    // entering another group: go back to the element focused last time in that group
    var g = groupOf(best);
    if (g && g !== groupOf(current) && g._navLast && g._navLast !== best &&
        g.contains(g._navLast) && visible(g._navLast) && g.getAttribute('data-remember') !== 'false') {
      best = g._navLast;
    }
    focus(best);
    return true;
  }

  function activate(el) {
    el = el || current;
    if (!el || !el._action) return;
    var now = Date.now();
    if (now - lastActivate < 350) return; // OK key + pointer click can both fire
    lastActivate = now;
    el._action(el);
  }

  function isBack(k) { return k === Keys.BACK || k === Keys.ESC || k === Keys.BACKSPACE; }

  function onKeyDown(e) {
    var k = e.keyCode;
    pointerMoved = false;
    var ae = document.activeElement;
    var typing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA');
    if (typing) {
      if (k === Keys.ENTER) {
        e.preventDefault();
        var f = ae._onEnter;
        ae.blur();
        if (f) f();
        return;
      }
      if (k === Keys.BACK || k === Keys.ESC) { e.preventDefault(); ae.blur(); return; }
      if (k === Keys.UP || k === Keys.DOWN) { ae.blur(); } else return;
    }

    if (UI.isBusy()) {
      e.preventDefault();
      if (isBack(k)) UI.cancelBusy();
      return;
    }

    if (UI.handleKey(e)) { e.preventDefault(); return; }

    switch (k) {
      case Keys.LEFT: move('left'); break;
      case Keys.RIGHT: move('right'); break;
      case Keys.UP: move('up'); break;
      case Keys.DOWN: move('down'); break;
      case Keys.ENTER: if (current && scope().contains(current)) activate(current); else focusFirst(); break;
      default:
        if (isBack(k)) { UI.back(); break; }
        return;
    }
    e.preventDefault();
  }

  function onMouseMove(e) {
    if (e.clientX === lastMouse.x && e.clientY === lastMouse.y) return;
    pointerMoved = true;
    lastMouse.x = e.clientX; lastMouse.y = e.clientY;
    onMouseOver(e); // 'mouseover' can come before the first 'mousemove', so also check here
  }

  /* ---------- menus that close when you click outside them ---------- */
  var popups = [];        // [{ el, onOutside }], the last one is on top
  var swallowClick = false;
  /** While el is shown, a click outside it calls onOutside() (and does nothing else). Returns a function that ends this. */
  function popup(el, onOutside) {
    var p = { el: el, onOutside: onOutside };
    popups.push(p);
    return function () { var i = popups.indexOf(p); if (i >= 0) popups.splice(i, 1); };
  }
  function topPopup() {
    for (var i = popups.length - 1; i >= 0; i--) {
      if (document.body.contains(popups[i].el)) return popups[i];
      popups.splice(i, 1); // its element is gone
    }
    return null;
  }
  function outsidePopup(target) {
    var p = topPopup();
    return p && !p.el.contains(target) ? p : null;
  }
  function onMouseDown(e) {
    var p = outsidePopup(e.target);
    if (!p) return;
    // the click only closes the menu: it must not also press a button / pause the video behind it
    e.preventDefault();
    e.stopPropagation();
    swallowClick = true;
    if (p.onOutside) p.onOutside();
  }
  function onMouseUp(e) {
    if (swallowClick) { e.stopPropagation(); }
  }

  /** Pointing at something highlights it (it is not opened: that needs a click / OK). */
  function onMouseOver(e) {
    if (!pointerMoved || outsidePopup(e.target)) return;
    var el = e.target.closest ? e.target.closest('.focusable') : null;
    var root = scope();
    if (el && root && root.contains(el) && el !== current && visible(el)) focus(el, { noScroll: true });
  }

  function onClick(e) {
    if (swallowClick || outsidePopup(e.target)) {
      swallowClick = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    var el = e.target.closest ? e.target.closest('.focusable') : null;
    var root = scope();
    if (!el || !root || !root.contains(el)) return;
    if (e.target.tagName === 'INPUT') { focus(el, { noScroll: true }); return; }
    e.preventDefault();
    focus(el, { noScroll: true });
    activate(el);
  }

  /** Magic Remote wheel (and mouse wheel): scroll the list under the pointer. */
  function onWheel(e) {
    var root = scope();
    var sc = e.target.closest ? e.target.closest('[data-scroll]') : null;
    if (!root || !sc || !root.contains(sc)) return;
    e.preventDefault();
    var d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (e.deltaMode === 1) d *= 40;          // lines -> pixels
    else if (e.deltaMode === 2) d *= 400;    // pages -> pixels
    if (sc.getAttribute('data-scroll') === 'x') sc.scrollLeft += d; else sc.scrollTop += d;
    pointerMoved = true;
  }

  function init() {
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('mousemove', onMouseMove, true);
    document.addEventListener('mouseover', onMouseOver, true);
    document.addEventListener('mousedown', onMouseDown, true);
    document.addEventListener('mouseup', onMouseUp, true);
    document.addEventListener('click', onClick, true);
    document.addEventListener('wheel', onWheel, { passive: false, capture: true });
    // Magic Remote pointer appears / disappears
    document.addEventListener('cursorStateChange', function (e) {
      pointerMoved = !!(e.detail && e.detail.visibility);
    });
  }

  return {
    init: init,
    focus: focus,
    blur: blur,
    popup: popup,
    /** true while the Magic Remote pointer / mouse is in use (not the arrow keys) */
    byPointer: function () { return pointerMoved; },
    focusFirst: focusFirst,
    move: move,
    activate: activate,
    ensureVisible: ensureVisible,
    isBack: isBack,
    current: function () { return current; },
    isFocusable: function (el) { return !!el && document.body.contains(el) && visible(el); }
  };
})();
