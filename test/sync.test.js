/* Sync layer tests against the mock CloudKit database. Run: node --test test/ */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const MockCK = require('./mock-cloudkit.js');
const KipModel = require('../model.js');
const { KipSync, CloudKitDB, buildRecord } = require('../sync.js');

process.env.TZ = 'Australia/Sydney';

function memStorage() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m };
}

let clock = 1797000000000;
const now = () => clock;

function makePhone(ck, storage) {
  storage = storage || memStorage();
  const sync = new KipSync({ db: new CloudKitDB(ck), storage, now, pushDelay: 1 });
  const model = new KipModel({ storage, key: 'kip.cloud.v1', sync, now });
  sync.attach(model);
  return { sync, model, storage };
}
const settle = async (p) => { await p.sync.fetchNow(); await new Promise(r => setTimeout(r, 5)); await p.sync.chain; };

// Exactly the kind of text Swift's JSONEncoder writes (key order is not declaration order, "/" escaped).
const SWIFT_FEED = '{"side":"Left","ts":1797013798198.948,"note":"Night feed \\/ dream feed","id":"mxjc4cjqfbpz","end":1797014637946.867,"mins":14,"type":"feed","cue":"asleep"}';
const SWIFT_NAPPY = '{"kind":"Both","id":"mxjhzf9ugucg","type":"diaper","ts":1797024490770.201,"note":""}';
const SWIFT_WEIGHT = '{"id":"mx87ccf9i4kb","grams":2950,"ts":1796346000000}';
const SWIFT_TIMERS_EMPTY = '{}';

test('decodes records written by the iPhone (Entry, Weight, Timers, share ignored)', async () => {
  const ck = new MockCK();
  ck.iosSave('Entry', 'mxjc4cjqfbpz', SWIFT_FEED, 1797014700000);
  ck.iosSave('Entry', 'mxjhzf9ugucg', SWIFT_NAPPY, 1797024500000);
  ck.iosSave('Weight', 'w-mx87ccf9i4kb', SWIFT_WEIGHT, 1796346000000);
  ck.iosSave('Timers', 'timers', '{"sleep":{"start":1797025000000}}', 1797025000000);
  ck.addShareRecord();
  const p = makePhone(ck);
  await settle(p);
  const d = p.model.data;
  assert.equal(d.log.length, 2);
  const f = d.log.find(e => e.id === 'mxjc4cjqfbpz');
  assert.deepEqual(f, { id: 'mxjc4cjqfbpz', type: 'feed', ts: 1797013798198.948, end: 1797014637946.867, mins: 14, side: 'Left', cue: 'asleep', note: 'Night feed / dream feed' });
  assert.deepEqual(d.weights, [{ id: 'mx87ccf9i4kb', ts: 1796346000000, grams: 2950 }]);
  assert.deepEqual(d.timers, { sleep: { start: 1797025000000 } });
  assert.equal(p.sync.status.state, 'ok');
  assert.equal(p.sync.pendingCount(), 0, 'nothing fetched is sent back');
  assert.ok(!ck.calls.some(c => c[0] === 'saveRecords'), 'no saves after a pure fetch');
});

test('local writes save base64 JSON with the Swift key names, a TIMESTAMP modified and the right record names', async () => {
  const ck = new MockCK();
  const p = makePhone(ck);
  await settle(p);
  clock += 60000;
  p.model.logNappy('Poo');
  p.model.addWeight(3100, 1797000000000);
  p.model.startFeed();
  await settle(p);
  const nappy = p.model.data.log[0];
  const json = JSON.parse(ck.json(nappy.id));
  assert.deepEqual(Object.keys(json), ['id', 'type', 'ts', 'kind', 'note']);
  assert.deepEqual(json, { id: nappy.id, type: 'diaper', ts: clock, kind: 'Poo', note: '' });
  const rec = ck.records.get(nappy.id);
  assert.equal(rec.recordType, 'Entry');
  assert.deepEqual(rec.fields.modified, { value: clock, type: 'TIMESTAMP' });
  assert.equal(rec.fields.json.type, 'BYTES');
  const w = p.model.data.weights[0];
  assert.equal(ck.records.get('w-' + w.id).recordType, 'Weight');
  assert.deepEqual(JSON.parse(ck.json('w-' + w.id)), { id: w.id, ts: 1797000000000, grams: 3100 });
  assert.equal(ck.records.get('timers').recordType, 'Timers');
  assert.equal(ck.json('timers'), JSON.stringify({ feed: { start: clock, segs: [{ side: 'Left', start: clock }] } }));
  // A saved call carried the zone (with the owner) for the shared database
  const save = ck.calls.find(c => c[0] === 'saveRecords');
  assert.deepEqual(save[2].zoneID, ck.zoneID);
  assert.equal(p.sync.pendingCount(), 0);

  // Finishing the feed writes the feed entry and clears the timers record to {}
  clock += 5 * 60000;
  p.model.finishFeed(clock, 'settled', null);
  await settle(p);
  assert.equal(ck.json('timers'), '{}');
  const feed = p.model.data.log.find(e => e.type === 'feed');
  assert.deepEqual(Object.keys(JSON.parse(ck.json(feed.id))), ['id', 'type', 'ts', 'end', 'mins', 'side', 'cue', 'note']);
});

