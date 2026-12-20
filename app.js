/* Kip web app: screens and sheets that mirror the SwiftUI app, on top of engine.js, model.js and sync.js. */
(function () {
  'use strict';
  var Core = window.KipCore, Engine = Core.Engine, Fmt = Core.Fmt;
  var MIN = Engine.MIN, DAY = Engine.DAY;
  var C = window.KIP_CONFIG;
  var SL = window.KipSyncLib;
  var LS = window.localStorage;

  // ---------------------------------------------------------------- helpers
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function now() { return Date.now(); }
  function haptic(ms) { try { if (navigator.vibrate) navigator.vibrate(ms || 10); } catch (e) { } }
  function clamp01(x) { return isFinite(x) ? Math.max(0, Math.min(1, x)) : 0; }
  function $(sel, root) { return (root || document).querySelector(sel); }
  var WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MO = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function dayTitle(ms) { var d = new Date(ms); return WD[d.getDay()] + ' ' + d.getDate() + ' ' + MO[d.getMonth()]; }
  function dMMM(ms) { var d = new Date(ms); return d.getDate() + ' ' + MO[d.getMonth()].slice(0, 3); }
  function dMMMyyyy(ms) { var d = new Date(ms); return dMMM(ms) + ' ' + d.getFullYear(); }
  function eeeD(ms) { var d = new Date(ms); return WD[d.getDay()].slice(0, 3) + ' ' + d.getDate(); }
  function hhmm(ms) { var d = new Date(ms); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function ymd(ms) { var d = new Date(ms); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function parseHHMM(v) { var m = /^(\d{1,2}):(\d{2})/.exec(v || ''); return m ? { h: +m[1], m: +m[2] } : null; }
  /** hh:mm on the same day as `day`. */
  function onDay(v, day) { var t = parseHHMM(v); if (!t) return null; var d = new Date(day); d.setHours(t.h, t.m, 0, 0); return d.getTime(); }
  /** The last time the clock read hh:mm at or before `ref` (so 11:30 pm typed just after midnight means last night). */
  function atOrBefore(v, ref) { var x = onDay(v, ref); if (x == null) return null; if (x > ref + 59999) x = onDayShift(x, -1); return x; }
  /** The first time the clock reads hh:mm at or after `ref`. */
  function atOrAfter(v, ref) { var x = onDay(v, ref); if (x == null) return null; if (x < ref - 59999) x = onDayShift(x, 1); return x; }
  function onDayShift(ms, days) { var d = new Date(ms); d.setDate(d.getDate() + days); return d.getTime(); }

  // ---------------------------------------------------------------- icons (SF Symbol look-alikes, 24 x 24)
  var P = {
    drop: '<path d="M12 3c3.5 4.5 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 2.5-6.5 6-11z"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M18.7 5.3l-1.4 1.4M6.7 17.3l-1.4 1.4"/>',
    nappy: '<path d="M3 7h18v3c0 5-4 9-9 9s-9-4-9-9z"/><path d="M3 10c3 0 5 2 5 5M21 10c-3 0-5 2-5 5"/>',
    poo: '<rect x="4" y="14.5" width="16" height="6" rx="3"/><rect x="6.5" y="9.5" width="11" height="5" rx="2.5"/><path d="M9.5 9.5c0-3.3 5-3.3 5 0"/>',
    both: '<path d="M8 4c2.3 3 4 5 4 7.3c0 5.3-8 5.3-8 0C4 9 5.7 7 8 4z"/><rect x="11" y="15.5" width="10" height="5" rx="2.5"/><rect x="13" y="11.5" width="6" height="4" rx="2"/>',
    week: '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    patterns: '<rect x="4" y="13" width="3.5" height="7" rx="1"/><rect x="10.25" y="5" width="3.5" height="15" rx="1"/><rect x="16.5" y="9" width="3.5" height="11" rx="1"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    alert: '<path d="M12 4l9 15H3z"/><path d="M12 10v4M12 17v.5"/>',
    cluster: '<circle cx="8" cy="14.5" r="4.2"/><circle cx="16.5" cy="9" r="3.2"/><circle cx="17" cy="17.5" r="2.4"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>',
    sore: '<rect x="2.5" y="8.5" width="19" height="7" rx="3.5" transform="rotate(-45 12 12)"/><path d="M10.5 10.5l3 3M13.5 10.5l-3 3"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
    add: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    bringIn: '<path d="M12 3v11M7.5 9.5L12 14l4.5-4.5M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>',
    export: '<path d="M12 14V3M7.5 7.5L12 3l4.5 4.5M8 10H7a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1"/>',
    file: '<path d="M6 3h8l4 4v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M14 3v4h4M8 12h8M8 16h6"/>',
    stop: '<circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/>',
    gear: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
    pencil: '<path d="M16.5 3.5l4 4L8 20H4v-4z"/><path d="M14 6l4 4"/>',
    scale: '<path d="M6.5 8h11l2.5 12H4z"/><path d="M9.5 8a2.5 2.5 0 0 1 5 0"/>',
    up: '<path d="M6 15l6-6 6 6"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    cloud: '<path d="M7 19h10.5a4 4 0 0 0 .6-7.95A6.5 6.5 0 0 0 5.6 11.5 3.75 3.75 0 0 0 7 19z"/>',
    sync: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/>'
  };
  function ic(n, cls) {
    return '<svg' + (cls ? ' class="' + cls + '"' : '') + ' viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + (P[n] || '') + '</svg>';
  }
  var FACES = { asleep: ['M14 21q3 3 6 0M28 21q3 3 6 0', 'M20 31q4 2 8 0'], settled: ['M17 20v.5M31 20v.5', 'M17 29q7 6 14 0'], hungry: ['M17 19v.5M31 19v.5', 'M24 27a3.5 4 0 1 0 .01 0'] };
  function face(k) { return '<svg viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="24" cy="24" r="19"/><path d="' + FACES[k][0] + '"/><path d="' + FACES[k][1] + '"/></svg>'; }
  var CUE_NAMES = { asleep: 'Asleep', settled: 'Settled', hungry: 'Rooting' };

  // ---------------------------------------------------------------- Kip (a port of KipArt in KipView.swift)
  function koala(state) {
    var FUR = '#C7CBE2', EAR = '#ADB2CF', PINK = '#F7CDD8', INK = '#23264A', NOSE = '#4A4E7A', BLUSH = '#F4B6C6';
    var s = '<g class="kipfx"><g class="bob">';
    s += '<circle cx="114" cy="134" r="27" fill="' + EAR + '"/><circle cx="226" cy="134" r="27" fill="' + EAR + '"/>';
    s += '<circle cx="116" cy="136" r="15" fill="' + PINK + '"/><circle cx="224" cy="136" r="15" fill="' + PINK + '"/>';
    s += '<path d="M170 124C218 124 242 150 242 184C242 220 214 240 170 240C126 240 98 220 98 184C98 150 122 124 170 124Z" fill="' + FUR + '"/>';
    s += '<path d="M162 127Q165 113 171 124Q176 112 179 127Z" fill="' + FUR + '"/>';
    if (state === 'awake') {
      s += '<g class="blink"><ellipse cx="135" cy="186" rx="10.5" ry="13" fill="' + INK + '"/><ellipse cx="205" cy="186" rx="10.5" ry="13" fill="' + INK + '"/>' +
        '<circle cx="138.6" cy="180.5" r="4.3" fill="#FFF"/><circle cx="208.6" cy="180.5" r="4.3" fill="#FFF"/>' +
        '<circle cx="131.6" cy="191.6" r="2" fill="#FFF" opacity=".85"/><circle cx="201.6" cy="191.6" r="2" fill="#FFF" opacity=".85"/></g>';
    } else if (state === 'asleep') {
      s += '<path d="M125 187Q135 196 145 187M195 187Q205 196 215 187" fill="none" stroke="' + INK + '" stroke-width="3.4" stroke-linecap="round"/>';
    } else {
      s += '<path d="M125 191Q135 180 145 191M195 191Q205 180 215 191" fill="none" stroke="' + INK + '" stroke-width="3.4" stroke-linecap="round"/>';
    }
    s += '<ellipse cx="116" cy="207" rx="11" ry="6.5" fill="' + BLUSH + '" opacity=".8"/><ellipse cx="224" cy="207" rx="11" ry="6.5" fill="' + BLUSH + '" opacity=".8"/>';
    s += '<ellipse cx="170" cy="191" rx="13.5" ry="16.5" fill="' + NOSE + '"/><ellipse cx="165.5" cy="184" rx="3" ry="4.4" fill="#FFF" opacity=".3"/>';
    if (state === 'asleep') {
      s += '<ellipse cx="170" cy="219" rx="3.4" ry="3" fill="' + NOSE + '"/>';
    } else if (state === 'feeding') {
      s += '<path d="M164 216Q170 221 176 216" fill="none" stroke="' + NOSE + '" stroke-width="2.6" stroke-linecap="round"/>' +
        '<g class="leaf"><path d="M176 219Q198 201 222 215Q202 235 176 219Z" fill="#8EDFC9"/><path d="M176 219Q198 213 220 215" fill="none" stroke="#4FA890" stroke-width="2" stroke-linecap="round"/></g>';
    } else {
      s += '<path d="M162 215Q166 220 170 215Q174 220 178 215" fill="none" stroke="' + NOSE + '" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>';
    }
    s += '</g></g>';
    if (state === 'asleep') {
      s += '<g class="zz" style="fill:var(--sleep);font-family:var(--font);font-weight:900"><text x="194" y="114" font-size="22">z</text><text x="211" y="96" font-size="15">z</text></g>';
    }
    return s;
  }
  /** Kip in the forecast ring (Home) or between breathing halos (feeding), in the 340 x 340 space. */
  function kipSVG(state, withRing) {
    var s = '<svg viewBox="0 0 340 340" aria-hidden="true">';
    if (withRing) {
      s += '<circle cx="170" cy="170" r="124" fill="none" style="stroke:var(--track)" stroke-width="24"/>' +
        '<circle class="ringarc" cx="170" cy="170" r="124" fill="none" stroke-width="24" pathLength="100" stroke-dasharray="0 100" stroke-linecap="round" transform="rotate(-90 170 170)" style="stroke:var(--feed-mid)"/>';
    } else {
      s += '<g class="halo"><circle cx="170" cy="170" r="160" style="fill:var(--surface)" opacity=".45"/><circle cx="170" cy="170" r="132" style="fill:var(--surface)" opacity=".7"/></g>';
    }
    s += '<circle cx="170" cy="170" r="102" style="fill:var(--disc)"/>' + koala(state) + '</svg>';
    return s;
  }
  /** RingArt.progress: elapsed over elapsed plus the best guess of what is left. */
  function ringProgress(f) {
    if (!f) return 0;
    if (f.overdue) return 1;
    var total = f.el + f.q50;
    if (total <= 0) return 0;
    return clamp01(f.el / total);
  }
  var kipEls = {};
  function kipEl(state) {
    if (!kipEls[state]) {
      var d = document.createElement('div');
      d.className = 'kipbox fade';
      d.innerHTML = kipSVG(state, state !== 'feeding') + '<button class="kipbtn" data-a="kiptap" aria-label="Kip the koala"></button><div class="bubblehost"></div>';
      kipEls[state] = d;
    }
    return kipEls[state];
  }
  function setRing(el, f) {
    var arc = el.querySelector('.ringarc');
    if (!arc) return;
    var p = f ? ringProgress(f) : 0;
    var full = p >= 0.999;
    var shown = (!f || p * 360 < 1) ? 0 : (full ? 100 : p * 100);
    arc.style.stroke = full ? 'var(--feed-bg)' : 'var(--feed-mid)';
    arc.setAttribute('stroke-linecap', full ? 'butt' : 'round');
    var want = shown + ' ' + (100 - shown + 1);
    if (shown === 0) { arc.setAttribute('stroke-dasharray', '0 100'); arc.style.visibility = 'hidden'; return; }
    arc.style.visibility = '';
    if (arc.getAttribute('data-p') === String(shown)) return;
    // Draw in from empty when the ring first shows or a new feed starts it again (ForecastRingView.playReveal).
    var prev = parseFloat(arc.getAttribute('data-p') || '0');
    if (!arc.getAttribute('data-p') || shown < prev - 0.5) {
      arc.style.transition = 'none';
      arc.setAttribute('stroke-dasharray', '0.001 100');
      void arc.getBoundingClientRect();
      arc.style.transition = '';
    }
    arc.setAttribute('data-p', String(shown));
    requestAnimationFrame(function () { arc.setAttribute('stroke-dasharray', want); });
  }
  function joy() {
    var el = document.querySelector('.kipslot .kipfx');
    if (!el) return;
    el.classList.remove('joy'); void el.getBoundingClientRect(); el.classList.add('joy');
    setTimeout(function () { el.classList.remove('joy'); }, 800);
  }

  // ---------------------------------------------------------------- app state
  var model = null, sync = null;
  var mode = LS.getItem('kip.mode');          // 'demo' | 'cloud' | null
  var cloud = { container: null, user: null, loaded: false, error: '', status: null };
  var layers = [];                              // routes ('week', 'patterns') and sheets, top last
  var bubbleOpen = false, lastNote = null, lastCelebrate = 0;

  function topRoute() { for (var i = layers.length - 1; i >= 0; i--) if (layers[i].route) return layers[i].route; return 'home'; }
  function sheets() { return layers.filter(function (l) { return l.sheet; }); }

  // History: every route or sheet is one history entry, so Android's back gesture closes it.
  var ignorePops = 0;
  function push(layer) {
    layers.push(layer);
    try { history.pushState({ kip: layers.length }, ''); } catch (e) { }
    render();
  }
  /** Close the top layer now, and step history back to match. */
  function pop() { popTo(layers.length - 1); }
  function popTo(n) {
    var k = layers.length - n;
    if (k <= 0) return;
    layers.length = n;
    ignorePops++;
    try { history.go(-k); } catch (e) { ignorePops--; }
    render();
  }
  function onPop() {
    if (ignorePops > 0) { ignorePops--; return; }
    var depth = (history.state && history.state.kip) || 0;
    if (depth < layers.length) {
      layers.length = depth;
      render();
    }
  }
  window.addEventListener('popstate', onPop);

  // ---------------------------------------------------------------- toast (ToastOverlay)
  var toastTimer = null, toastShownId = null;
  function renderToast() {
    var host = $('#toast');
    var t = model && model.toast;
    if (!t) { host.innerHTML = ''; toastShownId = null; return; }
    if (toastShownId === t.id) return;
    toastShownId = t.id;
    var showUndo = model.canUndo && t.text !== 'Undone';
    var long = t.text.length > 34;
    host.className = '';
    host.innerHTML = '<div class="toastcap' + (showUndo ? ' withundo' : '') + (long ? ' multi' : '') + '" role="status">' + ic('check') +
      '<span class="msg">' + esc(t.text) + '</span>' +
      (showUndo ? '<button class="undo" data-a="undo">' + ic('undo') + 'Undo</button>' : '') + '</div>';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      if (!model.toast || model.toast.id !== t.id) return;
      host.className = 'out';
      setTimeout(function () {
        if (model.toast && model.toast.id === t.id) { model.toast = null; model.clearUndo(); renderToast(); }
      }, 200);
    }, showUndo ? 4000 : 2500);
  }

  // ---------------------------------------------------------------- rendering
  var lastScreenHTML = '', lastScreenKey = '';
  function render() {
    if (!model) return;
    renderScreen();
    renderSheets();
    renderToast();
  }

  function toolbarHTML() {
    return '<div class="toolbar"><div class="grp"><button class="tb" data-a="settings" aria-label="Settings">' + ic('gear') + '</button>' + syncBadge() + '</div>' +
      '<div class="grp"><button class="tb" data-a="route" data-r="week" aria-label="Her week">' + ic('week') + '</button>' +
      '<button class="tb" data-a="route" data-r="patterns" aria-label="Patterns">' + ic('patterns') + '</button>' +
      '<button class="tb" data-a="add" aria-label="Add an entry">' + ic('add') + '</button></div></div>';
  }
  function syncBadge() {
    if (mode !== 'cloud' || !sync) return '';
    var st = sync.status.state;
    if (st === 'ok' || st === 'idle' || st === 'syncing') return '';
    return '<button class="tb" data-a="settings" aria-label="iCloud sync needs attention" style="color:var(--flag)">' + ic('cloud') + '</button>';
  }

  function renderScreen() {
    var r = topRoute();
    var host = $('#app');
    var html, key = r + (model.isFeeding ? ':feeding' : '');
    var t = now();
    if (r === 'week') html = weekHTML(t);
    else if (r === 'patterns') html = patternsHTML(t);
    else html = model.isFeeding ? feedingHTML(t) : homeHTML(t);
    if (html === lastScreenHTML && key === lastScreenKey) { afterScreen(t); return; }
    var scroller = host.querySelector('.scroll');
    var keepScroll = key === lastScreenKey && scroller ? scroller.scrollTop : 0;
    var parked = host.querySelector('.kipbox');
    if (parked) parked.remove();
    host.innerHTML = html;
    if (key !== lastScreenKey) host.firstElementChild && host.firstElementChild.classList.add('fade');
    var sc = host.querySelector('.scroll');
    if (sc && keepScroll) sc.scrollTop = keepScroll;
    lastScreenHTML = html; lastScreenKey = key;
    afterScreen(t);
  }

  /** Puts the persistent Kip drawing into its slot (so his idle animation never restarts), sets the ring and bubble. */
  function afterScreen(t) {
    var slot = $('#app .kipslot');
    if (!slot) return;
    var state = model.isFeeding ? 'feeding' : (model.isAsleep ? 'asleep' : 'awake');
    var el = kipEl(state);
    if (el.parentNode !== slot) { slot.innerHTML = ''; slot.appendChild(el); }
    if (state !== 'feeding') setRing(el, model.forecast(t));
    var note = (!model.isFeeding && model.flagText(t) == null) ? model.insight(t) : null;
    var key = note ? note.short : '';
    if (key !== lastNote) { bubbleOpen = false; lastNote = key; }
    var host = el.querySelector('.bubblehost');
    var want = note ? '<button class="bubble' + (bubbleOpen ? ' open' : '') + ' fade" data-a="bubble" aria-label="Kip says: ' + esc(note.short + ' ' + note.long) + '">' + esc(bubbleOpen ? note.long : note.short) + '</button>' : '';
    if (host.getAttribute('data-h') !== want) { host.innerHTML = want; host.setAttribute('data-h', want); }
    var btn = el.querySelector('.kipbtn');
    btn.setAttribute('aria-label', 'Kip the koala, ' + (state === 'feeding' ? 'chewing a gum leaf' : state) + '. Tap to say hello');
    if (model.celebrate !== lastCelebrate) { lastCelebrate = model.celebrate; joy(); }
  }

  // ----- Home
  function homeHTML(t) {
    var f = model.forecast(t);
    var big = !f ? 'Hello' : (f.overdue || f.q50 < 2 ? 'Any time' : Fmt.clock(t + f.q50 * MIN));
    var sub = !f ? 'Start her first feed and Kip begins learning' : f.overdue ? 'Longer than her usual gaps'
      : 'Next feed, likely ' + Fmt.clock(t + f.q10 * MIN, false) + ' to ' + Fmt.clock(t + f.q90 * MIN, false);
    var h = '<div class="page">' + toolbarHTML() + '<div class="home"><div class="kipslot"></div><div class="spacer"></div>';
    h += '<div class="headline"><div class="big" aria-live="polite">' + esc(big) + '</div><div class="sub">' + esc(sub) + '</div>';
    if (f && !f.overdue) {
      var pips = Math.floor(f.p60 * 4 + 0.5), pc = Math.floor(f.p60 * 20 + 0.5) * 5;
      h += '<div class="odds" aria-label="' + pc + '% chance of a feed within the hour">' + ic('clock') + '<span class="pips">';
      for (var i = 0; i < 4; i++) h += '<i' + (i < pips ? ' class="on"' : '') + '></i>';
      h += '</span>' + pc + '% within the hour</div>';
    }
    var flag = model.flagText(t);
    if (flag) h += '<div class="flagpill">' + ic('alert') + esc(flag) + '</div>';
    if (mode === 'cloud' && sync && sync.status.state === 'nozone') h += '<button class="flagpill" data-a="settings">' + ic('cloud') + 'No shared log yet. Tap for help</button>';
    h += '</div><div class="spacer"></div>' + statusRingsHTML(t) + '<div class="spacer"></div>';
    var asleep = model.isAsleep, ns = model.nextSide();
    h += '<div class="acts">' +
      actCol('<button class="round sleep' + (asleep ? ' on' : '') + '" data-a="sleep" aria-label="' + (asleep ? 'She woke up' : 'She fell asleep') + '">' + ic(asleep ? 'sun' : 'moon') + '</button>', asleep ? 'Wake' : 'Sleep') +
      actCol('<button class="feedbtn" data-a="feed" aria-label="Start a feed on the ' + ns.toLowerCase() + ' side">' + ic('drop') + '<span class="badge">' + (ns === 'Left' ? 'L' : 'R') + '</span></button>', 'Feed') +
      actCol('<button class="round nappy" data-a="nappy" aria-label="Log a nappy">' + ic('nappy') + '</button>', 'Nappy') +
      '</div></div></div>';
    return h;
  }
  function actCol(btn, label) { return '<div class="actcol"><div class="slot">' + btn + '</div><div class="lbl" aria-hidden="true">' + label + '</div></div>'; }

  function sring(kind, icon, p, color, text, label) {
    var c = 2 * Math.PI * 24;
    var shown = clamp01(p);
    var arc = shown * c > 1 ? '<circle class="arc" cx="28" cy="28" r="24" fill="none" stroke="' + color + '" stroke-width="5" stroke-linecap="round" stroke-dasharray="' + (shown * c).toFixed(2) + ' ' + c.toFixed(2) + '" transform="rotate(-90 28 28)"/>' : '';
    return '<button class="sring press" data-a="status" data-k="' + kind + '" aria-label="' + esc(label) + '. Shows details">' +
      '<span style="position:relative;display:block;width:56px;height:56px"><svg class="r" viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="24" fill="none" style="stroke:var(--track)" stroke-width="5"/>' + arc + '</svg>' +
      '<span style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:' + color + '"><span style="width:22px;height:22px;display:block">' + ic(icon) + '</span></span></span>' +
      '<span>' + esc(text) + '</span></button>';
  }
  function statusRingsHTML(t) {
    var S = model.sessions(), u = model.usual(), tm = model.timers, N = Engine.nappies(model.log);
    var fp = 0, ft = '—', fl = 'No feeds yet';
    if (S.length) { var last = S[S.length - 1]; var m = (t - last.end) / MIN; fp = m / Math.max(1, model.usualGap(t)); ft = Fmt.dur(m); fl = 'Fed ' + ft + ' ago'; }
    var sp = 0, st = '—', sl = 'No sleep logged yet', si = 'sun';
    if (tm.sleep) { var m2 = (t - tm.sleep.start) / MIN; sp = m2 / Math.max(1, u.nap); st = Fmt.dur(m2); sl = 'Asleep for ' + st; si = 'moon'; }
    else { var w = model.lastWake(); if (w != null) { var m3 = (t - w) / MIN; sp = m3 / Math.max(1, u.awake); st = Fmt.dur(m3); sl = 'Awake for ' + st; } }
    var np = 0, nt = '—', nl = 'No nappies yet';
    if (N.length) { var m4 = (t - N[N.length - 1].ts) / MIN; np = m4 / Math.max(1, u.nappy); nt = Fmt.dur(m4); nl = 'Nappy ' + nt + ' ago'; }
    return '<div class="rings">' + sring('feed', 'drop', fp, 'var(--feed)', ft, fl) + sring('sleep', si, sp, 'var(--sleep)', st, sl) + sring('nappy', 'nappy', np, 'var(--nappy)', nt, nl) + '</div>';
  }

  // ----- Feeding (FeedingView)
  function feedingHTML(t) {
    var feed = model.timers.feed;
    var cur = feed.segs.length ? feed.segs[feed.segs.length - 1].side : 'Left';
    function side(name, letter) {
      var on = cur === name;
      return '<div class="side' + (on ? ' on' : '') + '"><button data-a="side" data-side="' + name + '" aria-pressed="' + on + '" aria-label="' + (on ? name + ' side, feeding now' : 'Switch to ' + name.toLowerCase() + ' side') + '">' + letter + '</button>' +
        '<span data-tick="side' + letter + '">' + Fmt.dur(model.sideMinutes(name, t)) + '</span></div>';
    }
    return '<div class="page">' + toolbarHTML() + '<div class="home"><div class="kipslot"></div><div class="spacer"></div>' +
      '<div class="clockwrap rise"><div class="timer" data-tick="timer" role="timer">' + Fmt.stopwatch(t - feed.start) + '</div>' +
      '<button class="since" data-a="starttime" aria-label="Started at ' + Fmt.clock(feed.start) + '. Change start time">since ' + Fmt.clock(feed.start) + ic('pencil') + '</button></div>' +
      '<div class="spacer"></div><div class="sides rise">' + side('Left', 'L') + side('Right', 'R') + '</div><div class="spacer"></div>' +
      '<div class="bottomrow"><button class="round small muted" data-a="discard" aria-label="Discard this feed">' + ic('close') + '</button>' +
      '<button class="kbtn primary rise" data-a="done">' + ic('check') + 'Done</button>' +
      '<button class="round small nappy" data-a="nappy" aria-label="Log a nappy">' + ic('nappy') + '</button></div></div></div>';
  }

  function tick() {
    if (!model) return;
    var t = now();
    var feed = model.timers.feed;
    document.querySelectorAll('[data-tick]').forEach(function (el) {
      var k = el.getAttribute('data-tick');
      if (!feed) return;
      if (k === 'timer') el.textContent = Fmt.stopwatch(t - feed.start);
      else if (k === 'sideL') el.textContent = Fmt.dur(model.sideMinutes('Left', t));
      else if (k === 'sideR') el.textContent = Fmt.dur(model.sideMinutes('Right', t));
      else if (k === 'run') el.textContent = Fmt.stopwatch(t - feed.start);
    });
  }

  // ----- Feed running bar (FeedRunningBar)
  function runBarHTML(t) {
    var feed = model.timers.feed;
    if (!feed) return '';
    var side = feed.segs.length ? feed.segs[feed.segs.length - 1].side : 'Left';
    return '<button class="runbar" data-a="home" aria-label="Feeding, ' + side.toLowerCase() + ' side. Back to the feed timer">' + ic('drop') +
      '<span class="t1">Feeding, ' + side.toLowerCase() + ' side</span><span class="t2" data-tick="run">' + Fmt.stopwatch(t - feed.start) + '</span><span class="up">' + ic('up') + '</span></button>';
  }
  function routeTop(title) {
    return '<div class="toolbar"><button class="tb text" data-a="back" aria-label="Back">' + ic('back') + 'Kip</button><div></div></div><h1 class="navtitle">' + esc(title) + '</h1>';
  }

  // ----- Her week (WeekView)
  function weekHTML(t) {
    var t0 = Fmt.dayStart(t);
    var N = Engine.nappies(model.log), L = Engine.sleeps(model.log), F = Engine.feeds(model.log);
    var run = model.timers.sleep ? model.timers.sleep.start : null;
    var h = '<div class="page">' + routeTop('Her week') + '<div class="scroll"><div class="stack">';
    h += '<div class="axis" aria-hidden="true"><span style="left:0">' + ic('moon') + '</span><span style="left:25%">6</span><span style="left:50%">' + ic('sun') + '</span><span style="left:75%">6</span></div>';
    for (var i = 0; i < 7; i++) {
      var d0 = Fmt.dayStart(t0 - i * DAY + DAY / 2), d1 = d0 + DAY;
      var span = Fmt.dayStart(d0 + DAY * 1.5) - d0; // 23 or 25 h on a daylight-saving day
      var pos = function (x) { return ((x - d0) / span * 100).toFixed(3) + '%'; };
      var wid = function (a, b) { return Math.max((b - a) / span * 100, 0.5).toFixed(3) + '%'; };
      var dots = '', strip = '';
      N.forEach(function (e) { if (e.ts >= d0 && e.ts < d0 + span) dots += '<i style="left:' + pos(e.ts) + '"></i>'; });
      function block(a, b, cls) { var lo = Math.max(a, d0), hi = Math.min(b, d0 + span); if (hi > lo) strip += '<i class="' + cls + '" style="left:' + pos(lo) + ';width:' + wid(lo, hi) + '"></i>'; }
      L.forEach(function (e) { block(e.ts, e.end, 's'); });
      if (run) block(run, t, 's');
      F.forEach(function (e) { block(e.ts, Engine.feedEnd(e), 'f'); });
      if (t >= d0 && t < d0 + span) strip += '<i class="n" style="left:' + pos(t) + '"></i>';
      var d = new Date(d0);
      h += '<button class="day' + (i === 0 ? ' today' : '') + ' rise" style="animation-delay:' + (i * 40) + 'ms" data-a="day" data-d="' + d0 + '" aria-label="Open ' + dayTitle(d0) + '">' +
        '<span class="dl"><small>' + WD[d.getDay()].slice(0, 3) + '</small><b>' + d.getDate() + '</b></span>' +
        '<span class="tr"><span class="dots">' + dots + '</span><span class="strip">' + strip + '</span></span></button>';
    }
    h += '<p class="cap" style="margin:8px 0 0">Tap a day to see, add or remove entries</p>';
    h += '<button class="kbtn" data-a="summary" style="margin-top:8px">' + ic('file') + 'Summary for the nurse</button>';
    h += '</div></div>' + runBarHTML(t) + '</div>';
    return h;
  }

  // ----- Patterns (PatternsView)
  function patternsHTML(t) {
    var labels = ['12a', '3a', '6a', '9a', '12p', '3p', '6p', '9p'];
    var names = ['Midnight to 3 am', '3 to 6 am', '6 to 9 am', '9 am to noon', 'Noon to 3 pm', '3 to 6 pm', '6 to 9 pm', '9 pm to midnight'];
    var blocks = model.clusters();
    var best = null;
    blocks.forEach(function (b, i) { if (b.share == null) return; if (best == null || b.share > blocks[best].share) best = i; });
    var h = '<div class="page">' + routeTop('Patterns') + '<div class="scroll"><div class="stack">';
    // Cluster times
    h += '<div class="card"><h3>' + ic('cluster').replace('<svg', '<svg style="color:var(--feed)"') + 'Cluster times</h3><div class="bub">';
    blocks.forEach(function (b, i) {
      var pc = b.share == null ? 0 : Math.floor(b.share * 100 + 0.5);
      var dd = 8 + pc * 0.56;
      var txt = b.share == null ? 'not enough feeds yet' : pc + '% of feeds followed by another within the hour';
      h += '<div aria-label="' + names[i] + ': ' + txt + '" role="img"><i class="' + (pc >= 40 ? 'hi' : '') + (b.share == null ? ' none' : '') + '" style="width:' + dd + 'px;height:' + dd + 'px"></i></div>';
    });
    h += '</div><div class="lab8" aria-hidden="true">' + labels.map(function (l) { return '<span>' + l + '</span>'; }).join('') + '</div>';
    h += '<p class="cap" style="margin:0">' + (best != null && blocks[best].hits > 0 ? names[best] + ' is when she asks again soonest' : 'Bigger bubbles mean another feed within the hour is more likely') + '</p></div>';
    // Accuracy
    var acc = model.accuracy();
    if (acc) {
      var k = Math.floor(acc.cov * 10 + 0.5), pc2 = Math.floor(acc.cov * 100 + 0.5);
      var dots = ''; for (var i = 0; i < 10; i++) dots += '<i' + (i < k ? ' class="on"' : '') + '></i>';
      h += '<div class="grid2"><div class="card stat"><span style="color:var(--nappy);display:block">' + ic('target') + '</span><b>' + Fmt.dur(acc.miss) + '</b><span>typical miss</span></div>' +
        '<div class="card stat" aria-label="' + pc2 + '% of feeds landed inside the window"><div class="dots10" aria-hidden="true">' + dots + '</div><b>' + pc2 + '%</b><span>feeds in the window</span></div></div>';
      if (model.tuned) h += '<p class="cap" style="margin:-4px 0 0">Kip re-tunes itself each day. Last tuned on ' + model.tuned.n + ' feeds.</p>';
    } else {
      h += '<div class="card dash"><p class="cap" style="margin:0">After about 20 feeds Kip can show how close the guesses have been</p></div>';
    }
    // Balance
    var sc = model.sideCounts48h(t), l = sc.left, r = sc.right;
    var pct = l + r > 0 ? Math.max(4, Math.floor(l / (l + r) * 100 + 0.5)) : 50;
    h += '<div class="card" aria-label="Sides in the last 48 hours: left ' + l + ', right ' + r + '"><div class="bal"><span style="color:var(--sleep)">L</span><small>' + l + '</small><span class="bar"><i style="width:' + pct + '%;background:var(--sleep)"></i><i style="flex:1;background:var(--feed-mid)"></i></span><small>' + r + '</small><span style="color:var(--feed)">R</span></div><p class="cap" style="margin:0">Sides over the last 48 hours</p></div>';
    // Cues
    var cued = model.cuedCount();
    h += '<div class="card dash">';
    if (cued >= 20) {
      var g = model.cueGaps();
      h += '<div class="cues">' + ['asleep', 'settled', 'hungry'].map(function (c) {
        var txt = '—'; if (g[c].length >= 3) txt = Fmt.dur(Engine.median(g[c]));
        return '<div aria-label="' + CUE_NAMES[c] + ', ' + txt + '"><span style="color:var(--muted)">' + face(c) + '</span><b>' + txt + '</b></div>';
      }).join('') + '</div><p class="cap" style="margin:0">Usual gap after each ending</p>';
    } else {
      var bars = ''; for (var j = 0; j < 20; j++) bars += '<i' + (j < cued ? ' class="on"' : '') + '></i>';
      h += '<div class="prog" role="img" aria-label="' + cued + ' of 20 feed endings logged">' + bars + '</div><p class="cap" style="margin:0">Learning her cues: ' + cued + ' of 20 endings logged</p>';
    }
    h += '</div>';
    // Weight
    var W = model.weights;
    h += '<div class="card"><h3>' + ic('scale').replace('<svg', '<svg style="color:var(--nappy)"') + 'Weight</h3>';
    if (W.length) {
      var last = W[W.length - 1];
      h += '<div><div class="wbig">' + weightText(last.grams) + '</div><div class="sub">Weighed ' + dMMM(last.ts) + '</div>';
      if (W.length >= 2) {
        var before = W[W.length - 2], diff = Math.round(last.grams - before.grams);
        h += '<div class="sub">' + (diff > 0 ? 'Up ' + diff + ' g since ' + dMMM(before.ts) : diff < 0 ? 'Down ' + (-diff) + ' g since ' + dMMM(before.ts) : 'No change since ' + dMMM(before.ts)) + '</div>';
      }
      h += '</div>';
      if (W.length >= 2) h += weightChart(W);
      h += '<button class="kbtn" data-a="weight">' + ic('add') + 'Add or edit weigh-ins</button>';
    } else {
      h += '<p class="cap" style="margin:0">Add her weight after each weigh-in to see the trend.</p><button class="kbtn" data-a="weight">' + ic('add') + 'Add weight</button>';
    }
    h += '</div></div></div>' + runBarHTML(t) + '</div>';
    return h;
  }
  function weightText(g) { return (g / 1000).toFixed(2) + ' kg'; }
  function weightChart(W) {
    var lo = Infinity, hi = -Infinity;
    W.forEach(function (w) { lo = Math.min(lo, w.grams / 1000); hi = Math.max(hi, w.grams / 1000); });
    lo -= 0.1; hi += 0.1;
    var t0 = W[0].ts, t1 = W[W.length - 1].ts, span = Math.max(1, t1 - t0);
    var X0 = 8, X1 = 262, Y0 = 8, Y1 = 98;
    function x(ts) { return X0 + (ts - t0) / span * (X1 - X0); }
    function y(kg) { return Y1 - (kg - lo) / (hi - lo) * (Y1 - Y0); }
    var s = '<svg class="wchart" viewBox="0 0 320 120" role="img" aria-label="Weight over time">';
    [lo + 0.1, (lo + hi) / 2, hi - 0.1].forEach(function (v) {
      s += '<line x1="' + X0 + '" x2="' + X1 + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '" style="stroke:var(--line)" stroke-dasharray="2 3"/>' +
        '<text x="' + (X1 + 6) + '" y="' + (y(v) + 4).toFixed(1) + '" font-size="11" style="fill:var(--muted);font-weight:600">' + v.toFixed(2) + '</text>';
    });
    s += '<polyline fill="none" style="stroke:var(--nappy)" stroke-width="2.5" stroke-linejoin="round" points="' + W.map(function (w) { return x(w.ts).toFixed(1) + ',' + y(w.grams / 1000).toFixed(1); }).join(' ') + '"/>';
    W.forEach(function (w) { s += '<circle cx="' + x(w.ts).toFixed(1) + '" cy="' + y(w.grams / 1000).toFixed(1) + '" r="4" style="fill:var(--nappy)"/>'; });
    s += '<text x="' + X0 + '" y="116" font-size="11" style="fill:var(--muted);font-weight:600">' + dMMM(t0) + '</text><text x="' + X1 + '" y="116" font-size="11" text-anchor="end" style="fill:var(--muted);font-weight:600">' + dMMM(t1) + '</text></svg>';
    return s;
  }

  // ---------------------------------------------------------------- sheets
  var SHEETS = {};
  function openSheet(name, state) { push({ sheet: name, s: state || {}, id: Math.random().toString(36).slice(2) }); }
  function topSheet() { var s = sheets(); return s[s.length - 1]; }
  function closeTop() { pop(); }

  function sheetHead(title, opts) {
    opts = opts || {};
    var lead = opts.lead || '<span class="sp"></span>';
    var trail = opts.trail || '<button class="ibtn" data-a="close" aria-label="Close">' + ic('close') + '</button>';
    return '<div class="shead">' + lead + '<h2 class="ttl" style="margin:0">' + (opts.icon ? ic(opts.icon).replace('<svg', '<svg style="color:' + opts.color + '"') : '') + esc(title) + '</h2>' + trail + '</div>';
  }

  /** CloudKit keeps its own handlers on the sign-out button, so it is moved, never redrawn. */
  function parkCK(root) {
    var btn = root && root.querySelector('#apple-sign-out-button');
    if (btn) $('#ck-holder').appendChild(btn);
  }
  function renderSheets() {
    var host = $('#sheets');
    var want = sheets();
    var have = Array.prototype.slice.call(host.children);
    // remove sheets no longer open (with a short slide down)
    have.forEach(function (el) {
      if (el.classList.contains('closing')) return;
      if (!want.some(function (l) { return l.id === el.getAttribute('data-id'); })) {
        parkCK(el);
        el.classList.add('closing');
        el.querySelector('.sheet').classList.add('closing');
        setTimeout(function () { el.remove(); }, 180);
      }
    });
    want.forEach(function (l, i) {
      var el = host.querySelector('.sheetwrap[data-id="' + l.id + '"]');
      var def = SHEETS[l.sheet];
      var html = def.render(l.s, l);
      if (!el) {
        el = document.createElement('div');
        el.className = 'sheetwrap';
        el.setAttribute('data-id', l.id);
        el.innerHTML = '<div class="scrim" data-a="scrim"></div><div class="sheet' + (def.tall ? ' tall' : '') + '" role="dialog" aria-modal="true"><div class="grab" aria-hidden="true"></div><div class="sheetbody"></div></div>';
        host.appendChild(el);
        el.querySelector('.sheetbody').innerHTML = html;
        el.setAttribute('data-h', html);
        if (def.mounted) def.mounted(l.s, el);
        var first = el.querySelector('[autofocus]');
        if (first) setTimeout(function () { first.focus(); }, 250);
      } else if (el.getAttribute('data-h') !== html) {
        // Not while a finger is down: swapping the buttons under it would swallow the tap.
        if (pointerDown) { sheetRenderPending = true; return; }
        var act = document.activeElement;
        // Never redraw a sheet under someone typing in it; its state already holds what they typed.
        if (act && el.contains(act) && /INPUT|TEXTAREA|SELECT/.test(act.tagName) && act.type !== 'checkbox' && act.type !== 'file') return;
        var body = el.querySelector('.sheetbody');
        var top = body.scrollTop;
        parkCK(body);
        body.innerHTML = html;
        body.scrollTop = top;
        el.setAttribute('data-h', html);
        if (def.mounted) def.mounted(l.s, el);
      }
      el.style.zIndex = String(i + 1);
    });
    var anyOpen = want.length > 0;
    $('#app').toggleAttribute('inert', anyOpen);
    if (anyOpen) $('#app').setAttribute('aria-hidden', 'true'); else $('#app').removeAttribute('aria-hidden');
  }
  function rerenderSheet() { renderSheets(); }
  var pointerDown = false, sheetRenderPending = false;
  document.addEventListener('pointerdown', function () { pointerDown = true; }, true);
  function pointerDone() {
    pointerDown = false;
    if (sheetRenderPending) { sheetRenderPending = false; setTimeout(renderSheets, 0); }
  }
  document.addEventListener('pointerup', function () { setTimeout(pointerDone, 0); }, true);
  document.addEventListener('pointercancel', pointerDone, true);

  // Nappy
  SHEETS.nappy = {
    render: function () {
      function tile(k, icon, label) { return '<button class="tile nap" data-a="nappykind" data-k="' + k + '" aria-label="' + label + '">' + ic(icon) + k + '</button>'; }
      return sheetHead('Nappy') + '<div class="tiles">' + tile('Wee', 'drop', 'Wee') + tile('Poo', 'poo', 'Poo') + tile('Both', 'both', 'Wee and poo') + '</div>';
    }
  };

  // Feed ended (FeedEndedSheet)
  SHEETS.ended = {
    tall: true,
    render: function (s) {
      var feed = model.timers.feed;
      var startMs = feed ? feed.start : s.doneAt;
      var endMs = s.endAt;
      var left = Math.max(0, model.sideMinutes('Left', endMs)), right = Math.max(0, model.sideMinutes('Right', endMs));
      var total = Math.max(1, left + right), frac = Math.max(0.03, Math.min(1, left / total));
      var h = '<div class="summary" aria-label="Total ' + Fmt.dur((endMs - startMs) / MIN) + '. Left ' + Fmt.dur(left) + ', right ' + Fmt.dur(right) + '"><div class="big">' + Fmt.dur((endMs - startMs) / MIN) + '</div>' +
        '<div class="split"><span style="color:var(--feed)">L</span><span class="bar"><i style="width:' + (frac * 100) + '%;background:var(--feed-mid)"></i><i style="flex:1;background:var(--sleep)"></i></span><span style="color:var(--sleep)">R</span></div></div>';
      h += '<label class="row">' + ic('clock') + '<span class="grow">Ended</span><input type="time" data-in="endAt" value="' + hhmm(endMs) + '" aria-label="Ended"></label>';
      h += '<h2 style="margin:0;text-align:center;font-size:20px;font-weight:900">How did it end?</h2>';
      h += '<div class="tiles">' + ['asleep', 'settled', 'hungry'].map(function (c) {
        return '<button class="tile cue" data-a="cue" data-c="' + c + '" aria-pressed="' + (s.cue === c) + '">' + face(c) + CUE_NAMES[c] + '</button>';
      }).join('') + '</div>';
      h += '<div class="sorerow">' + ic('sore') + 'Sore' + ['Left', 'Right'].map(function (sd) {
        return '<button class="chipc" data-a="sore" data-s="' + sd + '" aria-pressed="' + (s.sore === sd) + '" aria-label="Sore on the ' + sd.toLowerCase() + '">' + sd[0] + '</button>';
      }).join('') + '</div>';
      h += '<button class="kbtn primary" data-a="savefeed">' + ic('check') + 'Save</button><button class="kbtn" data-a="close">' + ic('back') + 'Keep feeding</button>';
      return h;
    }
  };

  // Start time (StartTimeSheet)
  SHEETS.start = {
    render: function (s) {
      var chips = [['Just now', 0], ['5 min ago', 5], ['10 min ago', 10], ['15 min ago', 15]];
      var h = sheetHead('When did she start?') + '<div class="chips4">' + chips.map(function (c, i) {
        return '<button class="chip4" data-a="startchip" data-i="' + i + '" aria-pressed="' + (s.chip === i) + '">' + c[0] + '</button>';
      }).join('') + '</div>';
      h += '<label class="row">' + ic('clock') + '<span class="grow">Another time</span><input type="time" data-in="startPick" value="' + hhmm(s.picked) + '" aria-label="Another time"></label>';
      h += '<button class="kbtn primary" data-a="setstart">' + ic('check') + 'Set start</button>';
      return h;
    }
  };

  // Discard confirm (confirmationDialog)
  SHEETS.discard = {
    render: function () {
      return '<h2 style="margin:4px 0 0;text-align:center;font-size:17px;font-weight:800">Discard this feed?</h2>' +
        '<button class="kbtn danger" data-a="discardyes">' + ic('trash') + 'Discard feed</button><button class="kbtn primary" data-a="close">Keep feeding</button>';
    }
  };

  // Add (AddEntrySheet)
  SHEETS.add = {
    tall: true,
    init: function (dayStart) {
      var t = now();
      var today = dayStart == null || dayStart === Fmt.dayStart(t);
      var start = today ? t - 10 * MIN : dayStart + 12 * 3600000;
      return { dayStart: dayStart, isToday: today, kind: 'sleep', start: start, end: today ? t : start + 30 * MIN, ongoing: today, side: model.nextSide(), nappy: 'Wee' };
    },
    canRun: function (s) {
      if (s.kind === 'diaper') return false;
      if (now() - s.start > 12 * 3600000) return false;
      if (s.kind === 'feed') return !model.timers.feed;
      return !model.timers.sleep && !model.timers.feed;
    },
    latest: function (s) { return s.isToday ? now() : Math.min(now(), s.dayStart + DAY - 60000); },
    render: function (s) {
      var running = s.ongoing && SHEETS.add.canRun(s);
      var startLabel = s.kind === 'feed' ? 'Started' : s.kind === 'sleep' ? 'Fell asleep' : 'Changed';
      var h = '<div class="navhead"><button data-a="close">Cancel</button><span class="ttl">Add</span><button class="strong" data-a="addsave">' + (running ? 'Start' : 'Add') + '</button></div>';
      h += seg('kind', [['feed', 'Feed'], ['sleep', 'Sleep'], ['diaper', 'Nappy']], s.kind);
      h += '<div class="stack" style="gap:8px"><span class="lbl">' + startLabel + '</span>';
      if (s.isToday) {
        h += '<div class="hchips">' + [5, 10, 20, 30, 60].map(function (m) {
          var on = Math.abs(s.start - (now() - m * MIN)) < 45000;
          return '<button class="hchip" data-a="ago" data-m="' + m + '" aria-pressed="' + on + '">' + (m >= 60 ? '1 h ago' : m + ' min ago') + '</button>';
        }).join('') + '</div>';
      }
      h += '<label class="row"><span class="grow">' + startLabel + '</span><input type="time" data-in="addStart" value="' + hhmm(s.start) + '" aria-label="' + startLabel + '"></label>';
      if (!s.isToday) h += '<span class="note">' + dayTitle(s.dayStart) + '</span>';
      h += '</div>';
      if (s.kind !== 'diaper') {
        var still = s.kind === 'feed' ? 'Still feeding' : 'Still asleep';
        h += '<div class="stack" style="gap:8px">';
        if (SHEETS.add.canRun(s)) {
          h += '<label class="row" style="border-radius:14px;min-height:44px;padding:0 12px"><span class="grow" style="font-weight:600">' + still + '</span><span class="switch"><input type="checkbox" data-in="ongoing"' + (s.ongoing ? ' checked' : '') + ' aria-label="' + still + '"><span></span></span></label>';
        }
        if (running) {
          h += '<span class="note">The timer runs from ' + Fmt.clock(s.start) + '. ' + (s.kind === 'feed' ? 'Tap Done when she finishes.' : 'Tap Wake when she wakes.') + '</span>';
        } else {
          var endLabel = s.kind === 'feed' ? 'Finished' : 'Woke up';
          var m = Math.round(Math.max(0, (s.end - s.start) / MIN));
          h += '<label class="row"><span class="grow">' + endLabel + '</span><input type="time" data-in="addEnd" value="' + hhmm(s.end) + '" aria-label="' + endLabel + '"></label>';
          h += '<span class="note" style="font-weight:600" data-live="len">' + (s.kind === 'feed' ? 'Fed ' : 'Slept ') + Fmt.dur(m) + '</span>';
        }
        h += '</div>';
      }
      if (s.kind === 'feed') h += seg('side', [['Left', 'Left'], ['Right', 'Right']], s.side);
      else if (s.kind === 'diaper') h += seg('nappy', [['Wee', 'Wee'], ['Poo', 'Poo'], ['Both', 'Both']], s.nappy);
      return h;
    }
  };
  function seg(field, opts, val) {
    return '<div class="seg" role="group">' + opts.map(function (o) { return '<button data-a="seg" data-f="' + field + '" data-v="' + o[0] + '" aria-pressed="' + (val === o[0]) + '">' + o[1] + '</button>'; }).join('') + '</div>';
  }

  // Day (DaySheet)
  SHEETS.day = {
    tall: true,
    render: function (s) {
      var es = model.entriesOnDay(s.dayStart);
      var h = '<div class="shead"><button class="ibtn" data-a="close" aria-label="Close">' + ic('close') + '</button><h2 class="ttl" style="margin:0">' + esc(dayTitle(s.dayStart)) + '</h2><button class="ibtn" data-a="addday" aria-label="Add an entry">' + ic('add') + '</button></div>';
      h += '<div class="entries">';
      if (!es.length) h += '<p class="cap">Nothing logged this day</p>';
      es.forEach(function (e) {
        h += '<div class="entry"><button class="open" data-a="edit" data-id="' + esc(e.id) + '" aria-label="' + esc(entryText(e)) + ' at ' + Fmt.clock(e.ts) + '. Opens the entry to edit">' +
          ic(e.type === 'feed' ? 'drop' : e.type === 'sleep' ? 'moon' : 'nappy').replace('<svg', '<svg style="color:' + typeColor(e.type) + '"') +
          '<span class="txt"><div>' + esc(entryText(e)) + '</div>' + (e.note ? '<small>' + esc(e.note) + '</small>' : '') + '</span><time>' + Fmt.clock(e.ts) + '</time></button>' +
          '<button class="ibtn plain" data-a="del" data-id="' + esc(e.id) + '" aria-label="Delete">' + ic('trash') + '</button></div>';
      });
      return h + '</div>';
    }
  };
  function typeColor(t) { return t === 'feed' ? 'var(--feed)' : t === 'sleep' ? 'var(--sleep)' : 'var(--nappy)'; }
  function entryText(e) {
    if (e.type === 'feed') {
      var m = (e.mins || 0) > 0 ? e.mins : (Engine.feedEnd(e) - e.ts) / MIN;
      var s = (e.side || 'Left') + ', ' + Fmt.dur(m);
      var names = { asleep: 'asleep', settled: 'settled', hungry: 'rooting' };
      if (e.cue && names[e.cue]) s += ', ' + names[e.cue];
      if (e.sore) s += ', sore ' + e.sore.toLowerCase();
      return s;
    }
    if (e.type === 'sleep') return 'Slept ' + Fmt.dur(((e.end != null ? e.end : e.ts) - e.ts) / MIN);
    var k = e.kind || 'Wee';
    return k === 'Both' ? 'Wee and poo' : k;
  }

  // Edit (EditEntrySheet)
  SHEETS.edit = {
    tall: true,
    init: function (e) {
      var m = 1;
      if (e.type === 'feed') m = (e.mins || 0) > 0 ? e.mins : (Engine.feedEnd(e) - e.ts) / MIN;
      else if (e.type === 'sleep') m = ((e.end != null ? e.end : e.ts) - e.ts) / MIN;
      var mins = Math.max(1, Math.round(m));
      return { entry: e, side: e.side || 'Left', start: e.ts, mins: mins, minsField: String(mins), cue: e.cue || null, kind: e.kind || 'Wee' };
    },
    render: function (s) {
      var e = s.entry;
      var title = e.type === 'feed' ? 'Feed' : e.type === 'sleep' ? 'Sleep' : 'Nappy';
      var h = sheetHead(title, { icon: e.type === 'feed' ? 'drop' : e.type === 'sleep' ? 'moon' : 'nappy', color: typeColor(e.type),
        lead: '<button class="ibtn" data-a="editdel" aria-label="Delete" style="color:var(--muted)">' + ic('trash') + '</button>' });
      if (e.type === 'feed') {
        h += '<div class="segbig">' + ['Left', 'Right'].map(function (sd) { return '<button data-a="editside" data-s="' + sd + '" aria-pressed="' + (s.side === sd) + '">' + sd + '</button>'; }).join('') + '</div>';
      }
      if (e.type === 'diaper') {
        h += '<div class="tiles">' + [['Wee', 'drop'], ['Poo', 'poo'], ['Both', 'both']].map(function (k) {
          return '<button class="tile surface kind" data-a="editkind" data-k="' + k[0] + '" aria-pressed="' + (s.kind === k[0]) + '">' + ic(k[1]) + k[0] + '</button>';
        }).join('') + '</div>';
        h += '<label class="row lg"><span class="grow">Time</span><input type="time" data-in="editStart" value="' + hhmm(s.start) + '" aria-label="Time"></label>';
      } else {
        h += '<div class="cells"><label class="cell"><span class="lbl">Started</span><input type="time" data-in="editStart" value="' + hhmm(s.start) + '" aria-label="Started" class="timein"></label>' +
          '<div class="cell lenbox"><button class="rbtn" data-a="mins" data-d="-1" aria-label="One minute less">' + ic('minus') + '</button>' +
          '<span class="num"><input type="text" inputmode="numeric" pattern="[0-9]*" data-in="mins" value="' + esc(s.minsField) + '" aria-label="Minutes" maxlength="3">min</span>' +
          '<button class="rbtn" data-a="mins" data-d="1" aria-label="One minute more">' + ic('add') + '</button></div></div>';
      }
      if (e.type === 'feed') {
        h += '<div class="stack" style="gap:8px"><span class="lbl" style="font-size:15px">How did it end?</span><div class="tiles">' + ['asleep', 'settled', 'hungry'].map(function (c) {
          return '<button class="tile surface cue" data-a="editcue" data-c="' + c + '" aria-pressed="' + (s.cue === c) + '">' + face(c) + CUE_NAMES[c] + '</button>';
        }).join('') + '</div></div>';
      }
      h += '<button class="kbtn primary" data-a="editsave">' + ic('check') + 'Save</button>';
      return h;
    }
  };

  // Status details (StatusDetailSheet)
  SHEETS.status = {
    render: function (s) {
      var d = statusDetail(s.kind, now());
      var h = sheetHead(d.title, { icon: d.icon, color: d.color });
      h += '<div class="hero"><b>' + esc(d.hero) + '</b><div class="sub">' + esc(d.heroSub) + '</div></div>';
      if (d.progress != null) {
        h += '<div class="stack" style="gap:8px"><div class="pbar"><i style="width:' + (clamp01(d.progress) * 100) + '%;background:' + d.color + '"></i></div><p class="cap" style="margin:0">' + esc(d.barCaption) + '</p></div>';
      }
      if (d.tiles.length) {
        h += '<div class="grid2 tight">' + d.tiles.map(function (t) {
          return '<div class="tile2"><small>' + esc(t.label) + '</small><b>' + esc(t.value) + '</b>' + (t.sub ? '<span>' + esc(t.sub) + '</span>' : '') + '</div>';
        }).join('') + '</div>';
      }
      if (d.lastEntry) h += '<button class="kbtn" data-a="statusedit" data-id="' + esc(d.lastEntry.id) + '">' + ic(d.icon) + esc(d.editTitle) + '</button>';
      h += '<button class="kbtn" data-a="seetoday">' + ic('week') + 'See today</button>';
      return h;
    }
  };
  function nb(x) { return String(x).replace(/ /g, '\u00a0'); }
  function count(n, one, many) { return n === 1 ? '1 ' + one : n + ' ' + many; }
  function statusDetail(kind, t) {
    var u = model.usual();
    if (kind === 'feed') {
      var d = { title: 'Feeds', icon: 'drop', color: 'var(--feed)', hero: 'No feeds yet', heroSub: 'Start her first feed and this fills in', progress: null, barCaption: '', tiles: [], lastEntry: null, editTitle: 'Edit last feed' };
      var S = model.sessions();
      if (!S.length) return d;
      var last = S[S.length - 1], mins = (t - last.end) / MIN, gap = model.usualGap(t);
      d.hero = Fmt.dur(mins) + ' ago'; d.heroSub = 'Last feed ended ' + Fmt.clock(last.end);
      d.progress = mins / Math.max(1, gap);
      d.barCaption = 'The ring fills over her usual gap at this time of day, about ' + nb(Fmt.dur(gap));
      var all = Engine.feeds(model.log), left = 0, right = 0;
      all.forEach(function (e) {
        if (e.ts >= last.start - 1000 && e.ts <= last.end) {
          var m = e.mins != null ? e.mins : (Engine.feedEnd(e) - e.ts) / MIN;
          if (e.side === 'Left') left += m; if (e.side === 'Right') right += m;
        }
      });
      var sides = []; if (left > 0) sides.push('L ' + Math.round(left) + ' min'); if (right > 0) sides.push('R ' + Math.round(right) + ' min');
      var ended = { asleep: 'Asleep', settled: 'Settled', hungry: 'Still rooting' }[last.cue] || 'Not noted';
      var n = S.filter(function (x) { return x.start > t - DAY; }).length;
      var mf = model.settings.minFeeds;
      d.tiles = [
        { label: 'Last feed', value: Fmt.dur(last.dur), sub: sides.length ? sides.join(', ') : null },
        { label: 'How it ended', value: ended },
        { label: 'Last 24 hours', value: count(n, 'feed', 'feeds'), sub: mf > 0 ? 'Your minimum is ' + mf : null },
        { label: 'Next side', value: model.nextSide() }
      ];
      d.lastEntry = all[all.length - 1];
      return d;
    }
    if (kind === 'sleep') {
      var tm = model.timers.sleep;
      var d2 = { title: 'Sleep', icon: tm ? 'moon' : 'sun', color: 'var(--sleep)', hero: 'No sleep logged yet', heroSub: 'Tap the moon when she falls asleep', progress: null, barCaption: '', tiles: [], lastEntry: null, editTitle: 'Edit last sleep' };
      if (tm) {
        var m1 = (t - tm.start) / MIN;
        d2.hero = 'Asleep ' + Fmt.dur(m1); d2.heroSub = 'Since ' + Fmt.clock(tm.start);
        d2.progress = m1 / Math.max(1, u.nap); d2.barCaption = 'The ring fills over her usual sleep, about ' + nb(Fmt.dur(u.nap));
      } else {
        var w = model.lastWake();
        if (w != null) {
          var m2 = (t - w) / MIN;
          d2.hero = 'Awake ' + Fmt.dur(m2); d2.heroSub = 'Since ' + Fmt.clock(w);
          d2.progress = m2 / Math.max(1, u.awake); d2.barCaption = 'The ring fills over her usual awake time, about ' + nb(Fmt.dur(u.awake));
        }
      }
      var done = Engine.sleeps(model.log);
      if (!done.length) return d2;
      var newest = done[done.length - 1], nEnd = newest.end != null ? newest.end : newest.ts;
      var win = t - DAY, totalMs = 0, longest = 0, cnt = 0;
      done.forEach(function (e) {
        var en = e.end != null ? e.end : e.ts;
        if (en > win) {
          var from = Math.max(e.ts, win), to = Math.min(en, t);
          if (to > from) totalMs += to - from;
          cnt++;
          longest = Math.max(longest, (en - e.ts) / MIN);
        }
      });
      if (tm) { var fr = Math.max(tm.start, win); if (t > fr) totalMs += t - fr; cnt++; longest = Math.max(longest, (t - tm.start) / MIN); }
      d2.tiles = [
        { label: 'Last sleep', value: Fmt.dur((nEnd - newest.ts) / MIN), sub: 'Ended ' + Fmt.clock(nEnd) },
        { label: 'Last 24 hours', value: Fmt.dur(totalMs / MIN), sub: count(cnt, 'sleep', 'sleeps') },
        { label: 'Longest stretch', value: Fmt.dur(longest), sub: 'In the last 24 hours' },
        { label: 'Usual sleep', value: Fmt.dur(u.nap), sub: 'Usual awake time ' + Fmt.dur(u.awake) }
      ];
      d2.lastEntry = newest;
      return d2;
    }
    var d3 = { title: 'Nappies', icon: 'nappy', color: 'var(--nappy)', hero: 'No nappies yet', heroSub: 'Tap the nappy button to log one', progress: null, barCaption: '', tiles: [], lastEntry: null, editTitle: 'Edit last nappy' };
    var all3 = Engine.nappies(model.log);
    if (!all3.length) return d3;
    var lastN = all3[all3.length - 1], mn = (t - lastN.ts) / MIN;
    var name = lastN.kind === 'Poo' ? 'Poo' : lastN.kind === 'Both' ? 'Wee and poo' : 'Wee';
    d3.hero = Fmt.dur(mn) + ' ago'; d3.heroSub = name + ' at ' + Fmt.clock(lastN.ts);
    d3.progress = mn / Math.max(1, u.nappy); d3.barCaption = 'The ring fills over the usual time between nappies, about ' + nb(Fmt.dur(u.nappy));
    var cutoff = t - DAY, today = Fmt.dayStart(t), wet = 0, poo = 0, todayN = 0, lastPoo = null;
    all3.forEach(function (e) {
      if (e.ts > cutoff) { if (e.kind !== 'Poo') wet++; if (e.kind !== 'Wee') poo++; }
      if (e.ts >= today) todayN++;
      if (e.kind !== 'Wee') lastPoo = e;
    });
    var mw = model.settings.minWet;
    d3.tiles = [
      { label: 'Wet, last 24 hours', value: String(wet), sub: mw > 0 ? 'Your minimum is ' + mw : null },
      { label: 'Poo, last 24 hours', value: String(poo) },
      { label: 'Last poo', value: lastPoo ? Fmt.dur((t - lastPoo.ts) / MIN) + ' ago' : 'None logged' },
      { label: 'Today', value: count(todayN, 'nappy', 'nappies') }
    ];
    d3.lastEntry = lastN;
    return d3;
  }

  // Week summary (WeekSummarySheet)
  SHEETS.summary = {
    tall: true,
    render: function () {
      var days = model.daySummaries(7);
      var h = sheetHead('Last 7 days', { icon: 'week', color: 'var(--fg)' });
      h += '<p class="sub" style="margin:-8px 0 0;text-align:center">' + dMMM(days[days.length - 1].dayStart) + ' to ' + dMMM(days[0].dayStart) + '</p>';
      h += '<div class="card tbl"><div class="tr2 th"><span>Day</span><span>Feeds</span><span>Wet</span><span>Poo</span><span>Sleep</span></div>';
      days.forEach(function (d, i) {
        h += '<div class="tr2"><span>' + (i === 0 ? 'Today' : eeeD(d.dayStart)) + '</span><span>' + d.feeds + '</span><span>' + d.wet + '</span><span>' + d.poo + '</span><span>' + Fmt.dur(d.sleepMins) + '</span></div>';
      });
      var full = days.slice(1);
      if (full.length) {
        var n = full.length, f = 0, w = 0, p = 0, sl = 0;
        full.forEach(function (d) { f += d.feeds; w += d.wet; p += d.poo; sl += d.sleepMins; });
        h += '<div class="tr2 avg"><span>Average</span><span>' + (f / n).toFixed(1) + '</span><span>' + (w / n).toFixed(1) + '</span><span>' + (p / n).toFixed(1) + '</span><span>' + Fmt.dur(sl / n) + '</span></div>';
      }
      h += '</div>';
      var longest = 0; days.forEach(function (d) { longest = Math.max(longest, d.longestSleepMins); });
      var W = model.weights, lw = W[W.length - 1];
      h += '<div class="grid2 tight"><div class="tile2"><small>Longest sleep</small><b>' + Fmt.dur(longest) + '</b></div><div class="tile2"><small>Latest weight</small><b>' + (lw ? weightText(lw.grams) : 'Not added') + '</b>' + (lw ? '<span>Weighed ' + dMMM(lw.ts) + '</span>' : '') + '</div></div>';
      h += '<button class="kbtn primary" data-a="sharesummary">' + ic('export') + 'Share summary</button><p class="cap" style="margin:0">Today counts only what has been logged so far.</p>';
      return h;
    }
  };
  function summaryText() {
    var list = model.daySummaries(7);
    var lines = ['Kip summary, ' + dMMM(list[list.length - 1].dayStart) + ' to ' + dMMM(list[0].dayStart)];
    function plural(n, w) { return n === 1 ? '1 ' + w : n + ' ' + w + 's'; }
    list.forEach(function (d, i) {
      var dd = new Date(d.dayStart);
      var label = WD[dd.getDay()].slice(0, 3) + ' ' + dd.getDate() + ' ' + MO[dd.getMonth()].slice(0, 3) + (i === 0 ? ' (so far)' : '');
      lines.push(label + ': ' + plural(d.feeds, 'feed') + ', ' + d.wet + ' wet, ' + d.poo + ' poo, ' + Fmt.dur(d.sleepMins) + ' asleep');
    });
    var full = list.slice(1);
    if (full.length) {
      var n = full.length, f = 0, w = 0, p = 0, s = 0;
      full.forEach(function (d) { f += d.feeds; w += d.wet; p += d.poo; s += d.sleepMins; });
      lines.push('Average per full day: ' + (f / n).toFixed(1) + ' feeds, ' + (w / n).toFixed(1) + ' wet, ' + (p / n).toFixed(1) + ' poo, ' + Fmt.dur(s / n) + ' asleep');
    }
    var longest = 0; list.forEach(function (d) { longest = Math.max(longest, d.longestSleepMins); });
    lines.push('Longest sleep: ' + Fmt.dur(longest));
    var W = model.weights;
    if (W.length) lines.push('Latest weight: ' + weightText(W[W.length - 1].grams) + ' on ' + dMMM(W[W.length - 1].ts));
    return lines.join('\n');
  }

  // Weight (WeightSheet)
  SHEETS.weight = {
    tall: true,
    render: function (s) {
      var W = model.weights.slice().reverse();
      var h = sheetHead('Weight', { icon: 'scale', color: 'var(--nappy)' });
      h += '<div class="card"><div style="display:flex;align-items:baseline;gap:8px"><input type="text" inputmode="decimal" data-in="kg" value="' + esc(s.kg || '') + '" placeholder="0.00" aria-label="Weight in kilograms" style="font-size:40px;font-weight:900;text-align:right;border:0;background:transparent;padding:0"><span style="font-size:22px;font-weight:700;color:var(--muted)">kg</span></div>' +
        (s.invalid ? '<p class="err" style="margin:0">Enter a weight in kilograms, like 3.85</p>' : '') +
        '<label class="row" style="padding:0;background:transparent"><span class="grow">Weighed on</span><input type="date" data-in="wday" value="' + esc(s.day) + '" max="' + ymd(now()) + '" aria-label="Weighed on"></label>' +
        '<button class="kbtn primary" data-a="saveweight">' + ic('check') + 'Save weight</button></div>';
      if (W.length) {
        h += '<div class="stack" style="gap:4px"><h3 style="margin:0;font-size:17px;font-weight:900">Weigh-ins</h3><div class="entries">';
        W.forEach(function (w) {
          h += '<div class="entry"><span class="grow" style="flex:1;font-weight:600">' + dMMMyyyy(w.ts) + '</span><span style="font-weight:600;font-variant-numeric:tabular-nums">' + weightText(w.grams) + '</span><button class="ibtn plain" data-a="delweight" data-id="' + esc(w.id) + '" aria-label="Delete this weigh-in">' + ic('trash') + '</button></div>';
        });
        h += '</div></div>';
      }
      return h;
    }
  };

  // Settings (SettingsSheet)
  SHEETS.settings = {
    tall: true,
    init: function () {
      var st = model.settings;
      return { hasBirthday: !!st.birth, birthday: st.birth || ymd(now()), minFeeds: st.minFeeds > 0 ? String(st.minFeeds) : '', minWet: st.minWet > 0 ? String(st.minWet) : '', pasted: '', shareLink: '' };
    },
    render: function (s) {
      var n = model.log.length;
      var h = sheetHead('Settings');
      h += '<p class="note" style="margin:-8px 0 0">' + (mode === 'cloud' ? 'Shared over iCloud. ' : 'Demo: saved in this browser only. ') + n + ' entries.</p>';
      h += syncCardHTML(s);
      // Birthday and minimums
      h += '<div class="card"><label class="row" style="padding:0;background:transparent"><span class="grow">Her birthday</span><span class="switch"><input type="checkbox" data-in="hasBirthday"' + (s.hasBirthday ? ' checked' : '') + ' aria-label="Her birthday"><span></span></span></label>';
      if (s.hasBirthday) h += '<input type="date" data-in="birthday" value="' + esc(s.birthday) + '" max="' + ymd(now()) + '" aria-label="Birthday">';
      h += '<label class="row" style="padding:0;background:transparent"><span class="grow">Minimum feeds in 24 h</span><input class="small" type="text" inputmode="numeric" data-in="minFeeds" value="' + esc(s.minFeeds) + '" placeholder="Off" style="width:70px;text-align:right"></label>';
      h += '<label class="row" style="padding:0;background:transparent"><span class="grow">Minimum wet nappies</span><input class="small" type="text" inputmode="numeric" data-in="minWet" value="' + esc(s.minWet) + '" placeholder="Off" style="width:70px;text-align:right"></label>';
      h += '<p class="note" style="margin:0">Set the minimums with your midwife or nurse. Kip shows a quiet flag on a day that falls below them. These settings stay on this phone, as on the iPhone.</p>';
      h += '<button class="kbtn primary" data-a="savesettings">' + ic('check') + 'Save settings</button></div>';
      // Backup
      h += '<div class="card"><h3>Bring in a backup</h3><label class="kbtn" style="cursor:pointer">' + ic('file') + 'Choose backup file<input type="file" accept=".json,.txt,application/json,text/plain" data-in="file" class="vh"></label>' +
        '<textarea data-in="pasted" placeholder="Or paste the backup text here" rows="3">' + esc(s.pasted) + '</textarea>' +
        '<div class="grid2 tight"><button class="kbtn" data-a="bringin">' + ic('bringIn') + 'Bring in</button><button class="kbtn" data-a="export">' + ic('export') + 'Export backup</button></div></div>';
      // About
      var ch = C.CHANGES[0];
      h += '<div class="card"><h3>Kip for the web ' + esc(C.VERSION) + '</h3><p class="note" style="margin:0">Mirrors the iPhone app: ' + esc(ch.mirrors.length) + ' features as of ' + esc(ch.date) + '. Not on the web: ' + esc(ch.notOnWeb.join(', ').toLowerCase()) + '.</p>' +
        (mode === 'demo' ? '<button class="kbtn" data-a="leavedemo">' + ic('cloud') + 'Use iCloud instead</button>' : '') + '</div>';
      return h;
    }
  };
  function syncCardHTML(s) {
    if (mode !== 'cloud') return '';
    var st = sync ? sync.status : { state: 'idle' };
    var dot = st.state === 'ok' ? '' : st.state === 'syncing' ? ' busy' : ' warn';
    var words = {
      ok: 'Up to date', idle: 'Starting', syncing: 'Syncing…', offline: st.message || 'Offline', signedout: 'Signed out of iCloud',
      nozone: st.message || 'No shared log found', error: st.message || 'Sync problem'
    }[st.state] || st.state;
    var h = '<div class="card"><h3>' + ic('cloud').replace('<svg', '<svg style="color:var(--sleep)"') + 'iCloud</h3>';
    h += '<div style="font-weight:700"><span class="syncdot' + dot + '"></span>' + esc(words) + '</div>';
    if (cloud.user) h += '<p class="note" style="margin:0">Signed in as ' + esc(userName(cloud.user)) + '</p>';
    if (sync && sync.st.lastSyncedAt) h += '<p class="note" style="margin:0">Last synced ' + Fmt.clock(sync.st.lastSyncedAt) + (Fmt.dayStart(sync.st.lastSyncedAt) !== Fmt.dayStart(now()) ? ', ' + dMMM(sync.st.lastSyncedAt) : '') + '</p>';
    var pend = sync ? sync.pendingCount() : 0;
    if (pend) h += '<p class="note" style="margin:0">' + pend + (pend === 1 ? ' change' : ' changes') + ' waiting to send</p>';
    if (st.state === 'nozone') {
      h += '<p class="note" style="margin:0">Kip opens the log your partner shares from her iPhone. Accept the invitation on an Apple device, or paste the invitation link here, or ask her to share again (Settings, Share with family, Invite or manage).</p>' +
        '<input type="text" data-in="shareLink" value="' + esc(s.shareLink) + '" placeholder="https://www.icloud.com/share/…" aria-label="Invitation link">' +
        '<button class="kbtn" data-a="acceptshare">' + ic('check') + 'Open invitation</button>';
    }
    h += '<button class="kbtn" data-a="syncnow">' + ic('sync') + 'Sync now</button>';
    h += '<div id="signout-slot"></div>';
    return h + '</div>';
  }
  function userName(u) {
    if (!u) return '';
    var n = u.nameComponents;
    if (n && (n.givenName || n.familyName)) return [n.givenName, n.familyName].filter(Boolean).join(' ');
    if (u.lookupInfo && u.lookupInfo.emailAddress) return u.lookupInfo.emailAddress;
    return 'your Apple ID';
  }
  SHEETS.settings.mounted = function (s, el) {
    var slot = el.querySelector('#signout-slot');
    var btn = document.getElementById('apple-sign-out-button');
    if (slot && btn) slot.appendChild(btn);
  };

  // ---------------------------------------------------------------- actions (event delegation)
  var ACT = {
    settings: function () { openSheet('settings', SHEETS.settings.init()); },
    route: function (el) { push({ route: el.getAttribute('data-r') }); },
    back: function () { pop(); },
    home: function () { popTo(0); },
    add: function () { openSheet('add', SHEETS.add.init(null)); },
    kiptap: function () { joy(); haptic(8); },
    bubble: function () { bubbleOpen = !bubbleOpen; lastScreenHTML = ''; render(); },
    sleep: function () { haptic(); model.toggleSleep(); },
    feed: function () { haptic(); model.startFeed(now()); },
    nappy: function () { openSheet('nappy'); },
    nappykind: function (el) { haptic(); closeTop(); model.logNappy(el.getAttribute('data-k')); },
    status: function (el) { openSheet('status', { kind: el.getAttribute('data-k') }); },
    statusedit: function (el) { var e = findEntry(el.getAttribute('data-id')); if (e) openSheet('edit', SHEETS.edit.init(e)); },
    seetoday: function () { openSheet('day', { dayStart: Fmt.dayStart(now()) }); },
    side: function (el) { haptic(); model.switchSide(el.getAttribute('data-side')); },
    starttime: function () { openSheet('start', { chip: 1, picked: now() - 5 * MIN }); },
    startchip: function (el, l) { l.s.chip = +el.getAttribute('data-i'); haptic(5); rerenderSheet(); },
    setstart: function (el, l) {
      var t = now(), ms = l.s.picked;
      if (l.s.chip != null) ms = t - [0, 5, 10, 15][l.s.chip] * MIN;
      ms = Math.max(ms, t - 12 * 3600000);
      closeTop();
      model.setFeedStart(Math.min(ms, t));
    },
    discard: function () { openSheet('discard'); },
    discardyes: function () { haptic(); closeTop(); model.cancelFeed(); },
    done: function () { var t = now(); openSheet('ended', { doneAt: t, endAt: t, cue: null, sore: null }); },
    cue: function (el, l) { var c = el.getAttribute('data-c'); l.s.cue = l.s.cue === c ? null : c; haptic(5); rerenderSheet(); },
    sore: function (el, l) { var c = el.getAttribute('data-s'); l.s.sore = l.s.sore === c ? null : c; haptic(5); rerenderSheet(); },
    savefeed: function (el, l) { haptic(); var s = l.s; closeTop(); model.finishFeed(s.endAt, s.cue, s.sore); },
    undo: function () { model.undoLast(); },
    close: function () { closeTop(); },
    scrim: function () { closeTop(); },
    day: function (el) { openSheet('day', { dayStart: +el.getAttribute('data-d') }); },
    addday: function (el, l) { openSheet('add', SHEETS.add.init(l.s.dayStart)); },
    edit: function (el) { var e = findEntry(el.getAttribute('data-id')); if (e) openSheet('edit', SHEETS.edit.init(e)); },
    del: function (el) {
      var row = el.closest('.entry'); haptic();
      if (row) row.classList.add('gone');
      setTimeout(function () { model.remove(el.getAttribute('data-id')); }, 160);
    },
    editdel: function (el, l) { closeTop(); model.remove(l.s.entry.id); },
    editside: function (el, l) { l.s.side = el.getAttribute('data-s'); rerenderSheet(); },
    editkind: function (el, l) { l.s.kind = el.getAttribute('data-k'); rerenderSheet(); },
    editcue: function (el, l) { var c = el.getAttribute('data-c'); l.s.cue = l.s.cue === c ? null : c; rerenderSheet(); },
    mins: function (el, l) {
      var d = +el.getAttribute('data-d');
      var v = l.s.mins + d;
      if (v < 1) return;
      l.s.mins = v; l.s.minsField = String(v);
      rerenderSheet();
    },
    editsave: function (el, l) {
      var s = l.s, e = Object.assign({}, s.entry);
      if (s.start !== s.entry.ts) e.ts = s.start;
      if (e.type === 'feed') { e.side = s.side; e.mins = s.mins; e.end = e.ts + s.mins * MIN; e.cue = s.cue || undefined; }
      else if (e.type === 'sleep') e.end = e.ts + s.mins * MIN;
      else e.kind = s.kind;
      closeTop();
      model.update(e);
    },
    seg: function (el, l) {
      var f = el.getAttribute('data-f'), v = el.getAttribute('data-v');
      l.s[f] = v; haptic(5); rerenderSheet();
    },
    ago: function (el, l) {
      l.s.start = now() - (+el.getAttribute('data-m')) * MIN;
      if (l.s.end < l.s.start) l.s.end = Math.min(l.s.start + 30 * MIN, Math.max(l.s.start, SHEETS.add.latest(l.s)));
      rerenderSheet();
    },
    addsave: function (el, l) {
      var s = l.s, running = s.ongoing && SHEETS.add.canRun(s);
      var st = s.start, en = s.end;
      if (s.kind === 'diaper') { closeTop(); model.add({ id: Core.newID(), type: 'diaper', ts: st, kind: s.nappy, note: '' }); return; }
      if (s.kind === 'feed') {
        if (running) { closeTop(); model.startFeed(st, s.side); return; }
        var m = Math.round((en - st) / MIN);
        if (m < 1) { model.say('Set when she finished'); render(); return; }
        closeTop(); model.add({ id: Core.newID(), type: 'feed', ts: st, end: en, mins: m, side: s.side, note: '' }); return;
      }
      if (running) { closeTop(); model.toggleSleep(st); return; }
      if (en - st < MIN) { model.say('Set when she woke'); render(); return; }
      closeTop(); model.add({ id: Core.newID(), type: 'sleep', ts: st, end: en, note: '' });
    },
    summary: function () { openSheet('summary'); },
    sharesummary: function () {
      var text = summaryText();
      if (navigator.share) navigator.share({ title: 'Kip summary', text: text }).catch(function () { });
      else if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { model.say('Summary copied'); render(); });
    },
    weight: function () { openSheet('weight', { kg: '', day: ymd(now()), invalid: false }); },
    saveweight: function (el, l) {
      var kg = Number(String(l.s.kg || '').replace(',', '.').trim());
      if (!isFinite(kg) || kg < 0.5 || kg > 30 || String(l.s.kg || '').trim() === '') { l.s.invalid = true; rerenderSheet(); return; }
      l.s.invalid = false;
      var p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(l.s.day) || [];
      var noon = new Date(+p[1], +p[2] - 1, +p[3]).getTime() + 12 * 3600000;
      if (!isFinite(noon)) noon = Fmt.dayStart(now()) + 12 * 3600000;
      l.s.kg = '';
      if (document.activeElement) document.activeElement.blur();
      model.addWeight(Math.round(kg * 1000), noon);
    },
    delweight: function (el) { model.removeWeight(el.getAttribute('data-id')); },
    savesettings: function (el, l) {
      var s = l.s, st = Object.assign({}, model.settings);
      st.birth = s.hasBirthday ? s.birthday : '';
      st.minFeeds = Math.max(0, parseInt(s.minFeeds, 10) || 0);
      st.minWet = Math.max(0, parseInt(s.minWet, 10) || 0);
      model.updateSettings(st);
      model.say('Settings saved'); render();
    },
    bringin: function (el, l) { bringIn(l.s.pasted, l); },
    export: function () {
      var text = model.exportBackupText();
      var d = new Date();
      var name = 'kip-backup-' + ymd(d.getTime()) + '.json';
      var blob = new Blob([text], { type: 'application/json' });
      var file = (typeof File !== 'undefined') ? new File([blob], name, { type: 'application/json' }) : null;
      if (file && navigator.canShare && navigator.canShare({ files: [file] }) && /Android|iPhone|iPad/.test(navigator.userAgent)) {
        navigator.share({ files: [file], title: 'Kip backup' }).catch(function () { download(blob, name); });
      } else download(blob, name);
    },
    leavedemo: function () { LS.removeItem('kip.mode'); location.reload(); },
    syncnow: function () { if (sync) { sync.fetchNow(); render(); } else startCloud(); },
    acceptshare: function (el, l) { acceptShare(l.s.shareLink); },
    demo: function () { LS.setItem('kip.mode', 'demo'); location.reload(); },
    gateaccept: function () { acceptShare($('#gate-link').value); },
    gatecontinue: function () { showApp(); render(); }
  };
  function download(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    model.say('Backup saved to Downloads'); render();
  }
  function bringIn(text, l) {
    var n = model.importBackup(text || '');
    if (n == null) model.say('That is not a valid backup');
    else if (n === 0) model.say('Nothing new to bring in');
    else { model.say(n === 1 ? 'Brought in 1 entry' : 'Brought in ' + n + ' entries'); if (l) l.s.pasted = ''; tuneSoon(); }
    render();
  }
  function findEntry(id) { return model.log.find(function (e) { return e.id === id; }); }
  function layerFor(el) {
    var wrap = el.closest('.sheetwrap');
    if (!wrap) return null;
    var id = wrap.getAttribute('data-id');
    return layers.find(function (l) { return l.id === id; }) || null;
  }

  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-a]');
    if (!el) return;
    var a = el.getAttribute('data-a');
    if (!ACT[a]) return;
    ev.preventDefault();
    ACT[a](el, layerFor(el), ev);
  });

  // Inputs keep their sheet's state up to date without redrawing under the finger.
  function onInput(ev) {
    var el = ev.target;
    var k = el.getAttribute && el.getAttribute('data-in');
    if (!k) return;
    var l = layerFor(el);
    var s = l ? l.s : null;
    var commit = ev.type === 'change';
    switch (k) {
      case 'endAt': {
        if (!commit) return;
        var feed = model.timers.feed, earliest = Math.min((feed ? feed.start : s.doneAt) + 60000, s.doneAt);
        var v = atOrBefore(el.value, s.doneAt);
        if (v != null) s.endAt = Math.max(earliest, Math.min(s.doneAt, v));
        el.blur(); rerenderSheet(); return;
      }
      case 'startPick': { var v2 = atOrBefore(el.value, now()); if (v2 != null) { s.picked = v2; if (commit) { s.chip = null; el.blur(); rerenderSheet(); } } return; }
      case 'addStart': {
        if (!commit) return;
        var st = s.isToday ? atOrBefore(el.value, now()) : onDay(el.value, s.dayStart);
        if (st != null) {
          var earliest2 = s.isToday ? now() - 14 * DAY : s.dayStart;
          s.start = Math.max(earliest2, Math.min(st, SHEETS.add.latest(s)));
          if (s.end < s.start) s.end = Math.min(s.start + 30 * MIN, Math.max(s.start, SHEETS.add.latest(s)));
        }
        el.blur(); rerenderSheet(); return;
      }
      case 'addEnd': {
        if (!commit) return;
        var en = atOrAfter(el.value, s.start);
        if (en != null) s.end = Math.max(s.start, Math.min(en, Math.max(s.start, SHEETS.add.latest(s))));
        el.blur(); rerenderSheet(); return;
      }
      case 'ongoing': s.ongoing = el.checked; rerenderSheet(); return;
      case 'editStart': { var x = onDay(el.value, s.entry.ts); if (x != null) s.start = x; if (commit) { el.blur(); rerenderSheet(); } return; }
      case 'mins': {
        var digits = el.value.replace(/\D/g, '').slice(0, 3);
        if (digits !== el.value) el.value = digits;
        s.minsField = digits;
        var n = parseInt(digits, 10);
        if (n > 0) s.mins = n;
        if (commit) { s.minsField = String(s.mins); el.value = s.minsField; }
        return;
      }
      case 'kg': s.kg = el.value; return;
      case 'wday': s.day = el.value; return;
      case 'hasBirthday': s.hasBirthday = el.checked; rerenderSheet(); return;
      case 'birthday': s.birthday = el.value; return;
      case 'minFeeds': s.minFeeds = el.value; return;
      case 'minWet': s.minWet = el.value; return;
      case 'pasted': s.pasted = el.value; return;
      case 'shareLink': s.shareLink = el.value; return;
      case 'file': {
        if (!commit || !el.files || !el.files[0]) return;
        var reader = new FileReader();
        reader.onload = function () { bringIn(String(reader.result), null); };
        reader.onerror = function () { model.say('That is not a valid backup'); render(); };
        reader.readAsText(el.files[0]);
        el.value = '';
        return;
      }
    }
  }
  document.addEventListener('input', onInput);
  document.addEventListener('change', onInput);
  // Leaving the minutes box empty or at 0 puts the last good value back (EditEntrySheet).
  document.addEventListener('focusout', function (ev) {
    var el = ev.target;
    if (el.getAttribute && el.getAttribute('data-in') === 'mins') {
      var l = layerFor(el); if (l) { l.s.minsField = String(l.s.mins); el.value = l.s.minsField; }
    }
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && sheets().length) { ev.preventDefault(); closeTop(); }
    if (ev.key === 'Enter' && ev.target.getAttribute && ev.target.getAttribute('data-in') === 'kg') { ev.preventDefault(); ACT.saveweight(ev.target, layerFor(ev.target)); }
  });

  // ---------------------------------------------------------------- tuning (off the first paint)
  var tuneTimer = null;
  function tuneSoon() {
    clearTimeout(tuneTimer);
    tuneTimer = setTimeout(function () { if (model && model.maybeTune()) { lastScreenHTML = ''; render(); } }, 800);
  }

  // ---------------------------------------------------------------- boot
  function startModel(key, withSync) {
    if (withSync) {
      sync = new SL.KipSync({ db: null, storage: LS, onStatus: function () { render(); } });
    }
    model = new window.KipModel({ storage: LS, key: key, sync: sync });
    if (sync) sync.attach(model);
    model.subscribe(function () { render(); tuneSoon(); });
    lastCelebrate = model.celebrate;
    try { history.replaceState({ kip: 0 }, ''); } catch (e) { }
    showApp();
    render();
    tuneSoon();
    setInterval(tick, 1000);
    setInterval(function () { if (document.visibilityState === 'visible') { lastScreenHTML = ''; render(); } }, 30000);
  }
  function showApp() { $('#gate').hidden = true; $('#app').hidden = false; }
  function showGate(msg, opts) {
    opts = opts || {};
    $('#gate').hidden = false;
    $('#app').hidden = true;
    $('#gate-msg').textContent = msg || '';
    $('#gate-accept').hidden = !opts.accept;
    $('#gate-continue').hidden = !opts.cont;
    $('#gate-kip').innerHTML = kipSVG('awake', false);
  }

  // ----- iCloud (CloudKit JS)
  function loadCloudKit() {
    return new Promise(function (resolve, reject) {
      if (window.CloudKit && window.CloudKit.configure) return resolve(window.CloudKit);
      var done = false;
      function ok() { if (!done && window.CloudKit && window.CloudKit.configure) { done = true; resolve(window.CloudKit); } }
      window.addEventListener('cloudkitloaded', ok);
      var s = document.createElement('script');
      s.src = 'https://cdn.apple-cloudkit.com/ck/2/cloudkit.js';
      s.async = true;
      s.onload = function () { setTimeout(ok, 0); };
      s.onerror = function () { if (!done) { done = true; reject(new Error('Could not load CloudKit')); } };
      document.head.appendChild(s);
      setTimeout(function () { if (!done) { done = true; reject(new Error('CloudKit took too long')); } }, 20000);
    });
  }

  function startCloud() {
    if (!C.API_TOKEN || C.API_TOKEN === 'PASTE_TOKEN_HERE') {
      showGate('The iCloud key is not set yet. Paste the API token into config.js (see README), or try Kip without iCloud.');
      return;
    }
    loadCloudKit().then(function (CloudKit) {
      CloudKit.configure({
        containers: [{
          containerIdentifier: C.CONTAINER,
          apiTokenAuth: {
            apiToken: C.API_TOKEN,
            persist: true,
            signInButton: { id: 'apple-sign-in-button', theme: 'black' },
            signOutButton: { id: 'apple-sign-out-button', theme: 'black' }
          },
          environment: C.ENVIRONMENT
        }]
      });
      var container = CloudKit.getDefaultContainer();
      cloud.container = container;
      return container.setUpAuth().then(function (user) {
        if (user) gotUser(user);
        else waitForSignIn();
      }, function (e) {
        console.warn('Kip: setUpAuth failed', e);
        waitForSignIn();
        $('#gate-msg').textContent = 'iCloud said: ' + ((e && (e.ckErrorCode || e.reason || e.message)) || 'error');
      });
    }).catch(function (e) {
      if (model) { if (sync) sync.setStatus('offline', 'Could not reach iCloud'); return; }
      showGate('Kip could not reach iCloud. Check the connection and try again. (' + (e && (e.ckErrorCode || e.message) || 'error') + ')');
    });
  }
  function waitForSignIn() {
    if (sync) sync.setStatus('signedout', 'Sign in again to keep syncing');
    showGate(model ? 'Sign in again to keep the log in step with her iPhone.' : '', { cont: !!model });
    cloud.waiting = true;
    cloud.container.whenUserSignsIn().then(gotUser).catch(function (e) {
      $('#gate-msg').textContent = 'Sign-in did not finish (' + ((e && (e.ckErrorCode || e.reason || e.message)) || 'error') + '). Try again.';
    });
  }
  // Apple's sign-in window can lose its link back to this page (Chrome cuts window.opener), so the
  // usual hand-back never arrives. Two fallbacks: re-check the saved sign-in whenever this page
  // comes back into focus, and when the sign-in window itself lands here (URL redirect) it signs in,
  // tells this page through localStorage, and closes.
  function recheckSignIn() {
    if (!cloud.container || cloud.user || !cloud.waiting) return;
    Promise.resolve(cloud.container.setUpAuth()).then(function (user) {
      if (user && !cloud.user) gotUser(user);
    }).catch(function (e) { console.warn('Kip: sign-in recheck failed', e); });
  }
  window.addEventListener('focus', recheckSignIn);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') recheckSignIn(); });
  window.addEventListener('storage', function (ev) { if (ev.key === 'kip.signedInAt') recheckSignIn(); });
  var cameWithToken = /[?&#]ckWebAuthToken=/.test(location.href);
  function gotUser(user) {
    if (cloud.user) return;
    cloud.user = user;
    cloud.waiting = false;
    if (cameWithToken) {
      cameWithToken = false;
      try { LS.setItem('kip.signedInAt', String(Date.now())); } catch (e) { }
      try { history.replaceState(null, '', location.pathname); } catch (e) { }
      // This is Apple's sign-in window landing back on Kip: hand over to the main window and close.
      try { if (window.opener || window.name || history.length <= 3) window.close(); } catch (e) { }
    }
    var name = user.userRecordName;
    var prev = LS.getItem('kip.cloud.user');
    LS.setItem('kip.mode', 'cloud');
    mode = 'cloud';
    if (!model) startModel('kip.cloud.v1', true);
    if (prev && prev !== name) {
      // A different Apple ID: start the cache again from that account's shared log.
      sync.resetState(false);
      model.resetData();
    }
    LS.setItem('kip.cloud.user', name);
    showApp();
    sync.db = new SL.CloudKitDB(cloud.container.sharedCloudDatabase);
    sync.fetchNow();
    cloud.container.whenUserSignsOut().then(function () {
      cloud.user = null;
      if (sync) { sync.db = null; sync.setStatus('signedout', 'Signed out of iCloud'); }
      waitForSignIn();
    }).catch(function () { });
    render();
  }
  function acceptShare(link) {
    var m = /\/share\/([A-Za-z0-9_\-]+)/.exec(link || '');
    if (!m || !cloud.container) { if (model) { model.say('Paste the whole invitation link'); render(); } else $('#gate-msg').textContent = 'Paste the whole invitation link.'; return; }
    Promise.resolve(cloud.container.acceptShares([m[1]])).then(function (r) {
      if (r && r.hasErrors) throw r.errors[0];
      if (sync) { sync.st.zone = null; sync.fetchNow(); }
      if (model) { model.say('You are now sharing one log'); render(); }
    }).catch(function (e) {
      var msg = 'Kip could not open that invitation (' + ((e && (e.ckErrorCode || e.reason || e.message)) || 'error') + ')';
      if (model) { model.say(msg); render(); } else $('#gate-msg').textContent = msg;
    });
  }

  // Pull on load, when the app comes back, on focus, and every 30 s while visible.
  function pullNow() { if (sync && sync.db) sync.fetchNow(); }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') { pullNow(); lastScreenHTML = ''; render(); tick(); } });
  window.addEventListener('focus', pullNow);
  window.addEventListener('online', pullNow);
  setInterval(function () { if (document.visibilityState === 'visible') pullNow(); }, 30000);

  function boot() {
    $('#gate-kip').innerHTML = kipSVG('awake', false);
    if (mode === 'demo') { startModel('kip.demo.v1', false); return; }
    if (mode === 'cloud' && LS.getItem('kip.cloud.v1')) {
      // Open straight from the cached log (works offline); iCloud catches up in the background.
      startModel('kip.cloud.v1', true);
      startCloud();
      return;
    }
    showGate('');
    startCloud();
  }

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(function () { });
  }

  // For tests and debugging.
  window.Kip = { get model() { return model; }, get sync() { return sync; }, open: openSheet, push: push, render: render, layers: layers, _setTimeoutRender: function () { lastScreenHTML = ''; render(); } };
  boot();
})();
