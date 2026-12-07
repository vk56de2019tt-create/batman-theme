"""Real-Chromium harness for the Dat Theme plugin with a mocked BetterDiscord API.
Not real Discord: no Discord DOM/CSS/CSP. Image bytes are synthetic (network is disabled
in the build sandbox), so this verifies plugin logic, not the real artwork."""
import io, json, sys, re
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

def make_webp():
    im = Image.new('RGB', (1600, 900), (6, 6, 8)); d = ImageDraw.Draw(im)
    d.ellipse((500, 50, 1100, 650), fill=(235, 235, 240)); d.polygon([(800, 250), (700, 600), (900, 600)], fill=(10, 10, 12))
    b = io.BytesIO(); im.save(b, 'WEBP'); return b.getvalue()
WEBP = make_webp()
PAGE = '<!doctype html><html><head><title>t</title></head><body><div id="app-mount"></div></body></html>'
MOCK = """(()=>{
window.__bd = window.__bdSeed || {};
window.__objUrls = 0; const _c = URL.createObjectURL; URL.createObjectURL = function(){ window.__objUrls++; return _c.apply(URL, arguments); };
window.BdApi = class { constructor(){ this.Data = { load: k => window.__bd[k], save: (k,v) => { window.__bd[k] = v; } }; this.UI = { showToast(){} }; } };
})()"""

def run(src, asset_re, scenario):
    code = open(src).read()
    out = {}
    with sync_playwright() as p:
        br = p.chromium.launch(); ctx = br.new_context(viewport={'width': 1440, 'height': 900}); page = ctx.new_page()
        errs = []; page.on('pageerror', lambda e: errs.append(str(e))); page.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        st = {'asset': 0, 'mode': 'ok', 'other': []}
        def handler(route):
            u = route.request.url
            if u == 'https://discord.test/': return route.fulfill(status=200, content_type='text/html', body=PAGE)
            if re.search(asset_re, u):
                st['asset'] += 1
                if st['mode'] == 'fail': return route.abort()
                return route.fulfill(status=200, content_type='image/webp', body=WEBP)
            st['other'].append(u); return route.abort()
        ctx.route('**/*', handler)
        seed = scenario.get('seed')
        if seed is not None: page.add_init_script('window.__bdSeed = ' + json.dumps(seed) + ';')
        page.goto('https://discord.test/'); page.evaluate(MOCK)
        if scenario.get('fail'): st['mode'] = 'fail'
        page.evaluate("(src)=>{ const module={exports:{}}; new Function('module','window','document', src)(module,window,document); window.__Plugin=module.exports; window.__inst=new module.exports({}); window.__inst.start(); }", code)
        page.wait_for_timeout(scenario.get('wait', 1500))
        tok = lambda: page.evaluate("()=>document.documentElement.style.getPropertyValue('--md-wallpaper')||''")
        out['token'] = tok(); out['asset_requests'] = st['asset']
        out['stored_cfg'] = page.evaluate("()=>{const s=window.__bd['dat-theme-localstorage-v1']||{};return s['dat-theme-config']||null}")
        for step in scenario.get('steps', []):
            if step == 'unfail': st['mode'] = 'ok'
            elif step == 'restart':
                page.evaluate("()=>{window.__inst.stop(); window.__inst=new window.__Plugin({}); window.__inst.start();}"); page.wait_for_timeout(1500)
            elif step.startswith('profile:'):
                pid = step.split(':', 1)[1]
                page.keyboard.press('Alt+Shift+T'); page.wait_for_timeout(500)
                page.evaluate("(pid)=>{const s=document.querySelector('#dt-profile-select'); s.value=pid; s.dispatchEvent(new Event('change',{bubbles:true}));}", pid); page.wait_for_timeout(1500)
            out.setdefault('after', []).append({'step': step, 'token': tok(), 'asset_requests': st['asset']})
        out['owned_nodes'] = page.evaluate("()=>document.querySelectorAll('[id^=\"dat-theme\"],[id^=\"dt-\"]').length")
        out['createObjectURL_calls'] = page.evaluate("()=>window.__objUrls")
        out['errors'] = [e for e in errs if 'ERR_FAILED' not in e and 'Failed to load resource' not in e][:6]
        out['other_requests'] = st['other'][:5]
        out['bd_store'] = page.evaluate("()=>window.__bd")
        br.close()
    return out

if __name__ == '__main__':
    src, asset_re, sc = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
    r = run(src, asset_re, sc); r.pop('bd_store', None); r['stored_cfg'] = bool(r['stored_cfg']); print(json.dumps(r, indent=1))
