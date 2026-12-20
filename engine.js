/* Kip engine: a line-for-line port of Core/Engine.swift, Core/Format.swift, Core/Prior.swift and Core/Backup.swift.
   Times are Unix milliseconds. The Swift files are the source of truth; keep this file in step with them. */
(function (root) {
  'use strict';

  var MIN = 60000;
  var DAY = 86400000;

  // ---------- Prior.swift ----------
  var Prior = {
    bands: [0, 14, 28, 60, 120],
    weight: 8,
    q: [
      [[30, 54, 137, 174, 202, 219, 233, 255, 271, 285], [54, 60, 67, 75, 87, 135, 146, 154, 188, 243], [37, 41, 50, 56, 67, 69, 75, 81, 131, 177], [31, 34, 42, 50, 67, 104, 168, 251, 341, 575]],
      [[44, 66, 76, 101, 150, 166, 190, 208, 210, 241], [35, 44, 57, 76, 80, 89, 97, 154, 182, 193], [31, 41, 44, 52, 83, 102, 117, 129, 153, 181], [32, 41, 50, 104, 159, 180, 213, 230, 271, 353]],
      [[77, 108, 134, 158, 164, 169, 189, 200, 205, 236], [33, 39, 50, 60, 64, 76, 91, 103, 130, 221], [33, 40, 49, 60, 68, 81, 95, 106, 148, 212], [36, 55, 63, 69, 113, 237, 272, 288, 341, 404]],
      [[38, 88, 114, 128, 141, 166, 178, 195, 224, 251], [34, 41, 50, 63, 88, 99, 110, 121, 140, 189], [35, 49, 66, 80, 90, 105, 118, 130, 153, 201], [38, 55, 81, 106, 326, 445, 503, 548, 573, 614]],
      [[36, 44, 63, 97, 133, 157, 205, 243, 308, 426], [38, 50, 60, 73, 87, 101, 117, 138, 173, 254], [35, 47, 58, 71, 85, 98, 118, 142, 176, 259], [34, 47, 59, 78, 112, 305, 444, 510, 552, 608]]
    ]
  };

  // ---------- Format.swift ----------
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  var Fmt = {
    /** "45 min", "1 h 05", "12 h" */
    dur: function (minutes) {
      var m = Math.round(Math.max(0, minutes));
      if (!isFinite(m)) m = 0;
      if (m < 60) return m + ' min';
      var h = Math.floor(m / 60);
      if (h >= 10) return h + ' h';
      return h + ' h ' + pad2(m % 60);
    },
    /** "0:07", "12:34", "1:02:03" */
    stopwatch: function (ms) {
      var s = Math.floor(Math.max(0, ms / 1000));
      var h = Math.floor(s / 3600);
      if (h > 0) return h + ':' + pad2(Math.floor((s % 3600) / 60)) + ':' + pad2(s % 60);
      return Math.floor(s / 60) + ':' + pad2(s % 60);
    },
    /** "4:07 pm", or "4:07" when ampm is false */
    clock: function (ms, ampm) {
      var d = new Date(ms);
      var h = d.getHours(), m = d.getMinutes();
      var h12 = h % 12 === 0 ? 12 : h % 12;
      var base = h12 + ':' + pad2(m);
      return ampm === false ? base : base + (h < 12 ? ' am' : ' pm');
    },
    dayStart: function (ms) {
      var d = new Date(ms);
      d.setHours(0, 0, 0, 0);
      return d.getTime();
    },
    nowMs: function () { return Date.now(); }
  };

  // ---------- Engine.swift ----------
  var hourCache = new Map();
  function hourOf(t) {
    var v = hourCache.get(t);
    if (v === undefined) {
      if (hourCache.size > 50000) hourCache.clear();
      var d = new Date(t);
      v = d.getHours() + d.getMinutes() / 60;
      hourCache.set(t, v);
    }
    return v;
  }

  function median(a) {
    if (!a || !a.length) return null;
    var s = a.slice().sort(function (x, y) { return x - y; });
    return s[Math.floor(s.length / 2)];
  }

  function sortedByTs(list) {
    // Array.prototype.sort is stable, matching the Swift (ts, original offset) ordering.
    return list.slice().sort(function (a, b) { return a.ts - b.ts; });
  }

  function feeds(log) { return sortedByTs(log.filter(function (e) { return e.type === 'feed'; })); }

  function feedEnd(e) {
    if (e.end != null && e.end !== 0) return e.end;
    return e.ts + (e.mins || 0) * MIN;
  }

  function sessions(log) {
    var out = [];
    var F = feeds(log);
    for (var i = 0; i < F.length; i++) {
      var e = F[i];
      var s = e.ts, en = feedEnd(e);
      var last = out.length ? out[out.length - 1] : null;
      if (last && s - last.end < 30 * MIN) {
        last.end = Math.max(last.end, en);
        last.dur += (en - s) / MIN;
        last.side = e.side || '';
        if (e.cue) last.cue = e.cue;
      } else {
        out.push({ start: s, end: en, dur: (en - s) / MIN, side: e.side || '', cue: e.cue || '' });
      }
    }
    return out;
  }

  function sleeps(log) {
    return sortedByTs(log.filter(function (e) {
      return e.type === 'sleep' && e.end != null && e.end !== 0 && e.end > e.ts;
    }));
  }

  function nappies(log) { return sortedByTs(log.filter(function (e) { return e.type === 'diaper'; })); }

  function nextSide(log) {
    var F = feeds(log);
    var l = F[F.length - 1];
    if (l && l.side === 'Left') return 'Right';
    return 'Left';
  }

  function birthMs(s) {
    if (!s) return null;
    var parts = String(s).split('-');
    if (parts.length !== 3) return null;
    var y = parseInt(parts[0], 10), m = parseInt(parts[1], 10), d = parseInt(parts[2], 10);
    if (!/^\d+$/.test(parts[0]) || !/^\d+$/.test(parts[1]) || !/^\d+$/.test(parts[2])) return null;
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    var date = new Date(y, m - 1, d, 0, 0, 0, 0);
    if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
    return date.getTime();
  }

  function babyAge(t, log, settings) {
    var b = birthMs(settings && settings.birth);
    if (b != null) return (t - b) / DAY;
    var first = t;
    if (log.length) {
      first = log[0].ts;
      for (var i = 0; i < log.length; i++) if (log[i].ts < first) first = log[i].ts;
    }
    return (t - first) / DAY + 1.5;
  }

  function priorQ(t, log, settings) {
    var age = babyAge(t, log, settings);
    var bi = 0;
    for (var i = 0; i < Prior.bands.length; i++) if (age >= Prior.bands[i]) bi = i;
    var block = Math.floor(hourOf(t) / 6) % 4;
    return Prior.q[bi][block];
  }

  var STANDARD = { hl: 10, tod: 9, len: 0.72, pw: 8, c: 1 };

  function log1(x) { return Math.log(x + 1); }

  function forecast(S, n, now, log, settings, params) {
    params = params || STANDARD;
    var L = S[n - 1];
    var el = Math.max(0, (now - L.end) / MIN);
    var hL = hourOf(L.end);
    var lnL = log1(L.dur);
    var items = [];
    for (var j = 0; j < n - 1; j++) {
      var g = (S[j + 1].start - S[j].end) / MIN;
      if (g > 720 || g <= 0) continue;
      var age = (L.end - S[j].end) / DAY;
      var dh = Math.abs(hourOf(S[j].end) - hL);
      if (dh > 12) dh = 24 - dh;
      var dd = log1(S[j].dur) - lnL;
      var w1 = Math.pow(0.5, age / params.hl);
      var w2 = Math.exp(-(dh * dh) / params.tod);
      var w3 = Math.exp(-(dd * dd) / params.len);
      items.push({ v: g, w: w1 * w2 * w3 });
    }
    var pq = priorQ(L.end, log, settings);
    for (var k = 0; k < pq.length; k++) items.push({ v: pq[k], w: params.pw / 10 });
    var rem = [];
    for (var x = 0; x < items.length; x++) if (items[x].v > el) rem.push({ v: items[x].v - el, w: items[x].w });
    rem.sort(function (a, b) { return a.v - b.v; });
    var tot = 0;
    for (var r = 0; r < rem.length; r++) tot += rem[r].w;
    if (!rem.length || tot <= 0) {
      return { overdue: true, el: el, q10: 0, q25: 0, q50: 0, q75: 0, q90: 0, p60: 0 };
    }
    function Q(p) {
      var c = 0;
      for (var i = 0; i < rem.length; i++) {
        c += rem[i].w;
        if (c >= p * tot) return rem[i].v;
      }
      return rem[rem.length - 1].v;
    }
    var p60 = 0;
    for (var z = 0; z < rem.length; z++) if (rem[z].v <= 60) p60 += rem[z].w;
    var res = { overdue: false, el: el, q10: Q(0.1), q25: Q(0.25), q50: Q(0.5), q75: Q(0.75), q90: Q(0.9), p60: p60 / tot };
    var c = params.c === 0 ? 1 : params.c;
    if (c !== 1) {
      res.q10 = Math.max(0, res.q50 + c * (res.q10 - res.q50));
      res.q25 = Math.max(0, res.q50 + c * (res.q25 - res.q50));
      res.q75 = Math.max(0, res.q50 + c * (res.q75 - res.q50));
      res.q90 = Math.max(0, res.q50 + c * (res.q90 - res.q50));
    }
    return res;
  }

  function accuracy(S, log, settings, params) {
    var errs = [], hit = 0, n = S.length;
    for (var i = Math.max(8, n - 121); i < n - 1; i++) {
      var g = (S[i + 1].start - S[i].end) / MIN;
      if (g > 720 || g <= 0) continue;
      var f = forecast(S, i + 1, S[i].end, log, settings, params);
      if (f.overdue) continue;
      errs.push(Math.abs(f.q50 - g));
      if (g >= f.q10 && g <= f.q90) hit++;
    }
    if (errs.length >= 10) {
      var m = median(errs);
      if (m != null) return { miss: m, cov: hit / errs.length, n: errs.length };
    }
    return null;
  }

  function replay(S, params, from, log, settings) {
    var loss = 0, k = 0, sc = [];
    var levels = [0.1, 0.25, 0.5, 0.75, 0.9];
    for (var i = from; i < S.length - 1; i++) {
      var g = (S[i + 1].start - S[i].end) / MIN;
      if (g > 720 || g <= 0) continue;
      var p = { hl: params.hl, tod: params.tod, len: params.len, pw: params.pw, c: 1 };
      var f = forecast(S, i + 1, S[i].end, log, settings, p);
      if (f.overdue) continue;
      var points = [f.q10, f.q25, f.q50, f.q75, f.q90];
      for (var z = 0; z < 5; z++) {
        var d = g - points[z];
        var pin = d >= 0 ? levels[z] * d : (levels[z] - 1) * d;
        loss += pin / 5;
      }
      k++;
      if (g < f.q50) sc.push((f.q50 - g) / Math.max(1, f.q50 - f.q10));
      else sc.push((g - f.q50) / Math.max(1, f.q90 - f.q50));
    }
    return { loss: k > 0 ? loss / k : Infinity, n: k, sc: sc };
  }

  /** null when fewer than 30 feeds can be replayed. */
  function tune(S, log, settings) {
    var from = Math.max(8, S.length - 121);
    var std = STANDARD;
    var base = replay(S, std, from, log, settings);
    if (base.n < 30) return null;
    var best = { hl: std.hl, tod: std.tod, len: std.len, pw: std.pw, c: std.c };
    var bl = base.loss, bs = base.sc;
    var names = ['hl', 'tod', 'len', 'pw'];
    var values = [[5, 20], [4.5, 18], [0.36, 1.44], [4, 16]];
    for (var di = 0; di < names.length; di++) {
      for (var vi = 0; vi < values[di].length; vi++) {
        var p = { hl: best.hl, tod: best.tod, len: best.len, pw: best.pw, c: 1 };
        p[names[di]] = values[di][vi];
        var r = replay(S, p, from, log, settings);
        if (r.loss < bl) { bl = r.loss; best = p; bs = r.sc; }
      }
    }
    if (bl > base.loss * 0.98) {
      best = { hl: std.hl, tod: std.tod, len: std.len, pw: std.pw, c: std.c };
      bl = base.loss; bs = base.sc;
    }
    var s = bs.slice().sort(function (a, b) { return a - b; });
    var c = 1;
    if (base.n >= 60 && s.length) {
      var idx = Math.min(s.length - 1, Math.max(0, Math.ceil(0.8 * s.length) - 1));
      var raw = Math.min(2, Math.max(0.8, s[idx]));
      c = Math.floor(raw * 100 + 0.5) / 100;
    }
    best.c = c;
    return { params: best, n: base.n, loss0: base.loss, loss1: bl };
  }

  function usual(log) {
    var S = sessions(log);
    var g = [], i;
    for (i = 0; i < S.length - 1; i++) {
      var x = (S[i + 1].start - S[i].end) / MIN;
      if (x > 0 && x <= 720) g.push(x);
    }
    var sl = sleeps(log), aw = [], nap = [];
    for (i = 0; i < sl.length; i++) {
      nap.push(((sl[i].end || 0) - sl[i].ts) / MIN);
      if (i < sl.length - 1) {
        var a = (sl[i + 1].ts - (sl[i].end || 0)) / MIN;
        if (a > 5 && a < 360) aw.push(a);
      }
    }
    var d = nappies(log), dg = [];
    for (i = 0; i < d.length - 1; i++) {
      var y = (d[i + 1].ts - d[i].ts) / MIN;
      if (y > 10 && y < 720) dg.push(y);
    }
    return {
      gap: g.length >= 5 ? median(g) : null,
      awake: aw.length >= 5 ? (median(aw) || 60) : 60,
      nap: nap.length >= 5 ? (median(nap) || 60) : 60,
      nappy: dg.length >= 5 ? (median(dg) || 180) : 180
    };
  }

  function clusters(S) {
    var tot = [0, 0, 0, 0, 0, 0, 0, 0], hit = [0, 0, 0, 0, 0, 0, 0, 0];
    for (var i = 0; i < S.length - 1; i++) {
      var g = (S[i + 1].start - S[i].end) / MIN;
      if (g > 0 && g <= 720) {
        var b = Math.floor(hourOf(S[i].end) / 3) % 8;
        tot[b]++;
        if (g < 60) hit[b]++;
      }
    }
    var out = [];
    for (var k = 0; k < 8; k++) out.push({ total: tot[k], hits: hit[k], share: tot[k] >= 3 ? hit[k] / tot[k] : null });
    return out;
  }

  /** Per-day totals, newest first; element 0 is today so far. */
  function daySummaries(log, now, days) {
    var S = sessions(log), N = nappies(log), L = sleeps(log);
    var today = Fmt.dayStart(now);
    var out = [];
    for (var i = 0; i < days; i++) {
      var d0 = Fmt.dayStart(today - i * DAY + DAY / 2);
      var d1 = Fmt.dayStart(d0 + DAY * 1.5);
      var feedCount = 0, feedMins = 0, wet = 0, poo = 0, sleepMins = 0, longest = 0;
      S.forEach(function (s) { if (s.start >= d0 && s.start < d1) { feedCount++; feedMins += s.dur; } });
      N.forEach(function (n) {
        if (n.ts >= d0 && n.ts < d1) {
          if (n.kind !== 'Poo') wet++;
          if (n.kind !== 'Wee') poo++;
        }
      });
      var clipEnd = Math.min(d1, now);
      L.forEach(function (e) {
        var en = e.end != null ? e.end : e.ts;
        var lo = Math.max(e.ts, d0), hi = Math.min(en, clipEnd);
        if (hi > lo) sleepMins += (hi - lo) / MIN;
        if (en >= d0 && en < d1) {
          var len = (en - e.ts) / MIN;
          if (len > longest) longest = len;
        }
      });
      out.push({ dayStart: d0, feeds: feedCount, feedMins: feedMins, wet: wet, poo: poo, sleepMins: sleepMins, longestSleepMins: longest });
    }
    return out;
  }

  function cueGaps(S) {
    var by = { asleep: [], settled: [], hungry: [] };
    for (var i = 0; i < S.length - 1; i++) {
      var c = S[i].cue;
      if (by[c]) {
        var gg = (S[i + 1].start - S[i].end) / MIN;
        if (gg > 0 && gg <= 720) by[c].push(gg);
      }
    }
    return by;
  }

  // ---------- Models.swift: Entry ids and canonical JSON (Swift Codable key order, nil keys left out) ----------
  function newID() {
    return Date.now().toString(36) + Math.floor(Math.random() * 1679616).toString(36);
  }

  var ENTRY_KEYS = ['id', 'type', 'ts', 'end', 'mins', 'side', 'kind', 'cue', 'sore', 'note'];

  /** A clean Entry object in Swift's key order, with absent (nil) keys left out. */
  function cleanEntry(e) {
    var o = {};
    for (var i = 0; i < ENTRY_KEYS.length; i++) {
      var k = ENTRY_KEYS[i];
      if (e[k] !== undefined && e[k] !== null) o[k] = e[k];
    }
    return o;
  }

  function cleanWeight(w) { return { id: w.id, ts: w.ts, grams: w.grams }; }

  function cleanTimers(t) {
    var o = {};
    if (t && t.feed) {
      o.feed = {
        start: t.feed.start,
        segs: (t.feed.segs || []).map(function (s) {
          var g = { side: s.side, start: s.start };
          if (s.end !== undefined && s.end !== null) g.end = s.end;
          return g;
        })
      };
    }
    if (t && t.sleep) o.sleep = { start: t.sleep.start };
    return o;
  }

  /** Same rule Swift's synthesized Decodable applies: id, type and ts must be present and of the right kind. */
  function decodeEntry(o) {
    if (!o || typeof o !== 'object') return null;
    if (typeof o.id !== 'string' || typeof o.ts !== 'number') return null;
    if (o.type !== 'feed' && o.type !== 'sleep' && o.type !== 'diaper') return null;
    var num = ['end', 'mins'], str = ['side', 'kind', 'cue', 'sore', 'note'];
    for (var i = 0; i < num.length; i++) if (o[num[i]] != null && typeof o[num[i]] !== 'number') return null;
    for (var j = 0; j < str.length; j++) if (o[str[j]] != null && typeof o[str[j]] !== 'string') return null;
    return cleanEntry(o);
  }

  function decodeWeight(o) {
    if (!o || typeof o.id !== 'string' || typeof o.ts !== 'number' || typeof o.grams !== 'number') return null;
    return cleanWeight(o);
  }

  function decodeTimers(o) {
    if (!o || typeof o !== 'object') return null;
    var t = {};
    if (o.feed) {
      if (typeof o.feed.start !== 'number' || !Array.isArray(o.feed.segs)) return null;
      for (var i = 0; i < o.feed.segs.length; i++) {
        var s = o.feed.segs[i];
        if (!s || typeof s.side !== 'string' || typeof s.start !== 'number') return null;
      }
      t.feed = o.feed;
    }
    if (o.sleep) {
      if (typeof o.sleep.start !== 'number') return null;
      t.sleep = o.sleep;
    }
    return cleanTimers(t);
  }

  // ---------- Backup.swift ----------
  function bNumber(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v === 'string' && v.trim() !== '') { var d = Number(v.trim()); return isFinite(d) ? d : null; }
    return null;
  }
  function bId(v) {
    if (typeof v === 'string') return v.length ? v : null;
    if (typeof v === 'number') {
      if (v === 0 || !isFinite(v)) return null;
      if (v === Math.round(v) && Math.abs(v) < 9e15) return String(v);
      return String(v);
    }
    return null;
  }
  function bNote(v) {
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return String(v);
    return '';
  }

  var Backup = {
    /** Returns new entries (ids not already present), or null when the text is not a backup. */
    parse: function (text, existingIDs) {
      var json;
      try { json = JSON.parse(text); } catch (e) { return null; }
      var items = null;
      if (Array.isArray(json)) items = json;
      else if (json && typeof json === 'object' && Array.isArray(json.log)) items = json.log;
      if (!items) return null;
      var seen = new Set(existingIDs || []);
      var out = [];
      items.forEach(function (d) {
        if (!d || typeof d !== 'object') return;
        var id = bId(d.id);
        if (!id) return;
        var ts = bNumber(d.ts);
        if (ts == null || ts === 0) return;
        if (seen.has(id)) return;
        var note = bNote(d.note).slice(0, 300);
        var e = null;
        if (d.type === 'feed') {
          var side = (d.side === 'Right' || d.side === 'Both') ? d.side : 'Left';
          var m = bNumber(d.mins);
          e = { id: id, type: 'feed', ts: ts, mins: m == null ? 0 : m, side: side, note: note };
          var end = bNumber(d.end);
          if (end != null && end > ts) e.end = end;
          if (['asleep', 'settled', 'hungry'].indexOf(d.cue) >= 0) e.cue = d.cue;
          if (d.sore === 'Left' || d.sore === 'Right') e.sore = d.sore;
        } else if (d.type === 'sleep') {
          var en = bNumber(d.end);
          if (en != null && en > ts) e = { id: id, type: 'sleep', ts: ts, end: en, note: note };
        } else if (d.type === 'diaper') {
          var kind = (d.kind === 'Poo' || d.kind === 'Both') ? d.kind : 'Wee';
          e = { id: id, type: 'diaper', ts: ts, kind: kind, note: note };
        }
        if (e) { seen.add(id); out.push(cleanEntry(e)); }
      });
      return out;
    },
    parseWeights: function (text, existingIDs) {
      var json;
      try { json = JSON.parse(text); } catch (e) { return []; }
      if (!json || Array.isArray(json) || !Array.isArray(json.weights)) return [];
      var seen = new Set(existingIDs || []);
      var out = [];
      json.weights.forEach(function (d) {
        if (!d || typeof d !== 'object') return;
        var id = bId(d.id);
        if (!id) return;
        var ts = bNumber(d.ts);
        if (ts == null || ts === 0) return;
        var g = bNumber(d.grams);
        if (g == null || g < 500 || g > 30000) return;
        if (seen.has(id)) return;
        seen.add(id);
        out.push({ id: id, ts: ts, grams: g });
      });
      return out;
    },
    /** Same envelope as Backup.export in Swift (sorted keys, pretty printed). */
    exportText: function (log, weights, now) {
      function sortKeys(v) {
        if (Array.isArray(v)) return v.map(sortKeys);
        if (v && typeof v === 'object') {
          var o = {};
          Object.keys(v).sort().forEach(function (k) { o[k] = sortKeys(v[k]); });
          return o;
        }
        return v;
      }
      var env = { app: 'baby-log', version: 1, exportedAt: new Date(now).toISOString(), log: log.map(cleanEntry) };
      if (weights && weights.length) env.weights = weights.map(cleanWeight);
      return JSON.stringify(sortKeys(env), null, 2);
    }
  };

  var Engine = {
    MIN: MIN, DAY: DAY, Prior: Prior, STANDARD: STANDARD,
    hourOf: hourOf, median: median, feeds: feeds, feedEnd: feedEnd, sessions: sessions, sleeps: sleeps,
    nappies: nappies, nextSide: nextSide, babyAge: babyAge, birthMs: birthMs, priorQ: priorQ,
    forecast: forecast, accuracy: accuracy, tune: tune, usual: usual, clusters: clusters,
    daySummaries: daySummaries, cueGaps: cueGaps
  };

  var api = {
    Engine: Engine, Fmt: Fmt, Backup: Backup, newID: newID,
    cleanEntry: cleanEntry, cleanWeight: cleanWeight, cleanTimers: cleanTimers,
    decodeEntry: decodeEntry, decodeWeight: decodeWeight, decodeTimers: decodeTimers
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KipCore = api;
})(typeof self !== 'undefined' ? self : this);
