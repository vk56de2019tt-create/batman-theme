import sys, json; sys.path.insert(0,'tests')
import live_harness as H, re
from playwright.sync_api import sync_playwright
code = open('src/dat-theme-batman.js', encoding='utf-8').read()
with sync_playwright() as p:
    br = p.chromium.launch(); ctx = br.new_context(viewport={'width':1440,'height':900}); page = ctx.new_page()
    def handler(route):
        u = route.request.url
        if u == 'https://discord.test/': return route.fulfill(status=200, content_type='text/html', body=H.PAGE.replace('<div id="app-mount"></div>','<div id="app-mount" style="display:flex;height:100vh;color:#fff;font:16px sans-serif"><div style="width:72px;background:#111"></div><div style="width:240px;background:#181a1f;padding:12px">Channels</div><div style="flex:1;padding:12px">Chat area – sample message text, timestamps and links</div></div>'))
        if 'batman-moon.webp' in u: return route.fulfill(status=200, content_type='image/webp', body=H.WEBP)
        return route.abort()
    ctx.route('**/*', handler); page.goto('https://discord.test/'); page.evaluate(H.MOCK)
    page.evaluate("(src)=>{const module={exports:{}}; new Function('module','window','document',src)(module,window,document); window.__i=new module.exports({}); window.__i.start();}", code)
    page.wait_for_timeout(1500)
    for w,h in ((1366,768),(1920,1080),(3440,1440),(800,900)):
        page.set_viewport_size({'width':w,'height':h}); page.wait_for_timeout(200)
        r = page.evaluate("()=>{const c=getComputedStyle(document.documentElement);return {size:c.backgroundSize,pos:c.backgroundPosition,rep:c.backgroundRepeat,att:c.backgroundAttachment}}")
        print(w,h,r)
    page.set_viewport_size({'width':1440,'height':900}); page.screenshot(path='/tmp/batman_main.png')
    page.keyboard.press('Alt+Shift+T'); page.wait_for_timeout(800)
    dlg = page.evaluate("()=>{const d=document.querySelector('#dat-theme-settings-dialog'); if(!d) return null; const c=getComputedStyle(d); return {bg:c.backgroundColor,opacity:c.opacity,color:c.color}}")
    print('settings dialog', dlg); page.screenshot(path='/tmp/batman_settings.png'); br.close()
