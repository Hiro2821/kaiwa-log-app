"""Two disposable browsers, with the Auth and PostgREST endpoints simulated locally."""
import json
import os
from urllib.parse import parse_qs,urlsplit
from playwright.sync_api import sync_playwright,expect
url=os.getenv('CONVERSATION_TEST_URL','http://localhost:3000/v2/')
records={}
seq=0
def endpoint(route):
    global seq
    req=route.request
    path=urlsplit(req.url)
    headers={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'POST, GET, OPTIONS'}
    result=None
    if req.method=='OPTIONS':
        route.fulfill(status=204,headers=headers)
        return
    if path.path.endswith('/token'):
        result={'user':{'id':'synthetic-owner'},'access_token':'synthetic-session','refresh_token':'synthetic-refresh','expires_at':2100000000}
    elif path.path.endswith('/conversation_changes'):
        since=int(parse_qs(path.query)['sequence'][0][3:])
        result=sorted((r for r in records.values() if r['sequence']>since),key=lambda r:r['sequence'])
    elif path.path.endswith('/conversation_write'):
        body=req.post_data_json
        key=(body['b'],body['i'])
        version=records.get(key,{}).get('version',0)
        if version==body['base']:
            seq+=1
            result=version+1
            records[key]={'sequence':seq,'version':result,'bucket':key[0],'item':key[1],'payload':body['body']}
        else:
            result=-1
    route.fulfill(status=200,content_type='application/json',headers=headers,body=json.dumps(result))
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    def device():
        ctx=b.new_context(service_workers='block')
        ctx.route('https://synthetic.supabase.co/**',endpoint)
        p=ctx.new_page()
        p.goto(url+'#/settings')
        p.locator('#cloud summary').click()
        for field,val in [('host','synthetic.supabase.co'),('key','sb_publishable_mock'),('email','anon@example.invalid'),('password','synthetic')]:
            p.locator('[name="'+field+'"]').fill(val)
        p.locator('#cloud button').click()
        expect(p.locator('#sync')).to_be_visible()
        return ctx,p
    def flush(p):
        p.goto(url+'#/settings')
        p.locator('#sync').click()
        expect(p.locator('#syncState')).to_contain_text('同期済み')
    ca,a=device()
    a.goto(url+'#/new')
    a.locator('[name=text]').fill('同期の架空本文')
    a.locator('#submit').click()
    expect(a.locator('h1')).to_have_text('同期の架空本文')
    view=a.url
    flush(a)
    assert len(records)==1
    cb,bp=device()
    flush(bp)
    bp.goto(view)
    expect(bp.locator('h1')).to_have_text('同期の架空本文')
    cb.set_offline(True)
    bp.goto(view.replace('/view/','/edit/'))
    bp.locator('[name=text]').fill('端末乙のオフライン編集')
    bp.locator('#submit').click()
    expect(bp.locator('h1')).to_have_text('端末乙のオフライン編集')
    a.goto(view.replace('/view/','/edit/'))
    a.locator('[name=text]').fill('端末甲の編集')
    a.locator('#submit').click()
    expect(a.locator('h1')).to_have_text('端末甲の編集')
    flush(a)
    cb.set_offline(False)
    bp.goto(url+'#/settings')
    bp.locator('#sync').click()
    expect(bp.locator('#syncState')).to_contain_text('競合')
    conflicts=bp.evaluate("""async()=>{const {cloudRows}=await import('./js/db.js');return cloudRows('conflicts')}""")
    assert conflicts[0]['local']['text']=='端末乙のオフライン編集'
    assert conflicts[0]['remote']['text']=='端末甲の編集'
    b.close()
    print('PASS simulated Auth + two devices, offline queue, concurrent body retention')
