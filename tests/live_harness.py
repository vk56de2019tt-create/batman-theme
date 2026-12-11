"""Real-Chromium harness for the Dat Theme plugin with a MOCKED BetterDiscord API.
Not real Discord: no Discord DOM/CSS/CSP, no real BetterDiscord loader. Network is disabled in the
build sandbox, so every image is synthetic. Node's https/dns are stubbed in-page so the plugin's
real custom-wallpaper pipeline (validation, dimension check, blob, decode) can run on a synthetic PNG."""
import base64, io, json, re
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

BATMAN_URL = 'https://raw.githubusercontent.com/vk56de2019tt-create/discord-bg/d4d028b5f04e0ca1b3c7f6ef30c8772ee18e6ffc/batman-moon.webp'
LEGACY_URL = 'https://raw.githubusercontent.com/vk56de2019tt-create/discord-bg/main/desktop.jpeg'
CUSTOM_URL = 'https://example.com/custom.png'
KEY = 'dat-theme-localstorage-v1'

def _img(fmt, size, bg, fg):
    im = Image.new('RGB', size, bg); d = ImageDraw.Draw(im)
    d.ellipse((size[0]//3, size[1]//12, size[0]*2//3, size[1]*3//4), fill=fg)
    b = io.BytesIO(); im.save(b, fmt); return b.getvalue()
WEBP = _img('WEBP', (1600, 900), (6, 6, 8), (235, 235, 240))
JPEG = _img('JPEG', (1600, 900), (200, 210, 230), (250, 240, 200))
PNG = _img('PNG', (1600, 900), (20, 60, 20), (240, 80, 80))
PAGE = '<!doctype html><html><head><title>t</title></head><body><div id="app-mount"></div></body></html>'
# Deterministic clock. The plugin resolves its time-locked appearance windows from
# the real local wall clock, so a suite that runs at 00:30 would see the Catwoman
# window and a suite that runs at 15:00 would not. Pinning "now" makes every run
# identical regardless of when it is executed.
#
# The pin is expressed as a LOCAL wall-clock spec [y, mo, d, h, mi] resolved by
# Chromium itself (which has the full timezone database) against the context's
# timezone_id, so no tzdata is needed on the Python side. The shift is a constant
# offset on Date.now()/no-arg new Date(), so elapsed-time maths (wallpaper
# deadlines, retry budgets) is untouched: the offset cancels out of every
# Date.now() difference. Timers are NOT faked, so the real async paths still run.
CLOCK = """(()=>{
const RealDate = Date;
const spec = window.__clockSpec;
if (!spec) return;
const target = new RealDate(spec[0], spec[1] - 1, spec[2], spec[3], spec[4], spec[5] || 0, 0).getTime();
const offset = target - RealDate.now();
function FakeDate(){
  if (!(this instanceof FakeDate)) return new RealDate(RealDate.now() + offset).toString();
  const args = Array.prototype.slice.call(arguments);
  if (args.length === 0) return new RealDate(RealDate.now() + offset);
  return new (Function.prototype.bind.apply(RealDate, [null].concat(args)))();
}
FakeDate.prototype = RealDate.prototype;
FakeDate.now = function(){ return RealDate.now() + offset; };
FakeDate.parse = RealDate.parse;
FakeDate.UTC = RealDate.UTC;
window.Date = FakeDate;
})()"""
# Default pinned local time: noon on a fixed date, so no time-locked window is
# active unless a test explicitly asks for one. A sixth clock-spec item is an
# optional seconds value (0 by default).
DEFAULT_CLOCK = [2026, 6, 15, 12, 0, 0]
DEFAULT_TIMEZONE = 'America/Chicago'
MOCK = """(()=>{
window.__bd = window.__bdSeed || {};
window.__objUrls = 0; window.__blobs = { created: [], revoked: [] };
const _c = URL.createObjectURL, _r = URL.revokeObjectURL;
URL.createObjectURL = function(){ window.__objUrls++; const u = _c.apply(URL, arguments); window.__blobs.created.push(u); return u; };
URL.revokeObjectURL = function(u){ window.__blobs.revoked.push(String(u)); return _r.apply(URL, arguments); };
window.BdApi = class { constructor(){ this.Data = { load: k => window.__bd[k], save: (k,v) => { window.__bd[k] = v; } }; this.UI = { showToast(){} }; } };
})()"""
# Observes (never alters) Batman image attempts and lets a test hold Image.decode() pending.
HOOKS = """(()=>{
window.__decodes = []; window.__holdDecode = false; window.__batmanSrcSets = 0;
window.__imgs = []; window.__holdBlobLoad = false; window.__heldBlob = [];
const od = HTMLImageElement.prototype.decode;
HTMLImageElement.prototype.decode = function(){ if (window.__holdDecode && /batman-moon|^blob:/.test(this.src)) return new Promise((res, rej) => window.__decodes.push({res, rej, el: this})); return od.call(this); };
const d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
Object.defineProperty(HTMLImageElement.prototype, 'src', { configurable: true, get(){ return d.get.call(this); }, set(v){
  v = String(v);
  if (/batman-moon/.test(v)) { window.__batmanSrcSets++; if (!window.__imgs.includes(this)) window.__imgs.push(this); }
  if (window.__holdBlobLoad && /^blob:/.test(v)) { if (!window.__imgs.includes(this)) window.__imgs.push(this); window.__heldBlob.push({ el: this, v }); return; }
  d.set.call(this, v); } });
// Outstanding long (>=5 s) timers: the wallpaper total-deadline (15 s), request budget (10 s) and fallback (10 s) timers.
window.__longTimers = new Map();
window.__timers = new Map(); // every pending timeout id -> delay, so teardown leaks are observable
const _st = window.setTimeout.bind(window), _ct = window.clearTimeout.bind(window);
window.setTimeout = function(fn, ms){ const rest = Array.prototype.slice.call(arguments, 2);
  const id = _st(function(){ window.__longTimers.delete(id); window.__timers.delete(id); return typeof fn === 'function' ? fn.apply(this, arguments) : undefined; }, ms, ...rest);
  if (Number(ms) >= 5000) window.__longTimers.set(id, Number(ms)); window.__timers.set(id, Number(ms)); return id; };
window.clearTimeout = function(id){ window.__longTimers.delete(id); window.__timers.delete(id); return _ct(id); };
// AudioContext tracker: every context the plugin constructs is recorded so a test can
// prove that teardown actually closes it (and that a leaked unlock listener cannot
// silently build a new one after the theme was disabled).
window.__audioCtx = []; window.__audioClosed = 0;
(()=>{ const RealAC = window.AudioContext || window.webkitAudioContext; if (!RealAC) return;
  function Tracked(){ const c = new RealAC(); window.__audioCtx.push(c);
    const realClose = c.close.bind(c); c.close = function(){ window.__audioClosed++; return realClose(); }; return c; }
  Tracked.prototype = RealAC.prototype;
  window.AudioContext = Tracked; if (window.webkitAudioContext) window.webkitAudioContext = Tracked;
})();
})()"""
NODE_STUB = """(()=>{
window.__nodeReqs = []; window.__holdNode = false; window.__nodeIgnoresDestroy = false;
window.__releaseNode = i => { const r = window.__nodeReqs[i]; if (r && r.deliver) { const f = r.deliver; r.deliver = null; f(); } };
window.require = function(name){
  if (name === 'dns') return { lookup: (h, o, cb) => (typeof o === 'function' ? o : cb)(null, [{ address: '93.184.216.34', family: 4 }]) };
  if (name === 'https') return { request: (target, opts, cb) => {
    const rec = { url: String(target), ended: false, destroyed: false, responded: false, deliver: null }; window.__nodeReqs.push(rec);
    const h = {};
    const deliver = () => { if (rec.destroyed && !window.__nodeIgnoresDestroy) return; window.__nodeGet(rec.url).then(r => {
        if (rec.destroyed && !window.__nodeIgnoresDestroy) return;
        if (!r) { h.error && h.error(new Error('no stub for ' + rec.url)); return; }
        const rh = {}; const resp = { statusCode: r.status, headers: { 'content-type': r.type, 'content-length': String(r.len) }, complete: false,
          on: (e, f) => { rh[e] = f; return resp; }, destroy(){}, resume(){} };
        rec.responded = true; cb(resp); const bytes = Uint8Array.from(atob(r.b64), c => c.charCodeAt(0));
        setTimeout(() => { rh.data && rh.data(bytes); resp.complete = true; rh.end && rh.end(); }, 0);
      }); };
    const req = { on: (e, f) => { h[e] = f; return req; }, setTimeout(){},
      // Like Node: destroy() marks the request dead and later emits 'error' with the supplied error.
      destroy(err){ if (rec.destroyed) return; rec.destroyed = true; queueMicrotask(() => { h.error && h.error(err || new Error('socket hang up')); }); },
      end: () => { rec.ended = true; if (window.__holdNode) rec.deliver = deliver; else deliver(); } };
    return req; } };
  throw new Error('no module ' + name);
};
})()"""

class Session:
    """One Chromium page with the plugin loaded. Used by run() and by the lifecycle tests."""
    def __init__(self, pw, src, seed=None, hold_decode=False, hold_load=False, fail=False, custom=True,
                 clock=None, timezone=None, source_text=None):
        self.code = source_text if source_text is not None else open(src, encoding='utf-8').read()
        self.hits = {'batman': 0, 'legacy': 0, 'custom': 0}; self.urls = []; self.other = []; self.held = []
        self.mode = 'fail' if fail else 'ok'; self.hold_load = hold_load; self.errs = []
        self.clock = list(clock) if clock else list(DEFAULT_CLOCK)
        self.timezone = timezone or DEFAULT_TIMEZONE
        self.br = pw.chromium.launch()
        # timezone_id pins the context's local timezone so 'local time' is the
        # same number on every machine; the CLOCK script then pins the local
        # wall-clock time itself. Together they make the appearance controller
        # deterministic (which locked window, if any, is active).
        self.ctx = self.br.new_context(viewport={'width': 1440, 'height': 900}, timezone_id=self.timezone)
        self.page = self.ctx.new_page()
        self.failed = []; self.page.on('requestfailed', lambda r: self.failed.append((r.url, r.failure)))
        self.page.on('pageerror', lambda e: self.errs.append(str(e)))
        self.page.on('console', lambda m: self.errs.append(m.text) if m.type == 'error' else None)
        self.ctx.route('**/*', self._route)
        self.page.add_init_script('window.__clockSpec = ' + json.dumps(self.clock) + ';')
        self.page.add_init_script(CLOCK)
        if custom:
            self.page.expose_function('__nodeGet', self._node_get); self.page.add_init_script(NODE_STUB)
        self.page.add_init_script(HOOKS)
        if seed is not None: self.page.add_init_script('window.__bdSeed = ' + json.dumps(seed) + ';')
        self.page.goto('https://discord.test/'); self.page.evaluate(MOCK)
        if hold_decode: self.page.evaluate('()=>{window.__holdDecode=true}')
    def _node_get(self, url):
        if url == CUSTOM_URL:
            self.hits['custom'] += 1
            return {'status': 200, 'type': 'image/png', 'len': len(PNG), 'b64': base64.b64encode(PNG).decode()}
        return None
    def _route(self, route):
        u = route.request.url
        if u == 'https://discord.test/': return route.fulfill(status=200, content_type='text/html', body=PAGE)
        if u == BATMAN_URL or u == LEGACY_URL:
            kind = 'batman' if u == BATMAN_URL else 'legacy'; self.hits[kind] += 1; self.urls.append(u)
            if self.mode == 'fail': return route.abort()
            if self.hold_load and kind == 'batman': self.held.append(route); return
            return route.fulfill(status=200, content_type='image/webp' if kind == 'batman' else 'image/jpeg', body=WEBP if kind == 'batman' else JPEG)
        self.other.append(u); return route.abort()
    def release_held(self):
        for r in self.held:
            try: r.fulfill(status=200, content_type='image/webp', body=WEBP)
            except Exception: pass  # that request was already aborted by the page: exactly what the tests look for
        self.held = []
    def start_plugin(self, wait=1500):
        self.page.evaluate("(src)=>{ const module={exports:{}}; new Function('module','window','document', src)(module,window,document); window.__Plugin=module.exports; window.__inst=new module.exports({}); window.__inst.start(); }", self.code)
        self.page.wait_for_timeout(wait)
    def restart_plugin(self, wait=1500):
        self.page.evaluate("()=>{window.__inst.stop(); window.__inst=new window.__Plugin({}); window.__inst.start();}"); self.page.wait_for_timeout(wait)
    def token(self): return self.page.evaluate("()=>document.documentElement.style.getPropertyValue('--md-wallpaper')||''")
    def store(self): return self.page.evaluate("()=>window.__bd")
    def config(self):
        raw = (self.store().get(KEY) or {}).get('dat-theme-config'); return json.loads(raw) if raw else None
    def open_settings(self):
        if not self.page.evaluate("()=>{const o=document.querySelector('#dat-theme-settings-overlay'); return !!o && !o.hidden}"):
            self.page.keyboard.press('Alt+Shift+T'); self.page.wait_for_timeout(500)
    def click(self, sel, wait=500): self.open_settings(); self.page.click(sel); self.page.wait_for_timeout(wait)
    def select_profile(self, pid, wait=1500):
        self.open_settings()
        self.page.evaluate("(pid)=>{const s=document.querySelector('#dt-profile-select'); s.value=pid; s.dispatchEvent(new Event('change',{bubbles:true}));}", pid); self.page.wait_for_timeout(wait)
    def decode_state(self): return self.page.evaluate("()=>({decodes:window.__decodes.length, srcSets:window.__batmanSrcSets})")
    def resolve_decode(self, i): self.page.evaluate("(i)=>window.__decodes[i].res()", i); self.page.wait_for_timeout(500)
    def reject_decode(self, i): self.page.evaluate("(i)=>window.__decodes[i].rej(new Error('stale decode failure'))", i); self.page.wait_for_timeout(500)
    # ---- observation helpers used by the cancellation tests ----
    def long_timers(self): return self.page.evaluate('()=>window.__longTimers.size')
    def node_reqs(self): return self.page.evaluate('()=>window.__nodeReqs.map(r=>({url:r.url,ended:r.ended,destroyed:r.destroyed,responded:r.responded}))')
    def blobs(self): return self.page.evaluate('()=>({created:window.__blobs.created.slice(),revoked:window.__blobs.revoked.slice()})')
    # ---- audio-context helpers used by the audio lifecycle tests ----
    def audio_state(self): return self.page.evaluate("()=>({count: window.__audioCtx.length, closed: window.__audioClosed, states: window.__audioCtx.map(c=>c.state)})")
    def dispatch_pointerdown(self): self.page.evaluate("()=>window.dispatchEvent(new Event('pointerdown'))"); self.page.wait_for_timeout(150)
    def dispatch_keydown(self, key='x'): self.page.evaluate("(k)=>window.dispatchEvent(new KeyboardEvent('keydown',{key:k,bubbles:true}))", key); self.page.wait_for_timeout(150)
    def stop_plugin(self):
        self.page.evaluate("()=>{ if (window.__inst) window.__inst.stop(); }"); self.page.wait_for_timeout(300)
    def pending_timers(self, lo=0, hi=1e9): return self.page.evaluate("([lo,hi])=>Array.from(window.__timers.values()).filter(ms=>ms>=lo&&ms<=hi).length", [lo, hi])
    def imgs(self): return self.page.evaluate("()=>window.__imgs.map(e=>({src:e.getAttribute('src')||'',onload:e.onload!==null,onerror:e.onerror!==null}))")
    def set_flag(self, name, value): self.page.evaluate('([n,v])=>{window[n]=v}', [name, value])
    def release_node(self, i): self.page.evaluate('(i)=>window.__releaseNode(i)', i); self.page.wait_for_timeout(500)
    def release_blob_loads(self):
        self.page.evaluate("()=>{const q=window.__heldBlob; window.__heldBlob=[]; q.forEach(x=>{ Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src').set.call(x.el, x.v); });}"); self.page.wait_for_timeout(600)
    def diagnostics(self):
        self.open_settings()
        # The diagnostics block sits in a collapsed section: use the control's own click handler, read textContent.
        self.page.evaluate("()=>document.querySelector('#dt-diagnostics-refresh').click()"); self.page.wait_for_timeout(300)
        return self.page.evaluate("()=>document.querySelector('#dt-diagnostics-content').textContent")
    def load_active(self): return 'Wallpaper load active: yes' in self.diagnostics()
    def load_method(self):
        import re as _re; m = _re.search(r'Wallpaper load method: (.*)', self.diagnostics()); return m.group(1).strip() if m else ''
    def cancel_button_disabled(self): return self.page.evaluate("()=>document.querySelector('#dt-wallpaper-cancel').disabled")
    def real_errors(self): return [e for e in self.errs if 'ERR_FAILED' not in e and 'Failed to load resource' not in e]
    def close(self): self.br.close()

def run(src, scenario):
    """Back-compat wrapper used by the scenario matrix."""
    with sync_playwright() as p:
        s = Session(p, src, seed=scenario.get('seed'), fail=scenario.get('fail', False))
        try:
            s.start_plugin(scenario.get('wait', 1500))
            out = {'token': s.token(), 'hits': dict(s.hits), 'urls': list(s.urls), 'config': s.config(), 'after': []}
            for step in scenario.get('steps', []):
                if step == 'unfail': s.mode = 'ok'
                elif step == 'restart': s.restart_plugin()
                elif step.startswith('profile:'): s.select_profile(step.split(':', 1)[1])
                out['after'].append({'step': step, 'token': s.token(), 'hits': dict(s.hits)})
            out['createObjectURL_calls'] = s.page.evaluate('()=>window.__objUrls')
            out['errors'] = s.real_errors()[:6]; out['other_requests'] = s.other[:5]; out['bd_store'] = s.store()
            return out
        finally: s.close()
