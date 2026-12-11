"""Regression tests for the disable/re-enable wallpaper race. They drive the REAL settings control
(#dt-reset-enabled, "Disable theme"/"Enable theme"). They do not call plugin stop()/start().
Mocked BetterDiscord API in real Chromium - not real Discord."""
import json, sys
sys.path.insert(0, 'tests')
from live_harness import Session, run, KEY
from playwright.sync_api import sync_playwright
SRC = sys.argv[1] if len(sys.argv) > 1 else 'src/dat-theme-batman.js'
results = []
def check(name, cond, detail=''):
    results.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ') + name + (('  [%s]' % (detail,)) if detail else ''))
is_batman = lambda t: 'batman-moon.webp' in t

# seed: fresh Batman config with setup completed (so the welcome panel does not cover the controls)
cfg = json.loads(run(SRC, {})['config']) if False else run(SRC, {})['config']
cfg['preferences']['setupComplete'] = True
SEED = {KEY: {'dat-theme-config': json.dumps(cfg)}}
TOGGLE = '#dt-reset-enabled'

def ui_toggle_off_on(s):
    s.click(TOGGLE); off_label = s.page.inner_text(TOGGLE); theme_off = s.page.evaluate("()=>document.documentElement.getAttribute('data-dat-theme-owner-version')!==null")
    s.click(TOGGLE); on_label = s.page.inner_text(TOGGLE)
    return off_label, on_label

