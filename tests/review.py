"""Regression checks for review items A02 through A07 using disposable storage."""
from playwright.sync_api import sync_playwright,expect
import os,json
url=os.getenv('CONVERSATION_TEST_URL','http://localhost:3022/v2/')
with sync_playwright() as w:
 b=w.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 ctx=b.new_context(service_workers='block')
 p=ctx.new_page();other=ctx.new_page()
 for page in [p,other]:page.goto(url+'#/settings')
 other.evaluate("""async()=>{const {commit}=await import('./js/db.js');await commit([
 {table:'people',row:{id:'p',name:'架空',tags:[]}},
 {table:'records',row:{id:'r',title:'確認用',text:'本文',people:['p'],at:new Date().toISOString(),tags:[]}},
 {table:'notes',row:{id:'n',text:'独立メモ',people:['p']}}],true)}""")
 with p.expect_download() as d:p.locator('#export').click()
 assert json.loads(d.value.path().read_text())['data']['records'][0]['id']=='r'
 p.locator('[name=secret]').fill('synthetic-review')
 with p.expect_download() as encrypted:p.locator('#encrypt').click()
 envelope=json.loads(encrypted.value.path().read_text())
 assert p.evaluate("""async box=>(await(await import('./js/cipher.js')).decrypt(box,'synthetic-review')).data.records[0].id""",envelope)=='r'
 p.locator('#file').set_input_files(d.value.path())
 p.on('dialog',lambda dialog:dialog.dismiss())
 with p.expect_download() as before:p.locator('#apply').click()
 assert json.loads(before.value.path().read_text())['data']['records'][0]['id']=='r'
 assert other.evaluate("""async()=>{const {snapshot,commit}=await import('./js/db.js');const old=await snapshot();await commit([{table:'history',row:{id:'added'}}]);try{await commit([{table:'records',row:old.records[0],remove:true}],false,old)}catch{return (await snapshot()).records.length===1}return false}""")
 for route,title in [('record/r','確認用'),('record/r/edit','会話を編集'),('record/new?personId=p','会話を記録'),('people/p','架空')]:
  p.goto(url+'#/'+route);expect(p.locator('h1')).to_have_text(title)
 p.goto(url+'#/search?q=独立')
 p.locator('a[href="#/note/n"]').click()
 expect(p.locator('main')).to_contain_text('独立メモ')
 p.goto(url+'#/settings')
 p.locator('[name=pass]').fill('review-test-only');p.locator('#security button').click()
 expect(p.locator('h1')).to_have_text('アプリロック')
 p.evaluate("""()=>{const original=crypto.subtle.deriveBits.bind(crypto.subtle);crypto.subtle.deriveBits=async(...args)=>{await new Promise(resolve=>window.resumeDigest=resolve);return original(...args)}}""")
 for event in ['manual','background','tab']:
  p.locator('[name=pass]').fill('review-test-only');p.locator('form button').click()
  p.wait_for_function('()=>typeof window.resumeDigest==="function"')
  if event=='manual':p.evaluate("async()=>(await import('./js/lock.js')).lockNow(false)")
  elif event=='tab':other.evaluate("new BroadcastChannel('conversation-lock-v2').postMessage('lock')")
  else:p.evaluate("Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));delete document.hidden")
  expect(p.locator('[name=pass]')).to_have_value('')
  p.evaluate('window.resumeDigest();delete window.resumeDigest');p.wait_for_timeout(400)
  expect(p.locator('h1')).to_have_text('アプリロック')
 for version in [1,2,3]:
  c=b.new_context();q=c.new_page();q.goto(url)
  result=q.evaluate("""async version=>{await new Promise(resolve=>{const r=indexedDB.open('kaiwa-log-db',version);r.onupgradeneeded=()=>{for(const k of ['records','people','groups','settings'])r.result.createObjectStore(k,{keyPath:k==='settings'?'key':'id'})};r.onsuccess=()=>{r.result.close();resolve()}});try{await (await import('./js/migration.js')).readLegacy();return true}catch{return false}}""",version)
  assert result==(version in (1,2));c.close()
 b.close()
 print('PASS backups, stale restore, legacy routes, independent notes, three unlock races and DB versions')
