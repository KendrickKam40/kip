/* Kip model: a port of App/AppModel.swift (the write actions, undo, insight, flags, applyRemote).
   The UI reads `model.data` and calls the action methods; `onChange` is called after every change. */
(function (root) {
  'use strict';
  var Core = (typeof module !== 'undefined' && module.exports) ? require('./engine.js') : root.KipCore;
  var Engine = Core.Engine, Fmt = Core.Fmt, Backup = Core.Backup;
  var MIN = Engine.MIN, DAY = Engine.DAY;

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function emptyData() {
    return { log: [], timers: {}, settings: { birth: '', minFeeds: 0, minWet: 0 }, weights: [] };
  }
  function entry(fields) { return Core.cleanEntry(Object.assign({ id: Core.newID() }, fields)); }
  function sameJSON(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  /**
   * @param {object} opts
   *   storage: localStorage-like (getItem/setItem/removeItem)
   *   key: storage key for the log ("kip.cloud.v1" or "kip.demo.v1")
   *   sync: optional object with localChanged(old, new) and fetchNow()
   *   now: optional clock function (tests)
   */
  function KipModel(opts) {
    this.storage = opts.storage;
    this.key = opts.key;
    this.sync = opts.sync || null;
    this.now = opts.now || function () { return Date.now(); };
    this.listeners = [];
    this.toast = null;        // {text, id}
    this.canUndo = false;
    this.celebrate = 0;
    this.undoSnapshot = null;
    this.tuned = null;
    this.tuneSavedAt = 0;
    this.tuneSessions = 0;
    this.data = this.load();
    this.lastSynced = clone(this.data);
    this.loadTune();
  }

  KipModel.prototype = {
    // ---------- storage ----------
    load: function () {
      var d = emptyData();
      try {
        var raw = this.storage.getItem(this.key);
        if (raw) {
          var j = JSON.parse(raw);
          d.log = Array.isArray(j.log) ? j.log.map(Core.decodeEntry).filter(Boolean) : [];
          d.timers = Core.decodeTimers(j.timers || {}) || {};
          d.weights = Array.isArray(j.weights) ? j.weights.map(Core.decodeWeight).filter(Boolean) : [];
        }
        var s = this.storage.getItem('kip.settings.v1');
        if (s) d.settings = Object.assign(d.settings, JSON.parse(s));
      } catch (e) { /* start empty */ }
      return d;
    },
    saveToDisk: function () {
      try {
        this.storage.setItem(this.key, JSON.stringify({ log: this.data.log, timers: this.data.timers, weights: this.data.weights }));
        this.storage.setItem('kip.settings.v1', JSON.stringify(this.data.settings));
      } catch (e) { /* storage full: keep going in memory */ }
    },
    subscribe: function (fn) { this.listeners.push(fn); },
    changed: function () { for (var i = 0; i < this.listeners.length; i++) this.listeners[i](this); },
    say: function (text) { this.toast = text ? { text: text, id: Math.random() } : null; },

    /** Saves a change made here and hands it to iCloud sync. */
    persist: function () {
      if (this.sync) this.sync.localChanged(this.lastSynced, this.data);
      this.lastSynced = clone(this.data);
      this.saveToDisk();
      this.changed();
    },

    // ---------- tuning (AppModel.maybeTune) ----------
    loadTune: function () {
      try {
        var raw = this.storage.getItem(this.key + '.tune');
        if (raw) {
          var s = JSON.parse(raw);
          if (s && s.result && s.result.params) { this.tuned = s.result; this.tuneSavedAt = s.at; this.tuneSessions = s.sessions; }
        }
      } catch (e) { }
    },
    maybeTune: function () {
      var count = Engine.sessions(this.data.log).length;
      if (this.tuned) {
        if (this.now() - this.tuneSavedAt < DAY && Math.abs(count - this.tuneSessions) < 10) return false;
      } else if (count < 38) return false;
      var S = Engine.sessions(this.data.log);
      var result = Engine.tune(S, this.data.log, this.data.settings);
      this.tuned = result;
      this.tuneSavedAt = this.now();
      this.tuneSessions = S.length;
      try {
        if (result) this.storage.setItem(this.key + '.tune', JSON.stringify({ result: result, at: this.tuneSavedAt, sessions: S.length }));
        else this.storage.removeItem(this.key + '.tune');
      } catch (e) { }
      return true;
    },
    params: function () { return (this.tuned && this.tuned.params) || Engine.STANDARD; },

    // ---------- read ----------
    get log() { return this.data.log; },
    get timers() { return this.data.timers; },
    get settings() { return this.data.settings; },
    get isFeeding() { return !!this.data.timers.feed; },
    get isAsleep() { return !!this.data.timers.sleep; },
    sessions: function () { return Engine.sessions(this.data.log); },
    nextSide: function () { return Engine.nextSide(this.data.log); },
    usual: function () { return Engine.usual(this.data.log); },
    accuracy: function () { return Engine.accuracy(this.sessions(), this.data.log, this.data.settings, this.params()); },
    clusters: function () { return Engine.clusters(this.sessions()); },
    cueGaps: function () { return Engine.cueGaps(this.sessions()); },
    cuedCount: function () { return this.sessions().filter(function (s) { return !!s.cue; }).length; },
    forecast: function (now) {
      var S = this.sessions();
      if (!S.length) return null;
      return Engine.forecast(S, S.length, now, this.data.log, this.data.settings, this.params());
    },
    usualGap: function (now) {
      var g = Engine.usual(this.data.log).gap;
      if (g != null) return g;
      return Engine.median(Engine.priorQ(now, this.data.log, this.data.settings)) || 120;
    },
    lastWake: function () {
      var s = Engine.sleeps(this.data.log);
      return s.length ? s[s.length - 1].end : null;
    },
    flagText: function (now) {
      var log = this.data.log;
      var first = now;
      for (var i = 0; i < log.length; i++) if (log[i].ts < first) first = log[i].ts;
      if (!log.length) first = now;
      if (now - first < DAY) return null;
      var cutoff = now - DAY;
      var feedCount = this.sessions().filter(function (s) { return s.start > cutoff; }).length;
      var wet = Engine.nappies(log).filter(function (e) { return e.ts > cutoff && e.kind !== 'Poo'; }).length;
      var parts = [];
      var st = this.data.settings;
      if (st.minFeeds > 0 && feedCount < st.minFeeds) parts.push(feedCount + ' feeds');
      if (st.minWet > 0 && wet < st.minWet) parts.push(wet + ' wet nappies');
      if (!parts.length) return null;
      return parts.join(' and ') + ' in 24 h, below your minimum';
    },
    get weights() {
      return (this.data.weights || []).slice().sort(function (a, b) { return a.ts - b.ts; });
    },
    daySummaries: function (days) { return Engine.daySummaries(this.data.log, this.now(), days || 7); },
    entriesOnDay: function (dayStart) {
      var next = Fmt.dayStart(dayStart + DAY * 1.5);
      return this.data.log.filter(function (e) { return e.ts >= dayStart && e.ts < next; })
        .sort(function (a, b) { return b.ts - a.ts; });
    },
    sideMinutes: function (side, now) {
      var feed = this.data.timers.feed;
      if (!feed) return 0;
      var total = 0;
      feed.segs.forEach(function (s) { if (s.side === side) total += ((s.end != null ? s.end : now) - s.start) / MIN; });
      return total;
    },
    sideCounts48h: function (now) {
      var cutoff = now - 2 * DAY, left = 0, right = 0;
      Engine.feeds(this.data.log).forEach(function (e) {
        if (e.ts > cutoff) { if (e.side === 'Left') left++; if (e.side === 'Right') right++; }
      });
      return { left: left, right: right };
    },
    /** One pattern note for Kip's speech bubble, or null. */
    insight: function (now) {
      var s = this.sessions();
      if (s.length < 10 || this.data.timers.feed) return null;
      var last = s[s.length - 1];
      var block = Math.floor(Engine.hourOf(now) / 3) % 8;
      var cl = Engine.clusters(s);
      var cb = cl[block];
      if (cb && cb.total >= 3 && cb.share != null && cb.share >= 0.4 && (now - last.end) / MIN < 90) {
        return { short: 'Cluster time!', long: 'Feeds often bunch up around now' };
      }
      var lastBlock = Math.floor(Engine.hourOf(last.end) / 3) % 8;
      var gaps = [];
      for (var i = 0; i < s.length - 1; i++) {
        var g = (s[i + 1].start - s[i].end) / MIN;
        if (g > 0 && g <= 720 && Math.floor(Engine.hourOf(s[i].end) / 3) % 8 === lastBlock) gaps.push(g);
      }
      var med = Engine.median(gaps);
      if (gaps.length >= 3 && med != null && med >= 180) {
        var ok = true;
        var ug = Engine.usual(this.data.log).gap;
        if (ug != null) ok = med >= 1.4 * ug;
        if (ok) return { short: 'Long stretch?', long: 'Around now she usually goes about ' + Fmt.dur(med) };
      }
      var sc = this.sideCounts48h(now);
      var total = sc.left + sc.right;
      if (total >= 8) {
        var big = Math.max(sc.left, sc.right);
        if (big >= 0.65 * total) {
          var name = sc.right >= sc.left ? 'right' : 'left';
          return { short: 'More ' + name + ' lately', long: big + ' of ' + total + ' feeds in the last two days were on the ' + name };
        }
      }
      return null;
    },

    // ---------- write ----------
    addWeight: function (grams, ts) {
      var list = (this.data.weights || []).slice();
      list.push({ id: Core.newID(), ts: ts, grams: grams });
      this.data.weights = list;
      this.say('Weight saved');
      this.persist();
    },
    removeWeight: function (id) {
      this.data.weights = (this.data.weights || []).filter(function (w) { return w.id !== id; });
      this.persist();
    },
    startFeed: function (start, chosenSide) {
      if (this.data.timers.feed) return;
      var now = start != null ? start : this.now();
      var side = chosenSide || Engine.nextSide(this.data.log);
      var sl = this.data.timers.sleep;
      if (sl && sl.start < now) this.data.log.push(entry({ type: 'sleep', ts: sl.start, end: now, note: '' }));
      this.data.timers = { feed: { start: now, segs: [{ side: side, start: now }] } };
      this.persist();
      // Check straight away whether the other phone started one too.
      if (this.sync && this.sync.fetchNow) this.sync.fetchNow();
    },
    switchSide: function (side) {
      var feed = this.data.timers.feed;
      if (!feed || !feed.segs.length) return;
      var cur = feed.segs[feed.segs.length - 1];
      if (cur.side === side) return;
      var now = this.now();
      feed = clone(feed);
      feed.segs[feed.segs.length - 1].end = now;
      feed.segs.push({ side: side, start: now });
      this.data.timers = Object.assign({}, this.data.timers, { feed: feed });
      this.persist();
    },
    finishFeed: function (doneAt, cue, sore) {
      var feed = this.data.timers.feed;
      if (!feed) return;
      this.rememberForUndo();
      var out = [];
      feed.segs.forEach(function (seg) {
        var e2 = Math.min(seg.end != null ? seg.end : doneAt, doneAt);
        if (e2 <= seg.start) return;
        if (e2 - seg.start < 20000 && feed.segs.length > 1) return;
        var rounded = Math.floor((e2 - seg.start) / MIN + 0.5);
        out.push(entry({ type: 'feed', ts: seg.start, end: e2, mins: Math.max(1, rounded), side: seg.side, note: '' }));
      });
      if (!out.length && feed.segs.length) {
        var first = feed.segs[0];
        var fbEnd = Math.max(doneAt, first.start + 60000);
        var fbRounded = Math.floor((fbEnd - first.start) / MIN + 0.5);
        out.push(entry({ type: 'feed', ts: first.start, end: fbEnd, mins: Math.max(1, fbRounded), side: first.side, note: '' }));
      }
      if (out.length) {
        if (cue) out[out.length - 1].cue = cue;
        if (sore) out[out.length - 1].sore = sore;
        out = out.map(Core.cleanEntry);
      }
      this.data.log = this.data.log.concat(out);
      var t = Object.assign({}, this.data.timers); delete t.feed;
      this.data.timers = t;
      this.celebrate++;
      if (out.length) this.say('Feed saved');
      this.persist();
    },
    cancelFeed: function () {
      var t = Object.assign({}, this.data.timers); delete t.feed;
      this.data.timers = t;
      this.persist();
    },
    /** Ends the running sleep, or starts one; startAt backdates a new sleep. */
    toggleSleep: function (startAt) {
      this.rememberForUndo();
      var now = this.now();
      var sl = this.data.timers.sleep;
      var t = Object.assign({}, this.data.timers);
      if (sl) {
        this.say('Sleep saved');
        this.data.log.push(entry({ type: 'sleep', ts: sl.start, end: now, note: '' }));
        delete t.sleep;
      } else {
        t.sleep = { start: Math.min(now, startAt != null ? startAt : now) };
        this.say('Sleep started');
      }
      this.data.timers = t;
      this.celebrate++;
      this.persist();
    },
    logNappy: function (kind) {
      this.rememberForUndo();
      this.data.log.push(entry({ type: 'diaper', ts: this.now(), kind: kind, note: '' }));
      this.say(kind === 'Both' ? 'Wee and poo logged' : kind === 'Poo' ? 'Poo logged' : 'Wee logged');
      this.celebrate++;
      this.persist();
    },
    add: function (e) {
      this.rememberForUndo();
      this.say('Added');
      e = Core.cleanEntry(e);
      var i = this.data.log.findIndex(function (x) { return x.id === e.id; });
      if (i >= 0) this.data.log[i] = e; else this.data.log.push(e);
      this.persist();
    },
    remove: function (id) {
      this.rememberForUndo();
      this.say('Deleted');
      this.data.log = this.data.log.filter(function (e) { return e.id !== id; });
      this.persist();
    },
    update: function (e) {
      var i = this.data.log.findIndex(function (x) { return x.id === e.id; });
      if (i < 0) return;
      this.rememberForUndo();
      e = Object.assign({}, e);
      if (e.type === 'feed' && e.mins != null) e.end = e.ts + e.mins * 60000;
      this.data.log[i] = Core.cleanEntry(e);
      this.persist();
    },
    rememberForUndo: function () { this.undoSnapshot = clone(this.data); this.canUndo = true; },
    clearUndo: function () { this.undoSnapshot = null; this.canUndo = false; },
    undoLast: function () {
      if (!this.undoSnapshot) return;
      var settings = this.data.settings;
      this.data = this.undoSnapshot;
      this.data.settings = settings;
      this.undoSnapshot = null;
      this.canUndo = false;
      this.say('Undone');
      this.persist();
    },
    setFeedStart: function (ms) {
      var feed = this.data.timers.feed;
      if (!feed) return;
      var now = this.now();
      if (ms > now) return;
      feed = clone(feed);
      var newStart = ms;
      if (feed.segs.length && feed.segs[0].end != null) newStart = Math.min(newStart, feed.segs[0].end - 1000);
      feed.start = newStart;
      if (feed.segs.length) feed.segs[0].start = newStart;
      this.data.timers = Object.assign({}, this.data.timers, { feed: feed });
      this.persist();
    },
    updateSettings: function (s) {
      this.data.settings = s;
      this.saveToDisk();
      this.changed();
    },
    importBackup: function (text) {
      var ids = new Set(this.data.log.map(function (e) { return e.id; }));
      var added = Backup.parse(text, ids);
      if (!added) return null;
      var wids = new Set((this.data.weights || []).map(function (w) { return w.id; }));
      var addedW = Backup.parseWeights(text, wids);
      if (!added.length && !addedW.length) return 0;
      this.data.log = this.data.log.concat(added);
      if (addedW.length) this.data.weights = (this.data.weights || []).concat(addedW);
      this.celebrate++;
      this.persist();
      return added.length + addedW.length;
    },
    exportBackupText: function () { return Backup.exportText(this.data.log, this.weights, this.now()); },

    /** Changes that arrived from the other phone over iCloud. Saved without being sent back,
        except the clash fixes, which are sent so both phones settle on the same answer. */
    applyRemote: function (batch) {
      var before = clone(this.data);
      var next = clone(this.data);
      var delE = new Set(batch.deletedEntryIDs || []);
      var log = next.log.filter(function (e) { return !delE.has(e.id); });
      var index = new Map();
      log.forEach(function (e, i) { index.set(e.id, i); });
      (batch.entries || []).forEach(function (u) {
        if (delE.has(u.id)) return;
        if (index.has(u.id)) log[index.get(u.id)] = u;
        else { index.set(u.id, log.length); log.push(u); }
      });
      log.sort(function (a, b) { return a.ts - b.ts; });
      next.log = log;

      var delW = new Set(batch.deletedWeightIDs || []);
      if ((batch.weights && batch.weights.length) || delW.size) {
        var list = (next.weights || []).filter(function (w) { return !delW.has(w.id); });
        (batch.weights || []).forEach(function (w) {
          if (delW.has(w.id)) return;
          var at = list.findIndex(function (x) { return x.id === w.id; });
          if (at >= 0) list[at] = w; else list.push(w);
        });
        next.weights = list;
      }

      // Both phones started a feed before either saw the other's: the feed that started first is the real one.
      var keepMine = false;
      if (batch.timers) {
        var mine = before.timers.feed, theirs = batch.timers.feed;
        if (mine && theirs && mine.start !== theirs.start) {
          if (mine.start < theirs.start) keepMine = true;
          else this.say('A feed was already running from the other phone, since ' + Fmt.clock(theirs.start));
        }
        next.timers = batch.timers;
      }

      // Two copies of the same sleep (both phones saved it): keep the smallest id.
      var dropIDs = new Set();
      var firstSleep = new Map();
      next.log.forEach(function (e) {
        if (e.type !== 'sleep') return;
        if (firstSleep.has(e.ts)) {
          var kept = firstSleep.get(e.ts);
          if (e.id < kept) { dropIDs.add(kept); firstSleep.set(e.ts, e.id); }
          else dropIDs.add(e.id);
        } else firstSleep.set(e.ts, e.id);
      });

      this.lastSynced = clone(next);
      var fixed = clone(next);
      if (keepMine) fixed.timers = before.timers;
      if (dropIDs.size) fixed.log = fixed.log.filter(function (e) { return !dropIDs.has(e.id); });
      // Unlike the Swift version, a clash fix is sent even when it leaves this device's data unchanged
      // (keeping our earlier feed, or dropping a duplicate we never had): otherwise the server keeps the
      // other phone's copy and the two phones disagree until the next local change.
      var mustSend = keepMine || dropIDs.size > 0;
      if (!mustSend && sameJSON(fixed, before)) return;
      this.data = fixed;
      this.clearUndo();
      if (mustSend) this.persist();
      else { this.saveToDisk(); this.changed(); }
    },

    /** Replaces everything (used when the iCloud cache is rebuilt from scratch). */
    resetData: function () {
      var settings = this.data.settings;
      this.data = emptyData();
      this.data.settings = settings;
      this.lastSynced = clone(this.data);
      this.clearUndo();
      this.saveToDisk();
      this.changed();
    }
  };

  KipModel.emptyData = emptyData;
  if (typeof module !== 'undefined' && module.exports) module.exports = KipModel;
  else root.KipModel = KipModel;
})(typeof self !== 'undefined' ? self : this);
