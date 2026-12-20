/* Kip iCloud sync for the web, through CloudKit JS.
   Mirrors KipSync in App/AppModel.swift so the web app and the iPhone share one log:

     zone       "KipLog" (the owner's zone, reached here through the participant's shared database)
     records    Entry   recordName = entry.id
                Weight  recordName = "w-" + weight.id
                Timers  recordName = "timers"
     fields     json      BYTES      UTF-8 JSON of the Swift Codable struct (base64 in CloudKit JS)
                modified  TIMESTAMP  when the device made the change (ms); the newer one wins a conflict

   The layer talks to CloudKit only through `CloudKitDB` below, so tests can pass a mock database
   with the same methods as a CloudKit JS database (fetchAllRecordZones, fetchRecordZoneChanges,
   saveRecords, deleteRecords, fetchRecords, optional newRecordsBatch). */
(function (root) {
  'use strict';
  var Core = (typeof module !== 'undefined' && module.exports) ? require('./engine.js') : root.KipCore;

  var ZONE = 'KipLog';
  var ENTRY = 'Entry', WEIGHT = 'Weight', TIMERS = 'Timers', TIMERS_NAME = 'timers', W_PREFIX = 'w-';
  var SHARE = 'cloudkit.share';
  var STATE_KEY = 'kip.sync.v1';
  var BATCH = 200;

  // ---------- bytes <-> base64 ----------
  function utf8ToB64(str) {
    if (typeof Buffer !== 'undefined' && typeof window === 'undefined') return Buffer.from(str, 'utf8').toString('base64');
    var bytes = new TextEncoder().encode(str);
    var bin = '';
    for (var i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function b64ToUtf8(b64) {
    if (typeof Buffer !== 'undefined' && typeof window === 'undefined') return Buffer.from(b64, 'base64').toString('utf8');
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  /** A BYTES field value from CloudKit JS: normally a base64 string; tolerate byte arrays too. */
  function bytesFieldToText(v) {
    if (v == null) return null;
    if (typeof v === 'string') return b64ToUtf8(v);
    if (v instanceof Uint8Array) return new TextDecoder().decode(v);
    if (Array.isArray(v)) return new TextDecoder().decode(new Uint8Array(v));
    return null;
  }

  function inferType(name) {
    if (name === TIMERS_NAME) return TIMERS;
    if (name.indexOf(W_PREFIX) === 0) return WEIGHT;
    return ENTRY;
  }

  function fieldValue(rec, key) {
    var f = rec && rec.fields && rec.fields[key];
    if (f == null) return null;
    return (typeof f === 'object' && 'value' in f) ? f.value : f;
  }
  function modifiedOf(rec) {
    var v = fieldValue(rec, 'modified');
    if (typeof v === 'number') return v;
    if (typeof v === 'string' && v !== '') { var n = Number(v); if (isFinite(n)) return n; var d = Date.parse(v); if (isFinite(d)) return d; }
    if (v instanceof Date) return v.getTime();
    return 0;
  }

  /** Decodes one CloudKit record into {type, value}; null when it is not one of Kip's or does not decode. */
  function decodeRecord(rec) {
    var text;
    try { text = bytesFieldToText(fieldValue(rec, 'json')); } catch (e) { return null; }
    if (text == null) return null;
    var obj;
    try { obj = JSON.parse(text); } catch (e) { return null; }
    var type = rec.recordType;
    if (type === ENTRY) { var e = Core.decodeEntry(obj); return e ? { type: ENTRY, value: e } : null; }
    if (type === WEIGHT) { var w = Core.decodeWeight(obj); return w ? { type: WEIGHT, value: w } : null; }
    if (type === TIMERS) { var t = Core.decodeTimers(obj); return t ? { type: TIMERS, value: t } : null; }
    return null;
  }

  /** The record to save for `name`, built from the current data; null when it no longer exists here. */
  function buildRecord(name, data, modified, tag) {
    var type, obj = null;
    if (name === TIMERS_NAME) { type = TIMERS; obj = Core.cleanTimers(data.timers || {}); }
    else if (name.indexOf(W_PREFIX) === 0) {
      type = WEIGHT;
      var wid = name.slice(W_PREFIX.length);
      var w = (data.weights || []).find(function (x) { return x.id === wid; });
      if (w) obj = Core.cleanWeight(w);
    } else {
      type = ENTRY;
      var e = data.log.find(function (x) { return x.id === name; });
      if (e) obj = Core.cleanEntry(e);
    }
    if (!obj) return null;
    var rec = {
      recordName: name,
      recordType: type,
      fields: {
        json: { value: utf8ToB64(JSON.stringify(obj)), type: 'BYTES' },
        modified: { value: modified, type: 'TIMESTAMP' }
      }
    };
    if (tag) rec.recordChangeTag = tag;
    return rec;
  }

  /** One remote change set, decoded, ready for model.applyRemote (RemoteBatch in Swift). */
  function RemoteBatch() {
    this.entries = []; this.deletedEntryIDs = new Set();
    this.weights = []; this.deletedWeightIDs = new Set();
    this.timers = null;
  }
  RemoteBatch.prototype = {
    isEmpty: function () {
      return !this.entries.length && !this.deletedEntryIDs.size && !this.weights.length && !this.deletedWeightIDs.size && !this.timers;
    },
    add: function (rec) {
      var d = decodeRecord(rec);
      if (!d) return;
      if (d.type === ENTRY) {
        this.entries = this.entries.filter(function (e) { return e.id !== d.value.id; });
        this.entries.push(d.value); this.deletedEntryIDs.delete(d.value.id);
      } else if (d.type === WEIGHT) {
        this.weights = this.weights.filter(function (w) { return w.id !== d.value.id; });
        this.weights.push(d.value); this.deletedWeightIDs.delete(d.value.id);
      } else this.timers = d.value;
    },
    remove: function (name, type) {
      type = type || inferType(name);
      if (type === ENTRY) {
        this.deletedEntryIDs.add(name);
        this.entries = this.entries.filter(function (e) { return e.id !== name; });
      } else if (type === WEIGHT) {
        var id = name.slice(W_PREFIX.length);
        this.deletedWeightIDs.add(id);
        this.weights = this.weights.filter(function (w) { return w.id !== id; });
      }
    },
    toApply: function () {
      return {
        entries: this.entries, deletedEntryIDs: Array.from(this.deletedEntryIDs),
        weights: this.weights, deletedWeightIDs: Array.from(this.deletedWeightIDs), timers: this.timers
      };
    }
  };

  function errCode(e) {
    if (!e) return '';
    return e.ckErrorCode || e.serverErrorCode || e.code || '';
  }
  function SyncError(code, message) { var e = new Error(message || code); e.code = code; return e; }

  // ---------- thin adapter over a CloudKit JS database ----------
  function CloudKitDB(db) { this.db = db; }
  CloudKitDB.prototype = {
    zones: function () {
      return Promise.resolve(this.db.fetchAllRecordZones()).then(function (r) {
        if (r && r.hasErrors) throw r.errors[0];
        return (r.zones || []).map(function (z) { return z.zoneID || z; });
      });
    },
    changes: function (zoneID, syncToken) {
      var opt = { zoneID: zoneID };
      if (syncToken) opt.syncToken = syncToken;
      return Promise.resolve(this.db.fetchRecordZoneChanges([opt])).then(function (r) {
        if (r && r.hasErrors) throw r.errors[0];
        var z = (r.zones || [])[0] || {};
        return { records: z.records || [], syncToken: z.syncToken || syncToken, moreComing: !!z.moreComing };
      });
    },
    /** Resolves {saved:[records], errors:[{recordName, code}]}. Rejects only when nothing reached the server. */
    save: function (zoneID, records) {
      var withZone = records.map(function (r) { return Object.assign({ zoneID: zoneID }, r); });
      return Promise.resolve(this.db.saveRecords(withZone, { zoneID: zoneID })).then(function (r) {
        return { saved: (r && r.records) || [], errors: ((r && r.errors) || []).map(function (e) { return { recordName: e.recordName, code: errCode(e), raw: e }; }) };
      });
    },
    remove: function (zoneID, names) {
      var db = this.db;
      var p;
      if (typeof db.newRecordsBatch === 'function') {
        // forceDelete: a delete made here wins, as CKSyncEngine's deletes do on the iPhone.
        var b = db.newRecordsBatch(zoneID);
        names.forEach(function (n) { b = b.forceDelete({ recordName: n }) || b; });
        p = b.commit();
      } else {
        p = db.deleteRecords(names.map(function (n) { return { recordName: n }; }), { zoneID: zoneID });
      }
      return Promise.resolve(p).then(function (r) {
        return {
          deleted: ((r && r.records) || []).map(function (x) { return x.recordName; }),
          errors: ((r && r.errors) || []).map(function (e) { return { recordName: e.recordName, code: errCode(e), raw: e }; })
        };
      });
    },
    fetch: function (zoneID, names) {
      return Promise.resolve(this.db.fetchRecords(names.map(function (n) { return { recordName: n }; }), { zoneID: zoneID })).then(function (r) {
        return (r && r.records) || [];
      });
    }
  };


  // ---------- CloudKit Web Services over plain fetch (no CloudKit JS) ----------
  /**
   * Apple's documented web flow: every request carries ckAPIToken and the user's ckWebAuthToken; each
   * response returns a fresh web auth token (header X-Apple-CloudKit-Web-Auth-Token) and the old one
   * stops working, so requests run one at a time and the newest token is always stored.
   * cfg: {container, environment, apiToken, storage, onSignedOut(info)}
   */
  var TOKEN_KEY = 'kip.ck.webAuthToken';
  function encodeToken(t) { return encodeURIComponent(t); }
  function RestAuth(cfg) {
    this.cfg = cfg;
    this.chain = Promise.resolve();
    this.lastError = null;
  }
  RestAuth.prototype = {
    token: function () { try { return this.cfg.storage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } },
    setToken: function (t) { try { if (t) this.cfg.storage.setItem(TOKEN_KEY, t); else this.cfg.storage.removeItem(TOKEN_KEY); } catch (e) { } },
    base: function (database) {
      return 'https://api.apple-cloudkit.com/database/1/' + this.cfg.container + '/' + this.cfg.environment + '/' + database + '/';
    },
    /** One request at a time, because each response replaces the token. Resolves {status, body}. */
    request: function (database, op, body) {
      var self = this;
      var run = function () {
        var url = self.base(database) + op + '?ckAPIToken=' + encodeURIComponent(self.cfg.apiToken);
        var t = self.token();
        if (t) url += '&ckWebAuthToken=' + encodeToken(t);
        var init = { method: body ? 'POST' : 'GET', credentials: 'omit', cache: 'no-store' };
        if (body) { init.body = JSON.stringify(body); init.headers = { 'Content-Type': 'text/plain;charset=UTF-8' }; }
        return fetch(url, init).then(function (res) {
          var fresh = res.headers.get('X-Apple-CloudKit-Web-Auth-Token');
          if (fresh) self.setToken(fresh);
          return res.text().then(function (txt) {
            var json = {};
            try { json = txt ? JSON.parse(txt) : {}; } catch (e) { json = { raw: txt }; }
            if (!fresh && json && json.ckWebAuthToken) self.setToken(json.ckWebAuthToken);
            if (res.status === 421 || json.serverErrorCode === 'AUTHENTICATION_REQUIRED') {
              self.setToken('');
              var err = SyncError('AUTHENTICATION_REQUIRED', json.reason || 'Sign in again');
              err.redirectURL = json.redirectURL || '';
              err.status = res.status;
              self.lastError = err;
              if (self.cfg.onSignedOut && t) self.cfg.onSignedOut(err);
              throw err;
            }
            if (!res.ok) {
              var e2 = SyncError(json.serverErrorCode || ('HTTP_' + res.status), json.reason || ('HTTP ' + res.status));
              e2.status = res.status;
              self.lastError = e2;
              throw e2;
            }
            return json;
          });
        });
      };
      var p = this.chain.then(run, run);
      this.chain = p.catch(function () { });
      return p;
    },
    /** Resolves the signed-in user, or rejects with AUTHENTICATION_REQUIRED carrying redirectURL. */
    currentUser: function () { return this.request('public', 'users/current'); },
    signOut: function () { this.setToken(''); }
  };

  function RestDB(auth, database) { this.auth = auth; this.database = database || 'shared'; }
  function recErrors(list) {
    return list.filter(function (r) { return r && r.serverErrorCode; }).map(function (e) { return { recordName: e.recordName, code: e.serverErrorCode, raw: e }; });
  }
  RestDB.prototype = {
    zones: function () {
      return this.auth.request(this.database, 'zones/list').then(function (r) {
        return (r.zones || []).map(function (z) { return z.zoneID || z; });
      });
    },
    changes: function (zoneID, syncToken) {
      var z = { zoneID: zoneID };
      if (syncToken) z.syncToken = syncToken;
      return this.auth.request(this.database, 'changes/zone', { zones: [z] }).then(function (r) {
        var zz = (r.zones || [])[0] || {};
        if (zz.serverErrorCode) throw SyncError(zz.serverErrorCode, zz.reason);
        return { records: zz.records || [], syncToken: zz.syncToken || syncToken, moreComing: !!zz.moreComing };
      });
    },
    save: function (zoneID, records) {
      var ops = records.map(function (r) {
        var rec = Object.assign({}, r);
        delete rec.zoneID;
        return { operationType: rec.recordChangeTag ? 'update' : 'create', record: rec };
      });
      return this.auth.request(this.database, 'records/modify', { operations: ops, zoneID: zoneID, atomic: false }).then(function (r) {
        var list = r.records || [];
        return { saved: list.filter(function (x) { return x && !x.serverErrorCode; }), errors: recErrors(list) };
      });
    },
    remove: function (zoneID, names) {
      var ops = names.map(function (n) { return { operationType: 'forceDelete', record: { recordName: n } }; });
      return this.auth.request(this.database, 'records/modify', { operations: ops, zoneID: zoneID, atomic: false }).then(function (r) {
        var list = r.records || [];
        return { deleted: list.filter(function (x) { return x && !x.serverErrorCode; }).map(function (x) { return x.recordName; }), errors: recErrors(list) };
      });
    },
    fetch: function (zoneID, names) {
      return this.auth.request(this.database, 'records/lookup', { records: names.map(function (n) { return { recordName: n }; }), zoneID: zoneID }).then(function (r) {
        return (r.records || []).filter(function (x) { return x && !x.serverErrorCode; });
      });
    }
  };

  // ---------- the sync engine ----------
  /**
   * opts: db (CloudKitDB or anything with the same methods), storage, now(), onStatus(status)
   * Attach the model with attach(model) after the model is built (the model calls localChanged / fetchNow).
   */
  function KipSync(opts) {
    this.db = opts.db || null;
    this.storage = opts.storage;
    this.now = opts.now || function () { return Date.now(); };
    this.onStatus = opts.onStatus || function () { };
    this.model = null;
    this.chain = Promise.resolve();
    this.queued = false;
    this.pushTimer = null;
    this.pushDelay = opts.pushDelay == null ? 400 : opts.pushDelay;
    this.status = { state: 'idle', message: '', lastSyncedAt: null };
    this.st = this.loadState();
  }

  KipSync.prototype = {
    loadState: function () {
      var s = null;
      try { s = JSON.parse(this.storage.getItem(STATE_KEY) || 'null'); } catch (e) { }
      s = s || {};
      return {
        zone: s.zone || null, syncToken: s.syncToken || null, tags: s.tags || {},
        localModified: s.localModified || {}, localDeleted: s.localDeleted || [],
        lastSyncedAt: s.lastSyncedAt || null, user: s.user || null
      };
    },
    saveState: function () {
      try { this.storage.setItem(STATE_KEY, JSON.stringify(this.st)); } catch (e) { }
    },
    /** Forget everything about the server (sign-out of a different account, zone gone). Local data is untouched. */
    resetState: function (keepPending) {
      var pend = keepPending ? { lm: this.st.localModified, ld: this.st.localDeleted } : null;
      this.st = { zone: null, syncToken: null, tags: {}, localModified: pend ? pend.lm : {}, localDeleted: pend ? pend.ld : [], lastSyncedAt: null, user: this.st.user };
      this.saveState();
    },
    attach: function (model) { this.model = model; },
    pendingCount: function () { return Object.keys(this.st.localModified).length + this.st.localDeleted.length; },
    setStatus: function (state, message) {
      this.status = { state: state, message: message || '', lastSyncedAt: this.st.lastSyncedAt, pending: this.pendingCount() };
      this.onStatus(this.status);
    },

    /** Called by model.persist() with the data before and after a local change (KipSync.localChanged). */
    localChanged: function (old, neu) {
      var self = this, now = this.now();
      var lm = this.st.localModified, ld = new Set(this.st.localDeleted);
      function save(name) { lm[name] = now; ld.delete(name); }
      function del(name) { delete lm[name]; ld.add(name); }
      var oldE = new Map();
      old.log.forEach(function (e) { oldE.set(e.id, JSON.stringify(Core.cleanEntry(e))); });
      var newIDs = new Set();
      neu.log.forEach(function (e) {
        newIDs.add(e.id);
        if (oldE.get(e.id) !== JSON.stringify(Core.cleanEntry(e))) save(e.id);
      });
      old.log.forEach(function (e) { if (!newIDs.has(e.id)) del(e.id); });
      var oldW = new Map();
      (old.weights || []).forEach(function (w) { oldW.set(w.id, JSON.stringify(Core.cleanWeight(w))); });
      var newW = new Set();
      (neu.weights || []).forEach(function (w) {
        newW.add(w.id);
        if (oldW.get(w.id) !== JSON.stringify(Core.cleanWeight(w))) save(W_PREFIX + w.id);
      });
      (old.weights || []).forEach(function (w) { if (!newW.has(w.id)) del(W_PREFIX + w.id); });
      if (JSON.stringify(Core.cleanTimers(old.timers)) !== JSON.stringify(Core.cleanTimers(neu.timers))) save(TIMERS_NAME);
      this.st.localDeleted = Array.from(ld);
      this.saveState();
      if (this.db) this.schedulePush();
      else this.setStatus(this.status.state, this.status.message);
    },

    schedulePush: function () {
      var self = this;
      clearTimeout(this.pushTimer);
      this.pushTimer = setTimeout(function () { self.run('push'); }, this.pushDelay);
    },
    /** Foreground refresh: send what is waiting, then fetch (KipSync.fetchNow). */
    fetchNow: function () { return this.run('both'); },

    /** Serializes sync work; at most one extra run is queued. */
    run: function (what) {
      var self = this;
      if (!this.db) return Promise.resolve();
      if (this.queued) {
        if (what === 'both') this.queuedWhat = 'both';
        return this.chain;
      }
      this.queued = true;
      this.queuedWhat = what;
      this.chain = this.chain.then(function () {
        self.queued = false;
        return self.cycle(self.queuedWhat);
      });
      return this.chain;
    },

    cycle: function (what) {
      var self = this;
      self.setStatus('syncing');
      return Promise.resolve()
        .then(function () { return self.st.zone ? null : self.findZone(); })
        .then(function () { return self.push(); })
        .then(function () { return what === 'push' ? null : self.pull(); })
        .then(function () { return self.pendingCount() && what !== 'push' ? self.push() : null; })
        .then(function () {
          self.st.lastSyncedAt = self.now();
          self.saveState();
          self.setStatus('ok');
        }, function (e) {
          var code = errCode(e);
          if (code === 'NO_ZONE') self.setStatus('nozone', e.message);
          else if (code === 'AUTHENTICATION_REQUIRED' || code === 'AUTHENTICATION_FAILED' || code === 'NOT_AUTHENTICATED') self.setStatus('signedout', 'Sign in again to keep syncing');
          else if (code === 'ZONE_NOT_FOUND') { self.resetState(true); self.setStatus('nozone', 'The shared log could not be found. Ask her to share it again.'); }
          else self.setStatus('offline', navigatorOffline() ? 'Offline' : 'Could not reach iCloud');
        });
    },

    findZone: function () {
      var self = this;
      return this.db.zones().then(function (zones) {
        var z = zones.find(function (x) { return x && x.zoneName === ZONE; });
        if (!z) throw SyncError('NO_ZONE', 'No shared Kip log on this Apple ID yet.');
        var zone = { zoneName: z.zoneName, ownerRecordName: z.ownerRecordName };
        if (!self.st.zone || self.st.zone.ownerRecordName !== zone.ownerRecordName) {
          // A different (or first) zone: start a full fetch, keep any local changes waiting.
          self.st.syncToken = null;
          self.st.tags = {};
        }
        self.st.zone = zone;
        self.saveState();
      });
    },

    /** True when a change made here and not yet sent should win over the fetched record (localWins). */
    localWins: function (rec) {
      var name = rec.recordName;
      if (this.st.localDeleted.indexOf(name) >= 0) return true;
      var mine = this.st.localModified[name];
      if (mine == null) return false;
      if (this.theirFeedStartedFirst(rec)) return false;
      return mine >= modifiedOf(rec);
    },

    /** Both phones have a feed running and theirs started first: theirs is the real one, whatever `modified` says.
        (The iPhone reaches the same answer a round trip later: the phone holding the earlier feed sends it again.) */
    theirFeedStartedFirst: function (rec) {
      if (rec.recordName !== TIMERS_NAME || !this.model) return false;
      var d = decodeRecord(rec);
      var mine = this.model.data.timers && this.model.data.timers.feed;
      return !!(d && d.value.feed && mine && d.value.feed.start < mine.start);
    },

    pull: function () {
      var self = this;
      var guard = 0;
      function page() {
        if (++guard > 200) return null;
        return self.db.changes(self.st.zone, self.st.syncToken).then(function (res) {
          var batch = new RemoteBatch();
          res.records.forEach(function (rec) {
            var name = rec.recordName;
            if (!name) return;
            if (rec.deleted) {
              delete self.st.tags[name];
              if (rec.recordType === SHARE) return;
              if (self.st.localModified[name] != null) return; // our unsent change will create it again
              self.st.localDeleted = self.st.localDeleted.filter(function (n) { return n !== name; });
              batch.remove(name, rec.recordType || inferType(name));
              return;
            }
            if (rec.recordType === SHARE) return;
            if (rec.recordChangeTag) self.st.tags[name] = rec.recordChangeTag;
            if (self.localWins(rec)) return;
            batch.add(rec);
          });
          if (!batch.isEmpty() && self.model) self.model.applyRemote(batch.toApply());
          self.st.syncToken = res.syncToken;
          self.saveState();
          if (res.moreComing) return page();
          return null;
        }, function (e) {
          var code = errCode(e);
          if ((code === 'CHANGE_TOKEN_EXPIRED' || code === 'BAD_REQUEST') && self.st.syncToken) {
            self.st.syncToken = null;
            self.saveState();
            return page();
          }
          throw e;
        });
      }
      return Promise.resolve().then(page);
    },

    push: function () {
      var self = this;
      var rounds = 0;
      function round() {
        if (++rounds > 5 || !self.model) return null;
        var data = self.model.data;
        var deletes = self.st.localDeleted.slice();
        var records = [];
        Object.keys(self.st.localModified).forEach(function (name) {
          var r = buildRecord(name, data, self.st.localModified[name], self.st.tags[name]);
          if (r) records.push(r);
          else delete self.st.localModified[name]; // no longer here: drop the pending save
        });
        if (!deletes.length && !records.length) { self.saveState(); return null; }
        var retry = false;
        var serverWins = new RemoteBatch();
        return Promise.resolve()
          .then(function () {
            if (!deletes.length) return null;
            return self.db.remove(self.st.zone, deletes).then(function (res) {
              var failed = new Set();
              res.errors.forEach(function (e) {
                if (e.code === 'NOT_FOUND' || e.code === 'UNKNOWN_ITEM') return; // already gone
                if (e.recordName) failed.add(e.recordName);
                else deletes.forEach(function (n) { failed.add(n); });
              });
              deletes.forEach(function (n) {
                if (failed.has(n)) return;
                delete self.st.tags[n];
                self.st.localDeleted = self.st.localDeleted.filter(function (x) { return x !== n; });
              });
              self.saveState();
              if (failed.size) throw SyncError('DELETE_FAILED');
            });
          })
          .then(function () {
            var chunks = [];
            for (var i = 0; i < records.length; i += BATCH) chunks.push(records.slice(i, i + BATCH));
            return chunks.reduce(function (p, chunk) {
              return p.then(function () { return self.saveChunk(chunk, serverWins).then(function (r) { if (r) retry = true; }); });
            }, Promise.resolve());
          })
          .then(function () {
            self.saveState();
            if (!serverWins.isEmpty()) self.model.applyRemote(serverWins.toApply());
            if (retry || self.pendingCount()) {
              // Changes made while sending, or conflicts we won, go out in another round.
              if (retry) return round();
            }
            return null;
          });
      }
      return Promise.resolve().then(round);
    },

    /** Saves one chunk; resolves true when some records should be sent again. */
    saveChunk: function (records, serverWins) {
      var self = this;
      var byName = {};
      records.forEach(function (r) { byName[r.recordName] = r; });
      return this.db.save(this.st.zone, records).then(function (res) {
        res.saved.forEach(function (rec) {
          var name = rec.recordName;
          if (rec.recordChangeTag) self.st.tags[name] = rec.recordChangeTag;
          var mine = self.st.localModified[name];
          var sent = byName[name] ? byName[name].fields.modified.value : modifiedOf(rec);
          if (mine != null && sent >= mine) delete self.st.localModified[name];
        });
        var conflicts = [], retry = false, fatal = null;
        res.errors.forEach(function (e) {
          var name = e.recordName;
          if (e.code === 'CONFLICT' || e.code === 'EXISTS' || e.code === 'RECORD_EXISTS' || e.code === 'SERVER_RECORD_CHANGED') conflicts.push(name);
          else if (e.code === 'NOT_FOUND' || e.code === 'UNKNOWN_ITEM') { delete self.st.tags[name]; retry = true; }
          else if (e.code === 'ZONE_NOT_FOUND') fatal = SyncError('ZONE_NOT_FOUND');
          else if (!fatal) fatal = SyncError(e.code || 'SAVE_FAILED');
        });
        if (fatal) { self.saveState(); throw fatal; }
        if (!conflicts.length) return retry;
        return self.db.fetch(self.st.zone, conflicts).then(function (servers) {
          var found = {};
          servers.forEach(function (s) { if (s && s.recordName && !s.serverErrorCode && !s.ckErrorCode) found[s.recordName] = s; });
          conflicts.forEach(function (name) {
            var server = found[name];
            if (!server) { delete self.st.tags[name]; retry = true; return; }
            if (server.recordChangeTag) self.st.tags[name] = server.recordChangeTag;
            var theirs = modifiedOf(server);
            var ours = byName[name] ? byName[name].fields.modified.value : 0;
            if (theirs > ours || self.theirFeedStartedFirst(server)) {
              // Their change is newer: take it, unless we changed it again meanwhile.
              if (self.st.localModified[name] === ours) delete self.st.localModified[name];
              serverWins.add(server);
            } else {
              retry = true; // ours is newer: send again on top of the server's change tag
            }
          });
          return retry;
        });
      });
    }
  };

  function navigatorOffline() {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  }

  var api = {
    KipSync: KipSync, CloudKitDB: CloudKitDB, RestAuth: RestAuth, RestDB: RestDB, TOKEN_KEY: TOKEN_KEY, RemoteBatch: RemoteBatch,
    buildRecord: buildRecord, decodeRecord: decodeRecord, utf8ToB64: utf8ToB64, b64ToUtf8: b64ToUtf8,
    ZONE: ZONE, STATE_KEY: STATE_KEY
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KipSyncLib = api;
})(typeof self !== 'undefined' ? self : this);
