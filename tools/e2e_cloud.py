"""End-to-end check of the iCloud path in the browser with a fake CloudKit JS (the real server can't be reached
from here). The fake serves the mock database from test/mock-cloudkit.js as container.sharedCloudDatabase,
so the real app.js sign-in glue, the CloudKitDB adapter and sync.js all run unchanged."""
import json, os
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
OUT = os.path.join(ROOT, 'test', 'shots')
URL = 'http://localhost:8765/index.html'
NOW = 1797142501758  # Sun 13 Dec 2026, 5:15 pm in Sydney

MOCK = open(os.path.join(ROOT, 'test', 'mock-cloudkit.js')).read()
FAKE_CK = MOCK + r'''
(function () {
  var ck = new MockCK();
  self.__ck = ck;
  var NOW = %d;
  // What the iPhone already has in the shared zone: a nappy, an earlier feed, and a feed she started 6 minutes ago.
  ck.iosSave('Entry', 'ios1', '{"note":"","id":"ios1","kind":"Wee","ts":' + (NOW - 3 * 3600e3) + ',"type":"diaper"}', NOW - 3 * 3600e3);
  ck.iosSave('Entry', 'ios2', '{"type":"feed","ts":' + (NOW - 2 * 3600e3) + ',"end":' + (NOW - 2 * 3600e3 + 900e3) + ',"mins":15,"side":"Left","note":"","id":"ios2","cue":"settled"}', NOW - 2 * 3600e3 + 900e3);
  ck.iosSave('Timers', 'timers', '{"feed":{"start":' + (NOW - 360e3) + ',"segs":[{"side":"Right","start":' + (NOW - 360e3) + '}]}}', NOW - 360e3);
  ck.addShareRecord();
  var user = { userRecordName: '_dad42', nameComponents: { givenName: 'Kendrick', familyName: '' } };
  var signedIn = sessionStorage.getItem('fakeSignedIn') ? user : null, signInWaiters = [];
  var container = {
    setUpAuth: function () {
      var host = document.getElementById(self.__ckcfg.containers[0].apiTokenAuth.signInButton.id);
      host.innerHTML = '<button id="fake-apple" style="height:44px;padding:0 20px;border-radius:8px;background:#000;color:#fff;border:0;font-weight:600">Sign in with Apple ID</button>';
      document.getElementById('fake-apple').onclick = function () { signedIn = user; sessionStorage.setItem('fakeSignedIn', '1'); signInWaiters.forEach(function (f) { f(user); }); };
      return Promise.resolve(signedIn);
    },
    whenUserSignsIn: function () { return new Promise(function (r) { signInWaiters.push(r); }); },
    whenUserSignsOut: function () { return new Promise(function () { }); },
    sharedCloudDatabase: ck,
    acceptShares: function (ids) { self.__accepted = ids; return Promise.resolve({ results: [] }); }
  };
  self.CloudKit = { configure: function (c) { self.__ckcfg = c; }, getDefaultContainer: function () { return container; } };
  window.dispatchEvent(new Event('cloudkitloaded'));
})();
''' % NOW

results = []
def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (' -- ' + str(detail) if detail and not ok else ''))

