/* App start, sign in / out, and the "play something" helpers used by all screens. */
var App = (function () {
  'use strict';

  var accountInfo = null;

  function applyTextSize() {
    var px = { normal: 26, large: 30, xl: 34 }[Store.settings().textSize] || 30;
    document.documentElement.style.fontSize = px + 'px';
  }

  /** Desktop browser: scale the 1920x1080 TV canvas to the window. */
  function fit() {
    var app = document.getElementById('app');
    if (U.isWebOS) return;
    var s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
    app.style.transform = 'scale(' + s + ')';
    app.style.left = Math.max(0, (window.innerWidth - 1920 * s) / 2) + 'px';
    app.style.top = Math.max(0, (window.innerHeight - 1080 * s) / 2) + 'px';
  }

  function errorText(e) {
    var code = e && e.code;
    if (code === 'auth') return T('errAuth');
    if (code === 'expired') return T('errExpired');
    if (code === 'empty') return T('errEmpty');
    if (code === 'network' || code === 'timeout' || code === 'http' || code === 'parse') return T('errNetwork');
    return T('errGeneric');
  }

  function finishIdent(acc) {
    acc.id = U.hash(acc.type + '|' + (acc.server || acc.url) + '|' + (acc.user || ''));
    return acc;
  }

  /** If someone pastes an Xtream "get.php?username=..&password=.." link, use the Xtream API (more features). */
  function xtreamFromM3u(url) {
    var m = /^(https?:\/\/[^?#]+?)\/get\.php\?(.*)$/i.exec(url);
    if (!m) return null;
    var q = {};
    m[2].split('&').forEach(function (p) {
      var kv = p.split('=');
      try { q[decodeURIComponent(kv[0])] = decodeURIComponent((kv[1] || '').replace(/\+/g, ' ')); } catch (e) { /* ignore */ }
    });
    if (!q.username || !q.password) return null;
    return { type: 'xtream', server: m[1], user: q.username, pass: q.password };
  }

  /** Try to sign in; on success remember the account and go home. Rejects with an error for the form. */
  function signIn(acc) {
    UI.busy(T('signingIn'));
    var attempt;
    var alt = acc.type === 'm3u' ? xtreamFromM3u(acc.url) : null;
    if (alt) {
      var plain = acc;
      attempt = tryLogin(finishIdent(alt)).catch(function () { return tryLogin(finishIdent(plain)); });
    } else {
      attempt = tryLogin(finishIdent(acc));
    }
    return attempt.then(function (res) {
      UI.idle();
      Store.setAccount(res.acc);
      goHome(false);
    }, function (e) {
      UI.idle();
      throw e;
    });
  }

  function tryLogin(acc) {
    Api.create(acc);
    return Api.login().then(function (info) {
      accountInfo = info;
      return { acc: acc, info: info };
    });
  }

  function goHome(allowAutoPlay) {
    UI.reset(Screens.home());
    if (allowAutoPlay && Store.settings().startup === 'live') {
      var last = Store.lastChannel();
      if (last) play({ item: last });
    }
  }

  /** Called on app start with a saved account. */
  function resume(acc) {
    UI.busy(T('connecting'));
    Store.setAccount(acc);
    Api.create(acc);
    Api.login().then(function (info) {
      accountInfo = info;
      UI.idle();
      goHome(true);
    }, function (e) {
      UI.idle();
      if (e.code === 'auth' || e.code === 'expired') {
        UI.reset(Screens.login(acc));
        UI.showDialog({ text: errorText(e) });
        return;
      }
      UI.reset(Screens.login(acc));
      UI.showDialog({
        title: T('errGeneric'),
        text: errorText(e),
        buttons: [
          { label: T('tryAgain'), icon: 'refresh', primary: true, action: function () { resume(acc); } },
          { label: T('ok') }
        ]
      });
    });
  }

  function signOut() {
    Store.setAccount(null);
    Api.reset();
    accountInfo = null;
    UI.reset(Screens.login());
  }

  function reload() {
    var acc = Store.account();
    if (acc) resume(acc);
  }

  /** Rebuild screens (after changing the language). */
  function restartUi() {
    UI.reset(Screens.home());
    UI.push(Screens.settings());
  }

  /** Start playback. opts: { item, queue, index, startAt, onChange } */
  function play(opts) {
    UI.push(Screens.player(opts));
  }

  /** Ask "continue where you stopped?" if there is a saved position. */
  function playWithResume(opts) {
    var p = Store.progress(Store.key(opts.item));
    if (p && !p.w && p.p > 30) {
      UI.showDialog({
        title: T('resumeQ'),
        text: T('resumeAt', { time: U.fmtTime(p.p) }),
        buttons: [
          { label: T('continueFrom', { time: U.fmtTime(p.p) }), icon: 'play', primary: true, action: function () { opts.startAt = p.p; play(opts); } },
          { label: T('startOver'), icon: 'restart', action: function () { opts.startAt = 0; play(opts); } }
        ]
      });
    } else {
      opts.startAt = 0;
      play(opts);
    }
  }

  function askExit() {
    UI.showDialog({
      text: T('exitQ'),
      buttons: [
        { label: T('cancel') },
        { label: T('exit'), icon: 'logout', action: exitApp }
      ]
    });
  }

  function exitApp() {
    try {
      if (window.webOS && window.webOS.platformBack) { window.webOS.platformBack(); return; }
      if (window.PalmSystem && window.PalmSystem.platformBack) { window.PalmSystem.platformBack(); return; }
      if (window.AndroidApp) { window.AndroidApp.exit(); return; }
    } catch (e) { /* fall through */ }
    window.close();
  }

  function start() {
    var st = Store.settings();
    I18n.set(st.lang || I18n.detect());
    if (!st.lang) Store.setSetting('lang', I18n.get());
    applyTextSize();
    fit();
    window.addEventListener('resize', fit);
    UI.init();
    Nav.init();

    // pause when the TV switches to another app, continue when coming back
    document.addEventListener('visibilitychange', function () {
      var top = UI.top();
      if (!top || top.name !== 'player') return;
      if (document.hidden) top.suspend(); else top.resume();
    });

    U.detectDevProxy().then(function () {
      var acc = Store.account();
      if (acc) resume(acc); else UI.reset(Screens.login());
    });
  }

  return {
    version: '1.0.0',
    start: start,
    signIn: signIn,
    signOut: signOut,
    reload: reload,
    restartUi: restartUi,
    applyTextSize: applyTextSize,
    errorText: errorText,
    play: play,
    playWithResume: playWithResume,
    askExit: askExit,
    accountInfo: function () { return accountInfo; }
  };
})();

App.start();
