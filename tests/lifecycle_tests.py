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

print('\n%d/%d passed' % (sum(c for _, c in results), len(results)))
json.dump(results, open('tests/lifecycle_results.json', 'w'), indent=1)
sys.exit(0 if all(c for _, c in results) else 1)
