/* An in-memory stand-in for a CloudKit JS database (the participant's sharedCloudDatabase),
   with change tags, conflicts, deletions and sync tokens, plus helpers that write records the way
   the iPhone app does (Swift JSONEncoder output, base64 in the BYTES field). */
'use strict';

function b64(s) {
  if (typeof Buffer !== 'undefined') return Buffer.from(s, 'utf8').toString('base64');
  const bytes = new TextEncoder().encode(s); let bin = ''; bytes.forEach(b => { bin += String.fromCharCode(b); }); return btoa(bin);
}
function unb64(v) {
  if (typeof Buffer !== 'undefined') return Buffer.from(v, 'base64').toString('utf8');
  const bin = atob(v); return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}

class MockCK {
  constructor(opts) {
    opts = opts || {};
    this.zoneID = { zoneName: 'KipLog', ownerRecordName: '_wife0123' };
    this.zones = opts.noZone ? [] : [{ zoneID: this.zoneID }];
    this.records = new Map();
    this.changeLog = [];      // {seq, name}
    this.seq = 0;
    this.tagN = 0;
    this.pageSize = opts.pageSize || 1000;
    this.calls = [];
    this.offline = false;
    this.expireTokensBefore = 0;
  }
  _check() { if (this.offline) return Promise.reject({ ckErrorCode: 'NETWORK_ERROR' }); return null; }
  _touch(name) { this.seq++; this.changeLog.push({ seq: this.seq, name: name }); }

  fetchAllRecordZones() {
    this.calls.push(['fetchAllRecordZones']);
    return this._check() || Promise.resolve({ zones: this.zones });
  }

  fetchRecordZoneChanges(list) {
    this.calls.push(['fetchRecordZoneChanges', list]);
    const off = this._check(); if (off) return off;
    const o = Array.isArray(list) ? list[0] : list;
    const from = o.syncToken ? Number(String(o.syncToken).slice(1)) : 0;
    if (o.syncToken && from < this.expireTokensBefore) {
      return Promise.resolve({ hasErrors: true, errors: [{ ckErrorCode: 'CHANGE_TOKEN_EXPIRED' }] });
    }
    // latest change per record after `from`, in order
    const latest = new Map();
    this.changeLog.filter(c => c.seq > from).forEach(c => { latest.delete(c.name); latest.set(c.name, c.seq); });
    const entries = Array.from(latest.entries()).sort((a, b) => a[1] - b[1]);
    const page = entries.slice(0, this.pageSize);
    const more = entries.length > page.length;
    const upTo = page.length ? page[page.length - 1][1] : this.seq;
    const records = page.map(([name]) => {
      const r = this.records.get(name);
      if (r) return JSON.parse(JSON.stringify(r));
      return { recordName: name, deleted: true };
    });
    return Promise.resolve({ zones: [{ zoneID: o.zoneID, syncToken: 't' + (more ? upTo : this.seq), moreComing: more, records }] });
  }

  saveRecords(recs, options) {
    this.calls.push(['saveRecords', JSON.parse(JSON.stringify(recs)), options]);
    const off = this._check(); if (off) return off;
    const out = { records: [], errors: [] };
    recs.forEach(rec => {
      const existing = this.records.get(rec.recordName);
      if (existing && rec.recordChangeTag !== existing.recordChangeTag) {
        out.errors.push({ recordName: rec.recordName, ckErrorCode: 'CONFLICT', reason: 'record to insert already exists or changed' });
        return;
      }
      if (!existing && rec.recordChangeTag) {
        out.errors.push({ recordName: rec.recordName, ckErrorCode: 'NOT_FOUND' });
        return;
      }
      const stored = {
        recordName: rec.recordName, recordType: rec.recordType, zoneID: this.zoneID,
        recordChangeTag: 'c' + (++this.tagN), fields: JSON.parse(JSON.stringify(rec.fields))
      };
      this.records.set(rec.recordName, stored);
      this._touch(rec.recordName);
      out.records.push(JSON.parse(JSON.stringify(stored)));
    });
    if (out.errors.length) out.hasErrors = true;
    return Promise.resolve(out);
  }

  newRecordsBatch(zoneID) {
    const ops = [];
    const self = this;
    const b = {
      forceDelete(r) { ops.push(r.recordName || r); return b; },
      commit() {
        self.calls.push(['forceDelete', ops.slice(), zoneID]);
        const off = self._check(); if (off) return off;
        const out = { records: [], errors: [] };
        ops.forEach(name => {
          if (!self.records.has(name)) { out.errors.push({ recordName: name, ckErrorCode: 'NOT_FOUND' }); return; }
          self.records.delete(name);
          self._touch(name);
          out.records.push({ recordName: name, deleted: true });
        });
        return Promise.resolve(out);
      }
    };
    return b;
  }

  fetchRecords(list) {
    this.calls.push(['fetchRecords', list]);
    const off = this._check(); if (off) return off;
    return Promise.resolve({
      records: list.map(r => {
        const x = this.records.get(r.recordName);
        return x ? JSON.parse(JSON.stringify(x)) : { recordName: r.recordName, serverErrorCode: 'NOT_FOUND' };
      })
    });
  }

  // ----- what the iPhone does -----
  /** Save as the iPhone's CKSyncEngine would: json is the exact text Swift's JSONEncoder wrote. */
  iosSave(type, name, jsonText, modified) {
    const existing = this.records.get(name);
    this.records.set(name, {
      recordName: name, recordType: type, zoneID: this.zoneID, recordChangeTag: 'c' + (++this.tagN),
      created: existing ? existing.created : { timestamp: modified },
      fields: { json: { value: b64(jsonText), type: 'BYTES' }, modified: { value: modified, type: 'TIMESTAMP' } }
    });
    this._touch(name);
  }
  iosDelete(name) { this.records.delete(name); this._touch(name); }
  addShareRecord() {
    this.records.set('cloudkit.zoneshare', { recordName: 'cloudkit.zoneshare', recordType: 'cloudkit.share', recordChangeTag: 'c' + (++this.tagN), fields: { cloudkit_title: { value: 'Kip' } } });
    this._touch('cloudkit.zoneshare');
  }
  json(name) {
    const r = this.records.get(name);
    return r ? unb64(r.fields.json.value) : null;
  }
}

if (typeof module !== 'undefined' && module.exports) module.exports = MockCK;
else self.MockCK = MockCK;
