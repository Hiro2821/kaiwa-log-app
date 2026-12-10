"""Exercise a real SW update against a temporary copy on a loopback port."""
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
import tempfile,shutil,threading
from playwright.sync_api import sync_playwright,expect
with tempfile.TemporaryDirectory() as temp:
    root=Path(__file__).resolve().parents[1]
    copy=Path(temp)/'subfolder'
    shutil.copytree(root,copy)
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=temp))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
        p=browser.new_page()
        url='http://127.0.0.1:'+str(server.server_port)+'/subfolder/'
        p.goto(url+'#/new')
        p.locator('[name=text]').fill('更新の試験')
        p.locator('#submit').click()
        expect(p.locator('h1')).to_have_text('更新の試験')
        p.evaluate('navigator.serviceWorker.ready')
        p.reload()
        sw=copy/'sw.js'
        sw.write_text(sw.read_text().replace('2.0.1-review1','2.0.1-review2')+'\n// separate test build\n')
        # Avoid a stale HTTP last-modified validator for this temporary second build.
        import os,time
        os.utime(sw,(time.time()+3,time.time()+3))
        p.evaluate('async()=>{await (await navigator.serviceWorker.ready).update()}')
        p.wait_for_function('async()=>!!(await navigator.serviceWorker.ready).waiting')
        p.goto(url+'#/settings')
        p.on('dialog',lambda dialog:dialog.accept())
        p.evaluate("navigator.serviceWorker.addEventListener('controllerchange',()=>window.workerChanged=true,{once:true})")
        p.locator('#update').click()
        p.wait_for_function('()=>window.workerChanged===true')
        p.wait_for_function("async()=>(await navigator.serviceWorker.ready).active.state==='activated'")
        p.wait_for_function("async()=>(await caches.keys()).some(k=>k.endsWith('review2'))")
        p.goto(url)
        expect(p.locator('main')).to_contain_text('更新の試験')
        browser.close()
        print('PASS waiting SW, activation, existing record retained')
    server.shutdown()
