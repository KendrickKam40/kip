"""UI walk-through in headless Chrome at 390 x 844: demo mode, import the real export, screenshot every screen
in light and dark, and flag layout problems (horizontal overflow, clipped text, overlapping controls).
Run with the folder served on :8765 (python3 -m http.server 8765)."""
import json, os, sys
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
OUT = os.path.join(ROOT, 'test', 'shots')
os.makedirs(OUT, exist_ok=True)
URL = 'http://localhost:8765/index.html'
EXPORT = os.path.join(ROOT, 'test', 'real-export.json')
OLDER = '/home/claude/kipwork/mybaby/log.json'  # earlier export of the same log, carries the weigh-ins

data = json.load(open(EXPORT))
older = json.load(open(OLDER))
last_end = max(e.get('end') or e['ts'] for e in data['log'] + older['log'])
T0 = int(last_end + 70 * 60000)  # 70 minutes after the last thing in the export

CHECK = r'''() => {
  const out = [];
  const W = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > W + 1) out.push('page scrolls sideways: ' + document.documentElement.scrollWidth);
  const vis = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const els = Array.from(document.querySelectorAll('#app *:not(svg *), #sheets *:not(svg *), #gate *:not(svg *)')).filter(vis);
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (r.right > W + 1 && !el.closest('.hchips')) out.push('off right edge: ' + el.tagName + '.' + el.className + ' "' + (el.textContent || '').trim().slice(0, 30) + '" right=' + Math.round(r.right));
    const s = getComputedStyle(el);
    if ((s.overflow === 'hidden' || s.textOverflow === 'ellipsis') && el.scrollWidth > el.clientWidth + 1 && el.children.length === 0)
      out.push('clipped text: ' + el.tagName + '.' + el.className + ' "' + el.textContent.trim().slice(0, 40) + '"');
  }
  const top = document.querySelector('#sheets .sheetwrap:not(.closing):last-child');
  const btns = Array.from(top ? top.querySelectorAll('button, label.kbtn') : document.querySelectorAll('#app:not([hidden]) button, #gate:not([hidden]) button')).filter(vis).filter(b => !b.classList.contains('kipbtn'));
  for (const b of btns) {
    const r = b.getBoundingClientRect();
    if ((r.width < 43.5 || r.height < 43.5) && !b.closest('.seg')) out.push('small target: ' + (b.getAttribute('aria-label') || b.textContent.trim()).slice(0, 30) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
  }
  for (let i = 0; i < btns.length; i++) for (let j = i + 1; j < btns.length; j++) {
    const a = btns[i].getBoundingClientRect(), b = btns[j].getBoundingClientRect();
    if (btns[i].contains(btns[j]) || btns[j].contains(btns[i])) continue;
    const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (ox > 2 && oy > 2) out.push('overlap: ' + (btns[i].getAttribute('aria-label') || btns[i].textContent.trim()).slice(0, 24) + ' / ' + (btns[j].getAttribute('aria-label') || btns[j].textContent.trim()).slice(0, 24));
  }
  return out;
}'''

problems = {}
errors = []

