"""Offline restore, mobile viewport flow, composition, lock throttling and timers."""
import os,json
from playwright.sync_api import sync_playwright,expect
url=os.getenv('CONVERSATION_TEST_URL','http://localhost:3000/v2/')
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    ctx=b.new_context(accept_downloads=True,timezone_id='Asia/Tokyo')
    p=ctx.new_page()
    p.on('dialog',lambda d:d.accept())
    def go(route):p.goto(url+'#/'+route)
    def field(k):return p.locator('[name="'+k+'"]')
    go('new')
    field('text').fill('テスト本文')
    p.locator('#submit').click()
    expect(p.locator('h1')).to_have_text('テスト本文')
    record=p.url
    p.evaluate('navigator.serviceWorker.ready')
    p.reload()
    ctx.set_offline(True)
    p.goto(record.replace('/view/','/edit/'))
    field('text').fill('オフライン編集済み')
    p.locator('#submit').click()
    expect(p.locator('h1')).to_have_text('オフライン編集済み')
    go('settings')
    with p.expect_download() as dl:p.locator('#export').click()
    back=json.loads(dl.value.path().read_text())
    back['data']['records'][0]['text']='復元した本文'
    back['data']['records'][0]['title']='復元した本文'
    for mode in ['merge','replace']:
        p.locator('#file').set_input_files({'name':'synthetic.json','mimeType':'application/json','buffer':json.dumps(back).encode()})
        field('mode').select_option(mode)
        p.locator('#apply').click()
        expect(p.locator('#status')).to_contain_text('取り込み完了')
    p.goto(record)
    expect(p.locator('h1')).to_have_text('復元した本文')
    for width in [390,768,1024,1440]:
        p.set_viewport_size({'width':width,'height':850})
        for route,heading in [('people','人物'),('new','会話を記録'),('calendar','カレンダー'),('settings','設定'),('search','全文検索')]:
            go(route)
            expect(p.locator('h1')).to_have_text(heading)
            assert p.evaluate('document.documentElement.scrollWidth<=innerWidth'),(width,route)
    field('q').focus()
    field('q').evaluate("""el=>{el.dispatchEvent(new CompositionEvent('compositionstart'));el.value='復元';
      el.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));el.setSelectionRange(1,1);
      el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));}""")
    expect(p.locator('#result .row')).to_have_count(1)
    assert field('q').evaluate('el=>document.activeElement===el&&el.selectionStart===1')
    go('settings')
    p.clock.install()
    field('pass').fill('synthetic-lock-test')
    field('minutes').fill('1')
    p.locator('#security button').click()
    expect(p.locator('h1')).to_have_text('アプリロック')
    for i in range(5):
        field('pass').fill('synthetic-wrong')
        p.locator('form button').click()
        expect(p.locator('form button')).to_be_enabled()
    field('pass').fill('synthetic-lock-test')
    p.locator('form button').click()
    expect(p.locator('[role=alert]')).to_contain_text('試行制限中')
    p.clock.fast_forward(61000)
    p.locator('form button').click()
    expect(p.locator('h1')).to_have_text('設定')
    p.clock.fast_forward(61000)
    expect(p.locator('h1')).to_have_text('アプリロック')
    assert p.get_by_text('復元した本文',exact=True).count()==0
    b.close()
    print('PASS offline edit, backup merge/replace, 4 widths across 5 screens, synthetic composition, lock cooldown and idle')
