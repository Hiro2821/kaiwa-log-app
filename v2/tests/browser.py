"""Run against a disposable local HTTP server. All data is synthetic."""
import os
from playwright.sync_api import sync_playwright, expect

url = os.getenv('CONVERSATION_TEST_URL', 'http://localhost:3000/v2/')
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    ctx = browser.new_context(accept_downloads=True, timezone_id='Asia/Tokyo')
    p = ctx.new_page()
    errors = []
    p.on('pageerror', lambda err: errors.append(str(err)))
    p.on('dialog', lambda dialog: dialog.accept())
    def go(route):
        p.goto(url + '#/' + route)
    def field(name):
        return p.locator('[name="' + name + '"]')
    go('')
    for width in (390,768,1024,1440):
        p.set_viewport_size({'width':width,'height':850})
        expect(p.locator('h1')).to_have_text('Conversation.')
        assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')
    for person in ('架空甲','架空乙'):
        go('profile')
        field('name').fill(person)
        p.get_by_role('button',name='保存',exact=True).click()
        expect(p.locator('h1')).to_have_text(person)
    go('new')
    for c in p.locator('[name=participants]').all():
        c.check()
    field('text').fill('試験のみ。'*800)
    field('title').fill('架空会話')
    expect(p.locator('#draftState')).to_have_text('下書き保存済み')
    p.reload()
    expect(field('title')).to_have_value('架空会話')
    p.locator('summary',has_text='詳細項目').click()
    field('next').fill('テストメモ')
    field('tags').fill('Ａ、試験')
    p.locator('#submit').dblclick()
    expect(p.locator('h1')).to_have_text('架空会話')
    record_url=p.url
    go('search')
    field('q').fill('架空甲 試験')
    expect(p.locator('#result a.row')).to_have_count(1)
    field('q').evaluate('(el)=>el.setSelectionRange(1,1)')
    assert field('q').evaluate('el=>el.selectionStart')==1
    go('calendar')
    expect(p.locator('#daily')).to_contain_text('架空会話')
    go('stats')
    expect(p.locator('main')).to_contain_text('架空乙')
    p.goto(record_url)
    p.locator('#delete').click()
    p.locator('[data-restore]').click()
    expect(p.locator('main')).to_contain_text('ゴミ箱は空')
    go('settings')
    field('theme').select_option('dark')
    expect(p.locator('html')).to_have_attribute('data-theme','dark')
    with p.expect_download() as dl:
        p.locator('#export').click()
    p.locator('#file').set_input_files(dl.value.path())
    p.locator('#apply').click()
    expect(p.locator('#status')).to_contain_text('取り込み完了')
    p.evaluate('navigator.serviceWorker.ready')
    p.reload()
    ctx.set_offline(True)
    p.reload()
    go('new')
    field('text').fill('オフライン記録')
    p.locator('#submit').click()
    expect(p.locator('h1')).to_have_text('オフライン記録')
    ctx.set_offline(False)
    # A stale tab must abort all writes, including an unrelated new record.
    second = ctx.new_page()
    second.goto(url)
    stale = p.evaluate("""async()=>{const {snapshot}=await import('./js/db.js');return (await snapshot()).records[0]}""")
    second.evaluate("""async row=>{const {commit}=await import('./js/db.js');await commit([{table:'records',row:{...row,title:'競合試験'}}])}""",stale)
    outcome = p.evaluate("""async row=>{const {commit,snapshot}=await import('./js/db.js');try{
      await commit([{table:'records',row:{...row,id:'rollback-test',revision:0}},{table:'records',row}]);
      }catch{const d=await snapshot();return !d.records.some(r=>r.id==='rollback-test')&&d.records.find(r=>r.id===row.id).title==='競合試験'}
      return false}""",stale)
    assert outcome
    second.close()
    # Source DB is created by the old app in this disposable context.
    from pathlib import Path
    if (Path(__file__).resolve().parents[2]/'js/db/database.js').exists() or os.getenv('CONVERSATION_LEGACY_URL'):
        old = ctx.new_page()
        old.goto(os.getenv('CONVERSATION_LEGACY_URL',url+'../'))
        old.evaluate("""async()=>{const {addPerson}=await import('./js/db/people.js');const {addRecord}=await import('./js/db/records.js');
          const p=await addPerson({name:'移行専用'});await addRecord({text:'匿名の旧本文',personIds:[p.id],topics:['移行'],nextTimeNotes:[{id:'n',text:'確認',done:true}]})}""")
        old.close()
        go('settings')
        p.locator('#legacy').click()
        expect(p.locator('#preview')).to_contain_text('旧グループ')
        p.locator('#apply').click()
        expect(p.locator('#status')).to_contain_text('取り込み完了')
        go('search')
        field('q').fill('匿名の旧本文')
        expect(p.locator('#result a.row')).to_have_count(1)
    go('settings')
    field('pass').fill('synthetic-test-pass')
    p.locator('#security button').click()
    expect(p.locator('h1')).to_have_text('アプリロック')
    p.reload()
    p.get_by_label('パスフレーズ',exact=True).fill('synthetic-test-pass')
    p.get_by_role('button',name='解除',exact=True).click()
    expect(p.locator('h1')).to_have_text('設定')
    assert not errors,errors
    print('PASS Chromium: 4 widths, 2 people, long text, draft, participants, search, calendar, counts, trash, backup, theme, offline, lock')
    browser.close()
