"""Use a delayed mock RPC and two tabs sharing an account database."""
import asyncio, json, os
from urllib.parse import urlsplit,parse_qs
from playwright.async_api import async_playwright
url=os.environ.get('CONVERSATION_TEST_URL','http://localhost:3000/v2/')
baseline=os.environ.get('REVIEW_BASELINE')=='1'
async def run():
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
        context=await browser.new_context(service_workers='block')
        await context.add_init_script("""sessionStorage.setItem('conversation.v2.account',JSON.stringify({host:'mock.supabase.co',id:'test',key:'sb_publishable_mock'}));
        sessionStorage.setItem('conversation.v2.session',JSON.stringify({access_token:'mock',expires_at:2100000000}));
        const nativeTimeout=window.setTimeout;window.setTimeout=(fn,ms,...args)=>fn.name==='sync'?0:nativeTimeout(fn,ms,...args);""")
        writes=[];remote={};sequence=0
        sent=asyncio.Event();release=asyncio.Event();delay_next=True
        async def endpoint(route):
            nonlocal sequence,delay_next
            req=route.request;u=urlsplit(req.url)
            if req.method=='OPTIONS':result=None
            elif u.path.endswith('conversation_write'):
                q=req.post_data_json;key=(q['b'],q['i']);base=remote.get(key,{}).get('version',0)
                result=-1
                if base==q['base']:
                    sequence+=1;result=base+1;writes.append(q['body'])
                    remote[key]=dict(bucket=q['b'],item=q['i'],version=result,sequence=sequence,payload=q['body'])
                if delay_next:
                    delay_next=False;sent.set();await release.wait()
            else:
                pos=int(parse_qs(u.query)['sequence'][0][3:])
                result=[r for r in remote.values() if r['sequence']>pos]
            await route.fulfill(status=200,content_type='application/json',headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'},body=json.dumps(result))
        await context.route('https://mock.supabase.co/**',endpoint)
        a=await context.new_page();b=await context.new_page()
        for p in [a,b]:await p.goto(url+'#/settings');await p.locator('#sync').wait_for()
        async def edit(text):
            await b.evaluate("""async text=>{const {snapshot,commit}=await import('./js/db.js');const row=(await snapshot()).records.find(r=>r.id==='r')||{id:'r',at:new Date().toISOString(),people:[],tags:[]};await commit([{table:'records',row:{...row,text},remove:text===null}])}""",text)
        async def db():
            return await b.evaluate("""async()=>{const d=await import('./js/db.js');return {queue:await d.cloudRows('queue'),bases:await d.cloudRows('bases'),conflicts:await d.cloudRows('conflicts')}}""")
        async def sync(p):
            await p.locator('#sync').click()
            await p.wait_for_function("()=>!document.querySelector('#syncState').textContent.startsWith('同期中')")
        await edit('first')
        await a.locator('#sync').click();await asyncio.wait_for(sent.wait(),5)
        for text in ['second','third','latest']:await edit(text)
        if not baseline: await b.locator('#sync').click()
        release.set()
        await a.wait_for_function("()=>!document.querySelector('#syncState').textContent.startsWith('同期中')")
        observed=await db()
        if baseline:
            assert observed['queue'][0]['body']['text']=='latest' and not observed['bases']
            await sync(a)
            assert (await db())['conflicts']
            print('2.0.0: queue UUID survived; ACK rolled back base advancement and caused a false conflict')
        else:
            await sync(a);assert writes[-1]['text']=='latest' and not (await db())['conflicts']
            await edit('after ACK');delay_next=True;sent.clear();release.clear()
            await a.locator('#sync').click();await asyncio.wait_for(sent.wait(),5)
            await edit(None);release.set()
            await a.wait_for_function("()=>!document.querySelector('#syncState').textContent.startsWith('同期中')")
            assert (await db())['queue'][0]['body'] is None
            await sync(a);assert writes[-1] is None and not (await db())['queue']
            await edit('after delete ACK');await sync(b)
            assert writes[-1]['text']=='after delete ACK' and not (await db())['conflicts']
            for bucket,item,payload in [('settings','lock',None),('records','invalid',{'id':'invalid','text':'test','at':'2026-01-01','people':['missing'],'tags':[]}),('people','invalid',{'id':'invalid','name':4,'tags':[]})]:
                sequence+=1
                remote['test-invalid']=dict(bucket=bucket,item=item,version=1,sequence=sequence,payload=payload)
                await sync(a)
                assert '同期待機' in await a.locator('#syncState').inner_text()
                assert not await a.evaluate("async()=>{const d=await(await import('./js/db.js')).snapshot();return d.records.some(r=>r.id==='invalid')||d.people.some(r=>r.id==='invalid')}")
                del remote['test-invalid']
            print('PASS delayed ACK, repeated edits, deletion, two tabs and post-ACK edit')
        await browser.close()
asyncio.run(run())