with sync_playwright() as p:
    # L1: disable during a pending DECODE; old decode resolves (success) BEFORE the new one
    s = Session(p, SRC, seed=SEED, hold_decode=True)
    try:
        s.start_plugin(); st = s.decode_state()
        check('L1 setup: Batman load reached decode, decode held, wallpaper not yet applied', st == {'decodes': 1, 'srcSets': 1} and not is_batman(s.token()), st)
        off, on = ui_toggle_off_on(s)
        check('L1 UI control toggled: Enable theme shown while off, Disable theme after re-enable', off == 'Enable theme' and on == 'Disable theme', (off, on))
        st = s.decode_state()
        check('L1 re-enable starts a NEW attempt (second image load + decode)', st == {'decodes': 2, 'srcSets': 2}, st)
        s.resolve_decode(0)
        check('L1 stale decode success does NOT apply the wallpaper', not is_batman(s.token()), s.token()[-40:])
        s.resolve_decode(1)
        check('L1 new attempt completes: Batman wallpaper appears', is_batman(s.token()), s.token()[-40:])
        check('L1 no page errors', not s.real_errors(), s.real_errors())
    except Exception as e: check('L1 did not complete (test step raised)', False, repr(e)[:110])
    finally: s.close()

    # L2: old decode FAILS after the new attempt already succeeded -> must not clear the wallpaper
    s = Session(p, SRC, seed=SEED, hold_decode=True)
    try:
        s.start_plugin(); ui_toggle_off_on(s)
        s.resolve_decode(1)
        check('L2 new attempt applied Batman', is_batman(s.token()), s.token()[-40:])
        s.reject_decode(0)
        check('L2 late stale decode FAILURE cannot overwrite the new result', is_batman(s.token()), s.token()[-40:])
    except Exception as e: check('L2 did not complete (test step raised)', False, repr(e)[:110])
    finally: s.close()

    # L3: disable BEFORE the image load event (response held)
    s = Session(p, SRC, seed=SEED, hold_load=True)
    try:
        s.start_plugin()
        check('L3 setup: Batman request in flight, no load event yet', len(s.held) == 1 and s.decode_state()['srcSets'] == 1 and not is_batman(s.token()), (len(s.held), s.decode_state()))
        off, on = ui_toggle_off_on(s)
        check('L3 re-enable starts a NEW image attempt', s.decode_state()['srcSets'] == 2, s.decode_state())
        s.release_held(); s.page.wait_for_timeout(1500)
        check('L3 after the responses arrive, Batman wallpaper appears', is_batman(s.token()), s.token()[-40:])
        check('L3 no page errors', not s.real_errors(), s.real_errors())
    except Exception as e: check('L3 did not complete (test step raised)', False, repr(e)[:110])
    finally: s.close()

    # L4: dedup preserved - a COMPLETED wallpaper is not reloaded by a plain disable/enable
    s = Session(p, SRC, seed=SEED)
    try:
        s.start_plugin(); before = s.decode_state()['srcSets']
        ui_toggle_off_on(s); s.page.wait_for_timeout(800)
        check('L4 completed wallpaper: disable/enable does not start another load', s.decode_state()['srcSets'] == before == 1 and is_batman(s.token()), (before, s.decode_state()))
    except Exception as e: check('L4 did not complete (test step raised)', False, repr(e)[:110])
    finally: s.close()

    # L5: Discord can replace the root's entire inline style. The body mirror keeps
    # the theme alive, but plugin stop() must still remove every mirrored token.
    s = Session(p, SRC, seed=SEED)
    try:
        s.start_plugin()
        before = s.page.evaluate("""()=>{const b=document.body;return {
          wallpaper:b.style.getPropertyValue('--md-wallpaper'),
          outline:b.style.getPropertyValue('--dt-text-outline-color'),
          canvas:b.style.getPropertyValue('--dt-canvas')
        }}""")
        s.page.evaluate("()=>document.documentElement.setAttribute('style','font-size:100%;')")
        root_wallpaper = s.page.evaluate("()=>document.documentElement.style.getPropertyValue('--md-wallpaper')")
        s.stop_plugin()
        after = s.page.evaluate("""()=>{const b=document.body;return {
          wallpaper:b.style.getPropertyValue('--md-wallpaper'),
          outline:b.style.getPropertyValue('--dt-text-outline-color'),
          canvas:b.style.getPropertyValue('--dt-canvas'),
          managedStyles:document.querySelectorAll('#dat-theme-style,#dat-theme-core,#dat-theme-extra,#dat-theme-theme-engine').length
        }}""")
        check('L5 setup: root rewrite leaves the body mirror intact while the root token is gone',
          is_batman(before['wallpaper']) and before['outline'] == '#C9A400' and bool(before['canvas']) and not root_wallpaper,
          (before, root_wallpaper))
        check('L5 plugin stop removes the body mirror after a root-style rewrite',
          not after['wallpaper'] and not after['outline'] and not after['canvas'] and after['managedStyles'] == 0,
          after)
    except Exception as e: check('L5 did not complete (test step raised)', False, repr(e)[:110])
    finally: s.close()

    # L6: a body value that existed before the plugin started belongs to the host,
    # not to Batman Theme. Stopping the plugin must restore it exactly.
    s = Session(p, SRC, seed=SEED)
    try:
        s.page.evaluate("""()=>{const b=document.body;
          b.style.setProperty('--md-wallpaper','url(\"https://discord.test/original\")');
          b.style.setProperty('--dt-canvas','#123456');
          b.style.setProperty('--discord-owned','keep');
        }""")
        s.start_plugin()
        active = s.page.evaluate("""()=>{const b=document.body;return {
          wallpaper:b.style.getPropertyValue('--md-wallpaper'),
          canvas:b.style.getPropertyValue('--dt-canvas')
        }}""")
        s.stop_plugin()
        stopped = s.page.evaluate("""()=>{const b=document.body;return {
          wallpaper:b.style.getPropertyValue('--md-wallpaper'),
          canvas:b.style.getPropertyValue('--dt-canvas'),
          discordOwned:b.style.getPropertyValue('--discord-owned')
        }}""")
        check('L6 setup: plugin-owned values replaced the pre-existing body values',
          is_batman(active['wallpaper']) and active['canvas'] != '#123456', active)
        check('L6 plugin stop restores pre-existing body values and leaves host values alone',
          stopped['wallpaper'] == 'url(\"https://discord.test/original\")'
          and stopped['canvas'] == '#123456'
          and stopped['discordOwned'] == 'keep', stopped)
    except Exception as e: check('L6 did not complete (test step raised)', False, repr(e)[:110])
    finally: s.close()

print('\n%d/%d passed' % (sum(c for _, c in results), len(results)))
with open('tests/lifecycle_results.json', 'w', encoding='utf-8') as output:
    json.dump(results, output, indent=1)
sys.exit(0 if all(c for _, c in results) else 1)