def run(scheme):
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path='/usr/bin/google-chrome')
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, color_scheme=scheme,
                            timezone_id='Australia/Sydney', locale='en-AU', has_touch=True, is_mobile=True,
                            reduced_motion='reduce')
        pg = ctx.new_page()
        pg.on('console', lambda m: errors.append(f'{scheme} console {m.type}: {m.text}') if m.type in ('error', 'warning') else None)
        pg.on('pageerror', lambda e: errors.append(f'{scheme} pageerror: {e}'))
        pg.clock.set_fixed_time(T0 / 1000)
        pg.goto(URL)
        pg.wait_for_selector('#gate:not([hidden])')
        shot(pg, scheme, '00-signin')
        pg.click('text=Try without iCloud')
        pg.wait_for_selector('#app:not([hidden]) .home')
        # Import through Settings like a person would
        pg.click('[aria-label="Settings"]')
        pg.set_input_files('input[data-in="file"]', EXPORT)
        pg.wait_for_function('window.Kip.model.log.length > 500')
        pg.set_input_files('input[data-in="file"]', OLDER)
        pg.wait_for_timeout(300)
        shot(pg, scheme, '09-settings')
        pg.click('#sheets [data-a="close"]')
        pg.wait_for_timeout(400)
        pg.evaluate('window.Kip.model.maybeTune(); window.Kip._setTimeoutRender()')
        pg.wait_for_timeout(1200)
        shot(pg, scheme, '01-home')
        info = pg.evaluate('''() => { const m = window.Kip.model, t = Date.now(), f = m.forecast(t);
            return { f, tuned: m.tuned && m.tuned.params, big: document.querySelector('.big').textContent, sub: document.querySelector('.sub').textContent,
                     bubble: (document.querySelector('.bubble')||{}).textContent || null, n: m.log.length, w: m.weights.length } }''')
        print(scheme, 'home', json.dumps(info))
        # Status detail
        pg.click('.sring[data-k="feed"]')
        pg.wait_for_timeout(400)
        shot(pg, scheme, '10-status-feed')
        pg.click('#sheets [data-a="close"]')
        pg.wait_for_timeout(300)
        # Nappy sheet
        pg.click('[aria-label="Log a nappy"]')
        pg.wait_for_timeout(400)
        shot(pg, scheme, '11-nappy')
        pg.click('#sheets [data-k="Wee"]')
        pg.wait_for_timeout(300)
        shot(pg, scheme, '12-toast-undo')
        # Feeding
        pg.click('.feedbtn')
        pg.wait_for_selector('.timer')
        pg.clock.set_fixed_time((T0 + 7 * 60000 + 12000) / 1000)
        pg.wait_for_timeout(1300)
        pg.click('.side:not(.on) button')
        pg.clock.set_fixed_time((T0 + 11 * 60000 + 40000) / 1000)
        pg.wait_for_timeout(1300)
        shot(pg, scheme, '02-feeding')
        pg.click('[data-a="starttime"]')
        pg.wait_for_timeout(400)
        shot(pg, scheme, '13-starttime')
        pg.click('#sheets [data-a="close"]')
        pg.wait_for_timeout(300)
        pg.click('[data-a="done"]')
        pg.wait_for_timeout(400)
        pg.click('#sheets [data-c="settled"]')
        pg.click('#sheets [data-s="Left"]')
        shot(pg, scheme, '03-feed-ended')
        pg.click('#sheets [data-a="savefeed"]')
        pg.wait_for_timeout(500)
        # Sleep running
        pg.click('[data-a="sleep"]')
        pg.clock.set_fixed_time((T0 + 40 * 60000) / 1000)
        pg.evaluate('window.Kip._setTimeoutRender()')
        pg.wait_for_timeout(600)
        shot(pg, scheme, '04-sleeping')
        # Add sheet
        pg.click('[aria-label="Add an entry"]')
        pg.wait_for_timeout(400)
        shot(pg, scheme, '05-add')
        pg.click('#sheets .seg [data-v="feed"]')
        pg.wait_for_timeout(200)
        shot(pg, scheme, '05b-add-feed')
        pg.click('#sheets [data-a="close"]')
        pg.wait_for_timeout(300)
        # Week, day, edit
        pg.click('[aria-label="Her week"]')
        pg.wait_for_timeout(500)
        shot(pg, scheme, '06-week')
        pg.click('.day >> nth=1')
        pg.wait_for_timeout(500)
        shot(pg, scheme, '07-day')
        pg.click('#sheets .entry .open >> nth=0')
        pg.wait_for_timeout(500)
        shot(pg, scheme, '07b-edit')
        pg.click('#sheets .sheetwrap:last-child [data-a="close"]')
        pg.wait_for_timeout(300)
        pg.click('#sheets .sheetwrap:last-child [data-a="close"]')
        pg.wait_for_timeout(300)
        pg.click('[data-a="summary"]')
        pg.wait_for_timeout(400)
        shot(pg, scheme, '14-summary')
        pg.click('#sheets [data-a="close"]')
        pg.wait_for_timeout(300)
        pg.click('[data-a="back"]')
        pg.wait_for_timeout(300)
        # Patterns
        pg.click('[aria-label="Patterns"]')
        pg.wait_for_timeout(500)
        shot(pg, scheme, '08-patterns')
        pg.evaluate("document.querySelector('.scroll').scrollTop = 2000")
        pg.wait_for_timeout(200)
        shot(pg, scheme, '08b-patterns-bottom')
        pg.click('[data-a="weight"]')
        pg.wait_for_timeout(400)
        shot(pg, scheme, '15-weight')
        pg.click('#sheets [data-a="close"]')
        pg.wait_for_timeout(300)
        # Running bar on Patterns while a feed runs
        pg.click('[data-a="back"]')
        pg.wait_for_timeout(300)
        pg.click('.feedbtn')
        pg.wait_for_timeout(300)
        pg.click('[aria-label="Patterns"]')
        pg.wait_for_timeout(500)
        shot(pg, scheme, '16-runbar')
        b.close()

def shot(pg, scheme, name):
    path = os.path.join(OUT, f'{name}-{scheme}.png')
    pg.wait_for_timeout(250)
    pg.screenshot(path=path)
    issues = pg.evaluate(CHECK)
    if issues:
        problems[f'{name}-{scheme}'] = issues

for scheme in (sys.argv[1:] or ['light', 'dark']):
    run(scheme)
print('PROBLEMS', json.dumps(problems, indent=1))
print('ERRORS', json.dumps(errors, indent=1))
