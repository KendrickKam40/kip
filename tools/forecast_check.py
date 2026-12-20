"""Independent Python port of Core/Engine.swift (sessions, forecast, tune) used to spot-check the web engine
on the real export. Run with TZ=Australia/Sydney. Prints the tuned settings and the forecast at a given time."""
import json, math, os, sys, time

MIN, DAY = 60000.0, 86400000.0
BANDS = [0, 14, 28, 60, 120]
Q = [
    [[30, 54, 137, 174, 202, 219, 233, 255, 271, 285], [54, 60, 67, 75, 87, 135, 146, 154, 188, 243], [37, 41, 50, 56, 67, 69, 75, 81, 131, 177], [31, 34, 42, 50, 67, 104, 168, 251, 341, 575]],
    [[44, 66, 76, 101, 150, 166, 190, 208, 210, 241], [35, 44, 57, 76, 80, 89, 97, 154, 182, 193], [31, 41, 44, 52, 83, 102, 117, 129, 153, 181], [32, 41, 50, 104, 159, 180, 213, 230, 271, 353]],
    [[77, 108, 134, 158, 164, 169, 189, 200, 205, 236], [33, 39, 50, 60, 64, 76, 91, 103, 130, 221], [33, 40, 49, 60, 68, 81, 95, 106, 148, 212], [36, 55, 63, 69, 113, 237, 272, 288, 341, 404]],
    [[38, 88, 114, 128, 141, 166, 178, 195, 224, 251], [34, 41, 50, 63, 88, 99, 110, 121, 140, 189], [35, 49, 66, 80, 90, 105, 118, 130, 153, 201], [38, 55, 81, 106, 326, 445, 503, 548, 573, 614]],
    [[36, 44, 63, 97, 133, 157, 205, 243, 308, 426], [38, 50, 60, 73, 87, 101, 117, 138, 173, 254], [35, 47, 58, 71, 85, 98, 118, 142, 176, 259], [34, 47, 59, 78, 112, 305, 444, 510, 552, 608]],
]

def hour_of(t):
    lt = time.localtime(t / 1000.0)
    return lt.tm_hour + lt.tm_min / 60.0

def feed_end(e):
    if e.get('end'):
        return e['end']
    return e['ts'] + (e.get('mins') or 0) * MIN

def sessions(log):
    feeds = sorted([e for e in log if e['type'] == 'feed'], key=lambda e: e['ts'])
    out = []
    for e in feeds:
        s, en = e['ts'], feed_end(e)
        if out and s - out[-1]['end'] < 30 * MIN:
            L = out[-1]
            L['end'] = max(L['end'], en); L['dur'] += (en - s) / MIN; L['side'] = e.get('side') or ''
            if e.get('cue'): L['cue'] = e['cue']
        else:
            out.append({'start': s, 'end': en, 'dur': (en - s) / MIN, 'side': e.get('side') or '', 'cue': e.get('cue') or ''})
    return out

def prior_q(t, log):
    age = (t - min(e['ts'] for e in log)) / DAY + 1.5  # no birthday set
    bi = max(i for i, b in enumerate(BANDS) if age >= b)
    return Q[bi][int(hour_of(t) // 6) % 4]

def forecast(S, n, now, log, p):
    L = S[n - 1]
    el = max(0.0, (now - L['end']) / MIN)
    hL = hour_of(L['end']); lnL = math.log(L['dur'] + 1)
    items = []
    for j in range(n - 1):
        g = (S[j + 1]['start'] - S[j]['end']) / MIN
        if g > 720 or g <= 0: continue
        age = (L['end'] - S[j]['end']) / DAY
        dh = abs(hour_of(S[j]['end']) - hL)
        if dh > 12: dh = 24 - dh
        dd = math.log(S[j]['dur'] + 1) - lnL
        items.append((g, 0.5 ** (age / p['hl']) * math.exp(-dh * dh / p['tod']) * math.exp(-dd * dd / p['len'])))
    for v in prior_q(L['end'], log):
        items.append((v, p['pw'] / 10))
    rem = sorted([(v - el, w) for v, w in items if v > el], key=lambda x: x[0])
    tot = sum(w for _, w in rem)
    if not rem or tot <= 0:
        return {'overdue': True, 'el': el}
    def q(pp):
        c = 0
        for v, w in rem:
            c += w
            if c >= pp * tot: return v
        return rem[-1][0]
    r = {'overdue': False, 'el': el, 'q10': q(.1), 'q25': q(.25), 'q50': q(.5), 'q75': q(.75), 'q90': q(.9), 'p60': sum(w for v, w in rem if v <= 60) / tot}
    c = p.get('c', 1) or 1
    if c != 1:
        for k in ('q10', 'q25', 'q75', 'q90'):
            r[k] = max(0, r['q50'] + c * (r[k] - r['q50']))
    return r

def replay(S, p, frm, log):
    loss, k, sc = 0.0, 0, []
    for i in range(frm, len(S) - 1):
        g = (S[i + 1]['start'] - S[i]['end']) / MIN
        if g > 720 or g <= 0: continue
        f = forecast(S, i + 1, S[i]['end'], log, dict(p, c=1))
        if f['overdue']: continue
        for lv, pt in zip([.1, .25, .5, .75, .9], [f['q10'], f['q25'], f['q50'], f['q75'], f['q90']]):
            d = g - pt
            loss += (lv * d if d >= 0 else (lv - 1) * d) / 5
        k += 1
        sc.append((f['q50'] - g) / max(1, f['q50'] - f['q10']) if g < f['q50'] else (g - f['q50']) / max(1, f['q90'] - f['q50']))
    return (loss / k if k else float('inf')), k, sc

def tune(S, log):
    frm = max(8, len(S) - 121)
    std = {'hl': 10, 'tod': 9, 'len': 0.72, 'pw': 8, 'c': 1}
    l0, n0, sc0 = replay(S, std, frm, log)
    if n0 < 30: return None
    best, bl, bs = dict(std), l0, sc0
    for name, vals in [('hl', [5, 20]), ('tod', [4.5, 18]), ('len', [0.36, 1.44]), ('pw', [4, 16])]:
        for v in vals:
            p = dict(best, c=1); p[name] = v
            l, _, s = replay(S, p, frm, log)
            if l < bl: bl, best, bs = l, p, s
    if bl > l0 * 0.98: best, bl, bs = dict(std), l0, sc0
    s = sorted(bs); c = 1
    if n0 >= 60 and s:
        idx = min(len(s) - 1, max(0, math.ceil(0.8 * len(s)) - 1))
        c = math.floor(min(2, max(0.8, s[idx])) * 100 + 0.5) / 100
    best['c'] = c
    return best, n0

if __name__ == '__main__':
    files, now = sys.argv[1:-1], float(sys.argv[-1])
    log, seen = [], set()
    for f in files:
        for e in json.load(open(f))['log']:
            if e['id'] in seen: continue
            seen.add(e['id']); log.append(e)
    S = sessions(log)
    tuned = tune(S, log)
    p = tuned[0] if tuned else {'hl': 10, 'tod': 9, 'len': 0.72, 'pw': 8, 'c': 1}
    f = forecast(S, len(S), now, log, p)
    print(json.dumps({'entries': len(log), 'sessions': len(S), 'tuned': p, 'forecast': f,
                      'next_feed': time.strftime('%H:%M', time.localtime((now + f.get('q50', 0) * MIN) / 1000))}))