with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, timezone_id='Australia/Sydney', has_touch=True, is_mobile=True, service_workers='block')
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('https://cdn.apple-cloudkit.com/ck/2/cloudkit.js', lambda r: r.fulfill(body=FAKE_CK, content_type='text/javascript'))
    pg.route('**/config.js', lambda r: r.fulfill(body=open(os.path.join(ROOT, 'config.js')).read().replace('PASTE_TOKEN_HERE', 'test-token'), content_type='text/javascript'))
    pg.clock.set_fixed_time(NOW / 1000)
    pg.goto(URL)
    pg.wait_for_selector('#fake-apple')
    cfg = pg.evaluate('self.__ckcfg')
    c0 = cfg['containers'][0]
    check('CloudKit.configure gets container, token, persist, button ids, environment',
          c0['containerIdentifier'] == 'iCloud.app.kipbabylog.kip' and c0['apiTokenAuth']['apiToken'] == 'test-token' and c0['apiTokenAuth']['persist'] is True
          and c0['apiTokenAuth']['signInButton']['id'] == 'apple-sign-in-button' and c0['apiTokenAuth']['signOutButton']['id'] == 'apple-sign-out-button'
          and c0['environment'] == 'development', c0)
    pg.screenshot(path=os.path.join(OUT, 'e2e-1-signin.png'))
    pg.click('#fake-apple')
    pg.wait_for_selector('.timer')
    pg.wait_for_function('window.Kip.sync.status.state === "ok"')
    check('signed in: wife\'s running feed shows as the feeding screen', pg.inner_text('.since').startswith('since 5:09 pm'), pg.inner_text('.since'))
    check('timer counts from her start', pg.inner_text('.timer') == '6:00', pg.inner_text('.timer'))
    check('her entries arrived', pg.evaluate('window.Kip.model.log.length') == 2)
    check('share record ignored, nothing echoed back', pg.evaluate('__ck.calls.filter(c => c[0] === "saveRecords").length') == 0)
    pg.screenshot(path=os.path.join(OUT, 'e2e-2-her-feed.png'))
    # Switch side and finish the feed from the web
    pg.clock.set_fixed_time((NOW + 120000) / 1000)
    pg.click('.side:not(.on) button')
    pg.wait_for_timeout(700)
    tj = json.loads(pg.evaluate('__ck.json("timers")'))
    check('side switch reaches iCloud as a Timers record with two segments', len(tj['feed']['segs']) == 2 and tj['feed']['segs'][1]['side'] == 'Left', tj)
    pg.clock.set_fixed_time((NOW + 300000) / 1000)
    pg.click('[data-a="done"]')
    pg.click('#sheets [data-c="asleep"]')
    pg.click('#sheets [data-a="savefeed"]')
    pg.wait_for_selector('.feedbtn')
    pg.wait_for_timeout(800)
    check('finished feed clears the Timers record to {}', pg.evaluate('__ck.json("timers")') == '{}')
    feeds = pg.evaluate('Array.from(__ck.records.values()).filter(r => r.recordType === "Entry").map(r => JSON.parse(__ck.json(r.recordName))).filter(e => e.type === "feed" && e.id !== "ios2")')
    check('two feed entries saved (right then left), cue on the last', len(feeds) == 2 and [f['side'] for f in sorted(feeds, key=lambda f: f['ts'])] == ['Right', 'Left'] and sorted(feeds, key=lambda f: f['ts'])[-1].get('cue') == 'asleep', feeds)
    check('Entry JSON keys in Swift order', all(list(f.keys()) == [k for k in ['id', 'type', 'ts', 'end', 'mins', 'side', 'kind', 'cue', 'sore', 'note'] if k in f] for f in feeds), [list(f.keys()) for f in feeds])
    mods = pg.evaluate('Array.from(__ck.records.values()).filter(r => r.recordType === "Entry" && !r.recordName.startsWith("ios")).map(r => r.fields.modified)')
    check('modified saved as TIMESTAMP ms', all(m['type'] == 'TIMESTAMP' and m['value'] == NOW + 300000 for m in mods), mods)
    # The iPhone logs a nappy; the web picks it up when it comes back to the foreground
    pg.evaluate('__ck.iosSave("Entry", "ios3", JSON.stringify({id: "ios3", type: "diaper", ts: %d, kind: "Poo", note: ""}), %d)' % (NOW + 310000, NOW + 310000))
    pg.evaluate('window.dispatchEvent(new Event("focus"))')
    pg.wait_for_function('window.Kip.model.log.some(e => e.id === "ios3")', timeout=5000)
    check('remote nappy arrives on focus', True)
    # The iPhone deletes the old nappy
    pg.evaluate('__ck.iosDelete("ios1")')
    pg.evaluate('window.Kip.sync.fetchNow()')
    pg.wait_for_function('!window.Kip.model.log.some(e => e.id === "ios1")', timeout=5000)
    check('remote delete removes it here', True)
    # Delete from the web, undo it
    pg.click('.sring[data-k="nappy"]')
    pg.click('#sheets [data-a="seetoday"]')
    pg.wait_for_timeout(400)
    pg.screenshot(path=os.path.join(OUT, 'e2e-3-day.png'))
    pg.click('#sheets .sheetwrap:last-child [data-a="del"] >> nth=0')
    pg.wait_for_timeout(900)
    first = pg.evaluate('window.Kip.model.entriesOnDay(new Date(%d).setHours(0,0,0,0)).length' % NOW)
    gone = pg.evaluate('__ck.records.has("ios3")')
    check('web delete removes the record on iCloud', not gone)
    pg.click('#toast [data-a="undo"]')
    pg.wait_for_timeout(900)
    check('Undo brings it back on iCloud too', pg.evaluate('__ck.records.has("ios3")'))
    pg.click('#sheets .sheetwrap:last-child [data-a="close"]')
    pg.click('#sheets .sheetwrap:last-child [data-a="close"]')
    pg.wait_for_timeout(300)
    pg.click('[aria-label="Settings"]')
    pg.wait_for_timeout(400)
    pg.screenshot(path=os.path.join(OUT, 'e2e-4-settings.png'))
    check('Settings shows the signed-in Apple ID and sync state', 'Signed in as Kendrick' in pg.inner_text('#sheets') and 'Up to date' in pg.inner_text('#sheets'), pg.inner_text('#sheets')[:300])
    check('CloudKit sign-out button lives in Settings', pg.evaluate('!!document.querySelector("#sheets #apple-sign-out-button")'))
    pg.click('#sheets [data-a="close"]')
    pg.wait_for_timeout(300)
    check('sign-out button parked again after Settings closes', pg.evaluate('!!document.querySelector("#ck-holder #apple-sign-out-button")'))
    # Reload: opens from the cache straight away, then catches up
    pg.reload()
    pg.wait_for_selector('.feedbtn')
    check('reload opens from the cached log', pg.evaluate('window.Kip.model.log.length') >= 3)
    check('no page errors', not errs, errs)
    b.close()

print('%d/%d passed' % (sum(1 for r in results if r[1]), len(results)))
