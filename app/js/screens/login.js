/* Sign-in screen: Xtream (server + username + password) or an M3U link. */
Screens.login = function (prefill) {
  'use strict';
  var h = U.h;
  var mode = (prefill && prefill.type === 'm3u') ? 'm3u' : 'xtream';
  var inputs = {};

  function field(name, label, placeholder, value) {
    var input = h('input', {
      type: 'text', placeholder: placeholder, autocomplete: 'off', autocapitalize: 'off',
      autocorrect: 'off', spellcheck: 'false', value: value || ''
    });
    input._onEnter = function () { Nav.move('down'); };
    inputs[name] = input;
    return h('div', { class: 'field focusable', action: function () { input.focus(); } },
      h('label', { text: label }), input);
  }

  var errorEl = h('div', { class: 'login-error' });

  var tabX = UI.button(T('modeXtream'), 'user', function () { setMode('xtream'); }, 'tab');
  var tabM = UI.button(T('modeM3u'), 'link', function () { setMode('m3u'); }, 'tab');

  var xtreamBox = h('div', { class: 'login-fields' },
    field('server', T('server'), T('serverPh'), prefill && prefill.server),
    field('user', T('username'), '', prefill && prefill.user),
    field('pass', T('password'), '', prefill && prefill.pass));
  var m3uBox = h('div', { class: 'login-fields' },
    field('url', T('m3uUrl'), T('m3uPh'), prefill && prefill.url));

  var signInBtn = UI.button(T('signIn'), 'play', submit, 'primary big');

  var el = h('div', { class: 'login', 'data-scroll': 'y' },
    h('div', { class: 'login-box' },
      h('h1', null, h('span', { class: 'login-logo' }, UI.icon('tv')), T('welcome')),
      h('p', { class: 'login-intro', text: T('loginIntro') }),
      h('div', { class: 'tabs', 'data-group': 'tabs' }, tabX, tabM),
      xtreamBox, m3uBox,
      errorEl,
      h('div', { class: 'login-actions' }, signInBtn),
      h('p', { class: 'hint', text: T('fieldHint') })));

  function setMode(m) {
    mode = m;
    tabX.classList.toggle('active', m === 'xtream');
    tabM.classList.toggle('active', m === 'm3u');
    xtreamBox.classList.toggle('hidden', m !== 'xtream');
    m3uBox.classList.toggle('hidden', m !== 'm3u');
    errorEl.textContent = '';
  }

  function normServer(s) {
    s = s.trim().replace(/\s+/g, '');
    if (!s) return '';
    if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
    s = s.replace(/\/(player_api|get|panel_api|xmltv)\.php.*$/i, '');
    return s.replace(/\/+$/, '');
  }

  function submit() {
    errorEl.textContent = '';
    var acc;
    if (mode === 'xtream') {
      var server = normServer(inputs.server.value);
      var user = inputs.user.value.trim(), pass = inputs.pass.value.trim();
      if (!server || !user || !pass) { errorEl.textContent = T('fillAll'); return; }
      acc = { type: 'xtream', server: server, user: user, pass: pass };
    } else {
      var url = inputs.url.value.trim();
      if (!url) { errorEl.textContent = T('fillAll'); return; }
      if (!/^https?:\/\//i.test(url)) url = 'http://' + url;
      acc = { type: 'm3u', url: url };
    }
    App.signIn(acc).catch(function (e) {
      errorEl.textContent = App.errorText(e);
    });
  }

  setMode(mode);

  return {
    name: 'login',
    el: el,
    initialFocus: function () {
      var first = mode === 'xtream' ? inputs.server : inputs.url;
      Nav.focus(first.value ? signInBtn : first.parentNode);
    }
  };
};
