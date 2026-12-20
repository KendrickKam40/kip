import json, base64, sys
from playwright.sync_api import sync_playwright
BASE='http://localhost:8765/index.html'
log=[]; tokens=[]
data=json.load(open('test/real-export.json'))['log'][-40:]
def rec(e):
    b=base64.b64encode(json.dumps(e,separators=(',',':')).encode()).decode()
    return {'recordName':e['id'],'recordType':'Entry','recordChangeTag':'t1','fields':{'json':{'value':b,'type':'BYTES'},'modified':{'value':1797800000000,'type':'TIMESTAMP'}}}
n={'i':0}
def handle(route, req):
    url=req.url; op=url.split('/development/')[1].split('?')[0]
    tok=None
    if 'ckWebAuthToken=' in url: tok=url.split('ckWebAuthToken=')[1].split('&')[0]
    log.append((op,tok))
    h={'Access-Control-Allow-Origin':'*','Access-Control-Expose-Headers':'X-Apple-CloudKit-Web-Auth-Token','Content-Type':'application/json'}
    if req.method=='OPTIONS': return route.fulfill(status=200,headers=h,body='')
    expected = tokens[-1] if tokens else None
    if tok is None or tok!=expected:
        return route.fulfill(status=421,headers=h,body=json.dumps({'serverErrorCode':'AUTHENTICATION_REQUIRED','reason':'request needs authorization','redirectURL':BASE+'?ckWebAuthToken=A%2Bb%2Fc%3D0'}))
    n['i']+=1; new='T%d%%2B'%n['i']; tokens.append(new); h['X-Apple-CloudKit-Web-Auth-Token']=__import__('urllib.parse').parse.unquote(new)
    if op.endswith('users/current'): body={'userRecordName':'_me'}
    elif op.endswith('zones/list'): body={'zones':[{'zoneID':{'zoneName':'KipLog','ownerRecordName':'_wife'}}]}
    elif op.endswith('changes/zone'): body={'zones':[{'zoneID':{'zoneName':'KipLog','ownerRecordName':'_wife'},'syncToken':'s1','moreComing':False,'records':[rec(e) for e in data]}]}
    elif op.endswith('records/modify'):
        ops=json.loads(req.post_data)['operations']; body={'records':[dict(o['record'],recordChangeTag='t2') for o in ops]}
    else: body={}
    route.fulfill(status=200,headers=h,body=json.dumps(body))
tokens.append('A%2Bb%2Fc%3D0')
ok=True
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome'); pg=b.new_page(viewport={'width':390,'height':844})
    errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.route('https://api.apple-cloudkit.com/**',handle)
    pg.route('https://cdn.apple-cloudkit.com/**',lambda r,q:r.abort())
    pg.goto(BASE); pg.wait_for_timeout(1500)
    print('gate visible:',pg.is_visible('#gate'), pg.inner_text('#gate-msg'))
    pg.click('.applebtn'); pg.wait_for_timeout(2500)
    print('url after:',pg.url)
    print('app visible:',pg.is_visible('#app'))
    print('requests:',[(o,t) for o,t in log])
    pg.screenshot(path='/tmp/rest_home.png')
    print('page errors',errs)
    b.close()