test('remote delete removes the entry here; a local delete removes the record', async () => {
  const ck = new MockCK({ pageSize: 2 });
  ck.iosSave('Entry', 'a1', '{"id":"a1","type":"diaper","ts":1797000000000,"kind":"Wee","note":""}', 1797000000000);
  ck.iosSave('Entry', 'a2', '{"id":"a2","type":"diaper","ts":1797000100000,"kind":"Wee","note":""}', 1797000100000);
  ck.iosSave('Entry', 'a3', '{"id":"a3","type":"diaper","ts":1797000200000,"kind":"Poo","note":""}', 1797000200000);
  ck.iosSave('Weight', 'w-k1', '{"id":"k1","ts":1797000000000,"grams":3000}', 1797000000000);
  const p = makePhone(ck);
  await settle(p);
  assert.equal(p.model.data.log.length, 3, 'paged fetch (moreComing) got everything');
  ck.iosDelete('a2');
  ck.iosDelete('w-k1');
  await settle(p);
  assert.deepEqual(p.model.data.log.map(e => e.id), ['a1', 'a3']);
  assert.deepEqual(p.model.data.weights, []);
  clock += 1000;
  p.model.remove('a3');
  await settle(p);
  assert.ok(!ck.records.has('a3'));
  assert.ok(ck.calls.some(c => c[0] === 'forceDelete' && c[1].includes('a3')));
  assert.equal(p.sync.pendingCount(), 0);
});

test('conflict: the newer `modified` wins either way', async () => {
  const ck = new MockCK();
  ck.iosSave('Entry', 'e1', '{"id":"e1","type":"diaper","ts":1797000000000,"kind":"Wee","note":""}', 1797000000000);
  const p = makePhone(ck);
  await settle(p);

  // 1) The iPhone changes e1 at T+10s, the web changes it at T+20s without having fetched: web is newer and wins.
  ck.iosSave('Entry', 'e1', '{"id":"e1","type":"diaper","ts":1797000000000,"kind":"Poo","note":""}', clock + 10000);
  clock += 20000;
  p.model.update(Object.assign({}, p.model.data.log[0], { kind: 'Both' }));
  await p.sync.run('push');
  assert.equal(JSON.parse(ck.json('e1')).kind, 'Both');
  assert.equal(ck.records.get('e1').fields.modified.value, clock);
  assert.ok(ck.calls.some(c => c[0] === 'fetchRecords'), 'fetched the server copy after CONFLICT');

  // 2) The web changes e1 at T, the iPhone changed it later (T+30s) but the web has not fetched: server wins.
  clock += 1000;
  const webTime = clock;
  ck.iosSave('Entry', 'e1', '{"id":"e1","type":"diaper","ts":1797000000000,"kind":"Wee","note":"from iPhone"}', webTime + 30000);
  p.model.update(Object.assign({}, p.model.data.log[0], { kind: 'Poo' }));
  await p.sync.run('push');
  assert.equal(JSON.parse(ck.json('e1')).note, 'from iPhone', 'server copy untouched');
  assert.equal(p.model.data.log[0].note, 'from iPhone', 'web adopted the newer server copy');
  assert.equal(p.model.data.log[0].kind, 'Wee');
  assert.equal(p.sync.pendingCount(), 0);
});

test('fetch while a local change is waiting: local newer change is kept (localWins)', async () => {
  const ck = new MockCK();
  ck.iosSave('Entry', 'e1', '{"id":"e1","type":"diaper","ts":1797000000000,"kind":"Wee","note":""}', 1797000000000);
  const p = makePhone(ck);
  await settle(p);
  ck.offline = true;
  clock += 5000;
  p.model.update(Object.assign({}, p.model.data.log[0], { kind: 'Both' }));
  await p.sync.fetchNow();
  assert.equal(p.sync.status.state, 'offline');
  assert.equal(p.sync.pendingCount(), 1);
  // Reload while offline: the queue survives in storage
  const again = makePhone(ck, p.storage);
  assert.equal(again.sync.pendingCount(), 1);
  assert.equal(again.model.data.log[0].kind, 'Both');
  ck.offline = false;
  await settle(again);
  assert.equal(JSON.parse(ck.json('e1')).kind, 'Both');
  assert.equal(again.model.data.log[0].kind, 'Both');
});

test('two-feed clash: earliest-started feed wins on both phones', async () => {
  // a) The iPhone started first: the web takes it and says so.
  let ck = new MockCK();
  let p = makePhone(ck);
  await settle(p);
  const iosStart = clock - 120000;
  ck.iosSave('Timers', 'timers', JSON.stringify({ feed: { start: iosStart, segs: [{ side: 'Right', start: iosStart }] } }), iosStart);
  clock += 1000;
  p.model.startFeed(); // web starts later, then fetches straight away
  await settle(p);
  await settle(p);
  assert.equal(p.model.data.timers.feed.start, iosStart, 'web adopted the earlier feed');
  assert.match(p.model.toast.text, /^A feed was already running from the other phone, since \d+:\d\d (am|pm)$/);
  assert.equal(JSON.parse(ck.json('timers')).feed.start, iosStart, 'server keeps the earlier feed');

  // b) The web started first, the iPhone later (and saved after the web's last fetch): the web keeps its own and resends it.
  ck = new MockCK();
  p = makePhone(ck);
  await settle(p);
  clock += 1000;
  const webStart = clock;
  p.model.startFeed();
  await p.sync.chain; // web's timers is on the server now
  const laterIos = webStart + 30000;
  ck.iosSave('Timers', 'timers', JSON.stringify({ feed: { start: laterIos, segs: [{ side: 'Left', start: laterIos }] } }), laterIos);
  clock = laterIos + 5000;
  await settle(p);
  await settle(p);
  assert.equal(p.model.data.timers.feed.start, webStart, 'web kept its earlier feed');
  assert.equal(JSON.parse(ck.json('timers')).feed.start, webStart, 'and sent it back so the iPhone takes it');
  assert.ok(!p.model.toast || !/already running/.test(p.model.toast.text));
});

test('duplicate sleeps with the same start are deduped to the smallest id, and the drop is sent', async () => {
  const ck = new MockCK();
  const p = makePhone(ck);
  await settle(p);
  p.model.applyRemote({ entries: [{ id: 'zzz9', type: 'sleep', ts: 1797000000000, end: 1797003600000, note: '' }], deletedEntryIDs: [], weights: [], deletedWeightIDs: [], timers: null });
  ck.iosSave('Entry', 'zzz9', '{"id":"zzz9","type":"sleep","ts":1797000000000,"end":1797003600000,"note":""}', 1797003600000);
  ck.iosSave('Entry', 'aaa1', '{"id":"aaa1","type":"sleep","ts":1797000000000,"end":1797003600000,"note":""}', 1797003600000);
  await settle(p);
  await settle(p);
  assert.deepEqual(p.model.data.log.map(e => e.id), ['aaa1']);
  assert.ok(!ck.records.has('zzz9'), 'the duplicate was deleted on the server too');
});

test('expired sync token falls back to a full fetch', async () => {
  const ck = new MockCK();
  ck.iosSave('Entry', 'e1', '{"id":"e1","type":"diaper","ts":1797000000000,"kind":"Wee","note":""}', 1797000000000);
  const p = makePhone(ck);
  await settle(p);
  ck.iosSave('Entry', 'e2', '{"id":"e2","type":"diaper","ts":1797000500000,"kind":"Wee","note":""}', 1797000500000);
  ck.expireTokensBefore = 999;
  await settle(p);
  assert.deepEqual(p.model.data.log.map(e => e.id).sort(), ['e1', 'e2']);
});

test('no KipLog zone: clear status, nothing written', async () => {
  const ck = new MockCK({ noZone: true });
  const p = makePhone(ck);
  await settle(p);
  assert.equal(p.sync.status.state, 'nozone');
  p.model.logNappy('Wee');
  await settle(p);
  assert.ok(!ck.calls.some(c => c[0] === 'saveRecords'));
  assert.equal(p.sync.pendingCount(), 1, 'kept until a zone is found');
});

test('buildRecord drops values that are absent and omits nil keys', () => {
  const data = { log: [{ id: 'x', type: 'sleep', ts: 1, end: 2, note: '', side: undefined, cue: null }], weights: [], timers: {} };
  const r = buildRecord('x', data, 5, 'tag1');
  assert.equal(Buffer.from(r.fields.json.value, 'base64').toString(), '{"id":"x","type":"sleep","ts":1,"end":2,"note":""}');
  assert.equal(r.recordChangeTag, 'tag1');
  assert.equal(buildRecord('gone', data, 5), null);
  assert.equal(Buffer.from(buildRecord('timers', data, 5).fields.json.value, 'base64').toString(), '{}');
});
