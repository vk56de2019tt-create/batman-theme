"""Audio-lifecycle teardown tests (Work Item A3).

The theme arms a one-shot pointerdown/keydown "unlock" listener to build its
AudioContext lazily, schedules a cleanup timer after each synthesized sound, and
closes the AudioContext on teardown. Before the fix:
  * the unlock listeners were anonymous and never removed, so after the theme was
    disabled a later pointerdown still built a *new* AudioContext that nothing
    would ever close (a real leak across enable/disable cycles);
  * the per-sound cleanup timer was an untracked setTimeout, so it survived
    teardown and fired into a closed context.
These tests drive the real plugin object (window.__inst.stop()) - not a mock.
"""
import json, sys
sys.path.insert(0, 'tests')
from live_harness import Session, run, KEY
from playwright.sync_api import sync_playwright
SRC = sys.argv[1] if len(sys.argv) > 1 else 'src/dat-theme-batman.js'
results = []
def check(name, cond, detail=''):
    results.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ') + name + (('  [%s]' % (detail,)) if detail else ''))

cfg = run(SRC, {})['config']
cfg['preferences']['setupComplete'] = True
SEED = {KEY: {'dat-theme-config': json.dumps(cfg)}}

with sync_playwright() as p:
    # 1) A leaked unlock listener must not survive disable.
    s = Session(p, SRC, seed=SEED)
    try:
        s.start_plugin()
        pre = s.audio_state()
        check('A3 setup: AudioContext stays lazy (none built before any interaction)', pre['count'] == 0, pre)
        s.stop_plugin()
        s.dispatch_pointerdown()
        after = s.audio_state()
        check('A3 disabled theme: unlock pointerdown listener is detached (no orphan AudioContext)',
              after['count'] == pre['count'], (pre, after))
    except Exception as e:
        check('A3-listener did not complete (test step raised)', False, repr(e)[:140])
    finally:
        s.close()

    # 2) Teardown must cancel the per-sound cleanup timer and close the context.
    s = Session(p, SRC, seed=SEED)
    try:
        s.start_plugin()
        s.dispatch_pointerdown()
        built = s.audio_state()
        check('A3 unlock creates the AudioContext on first interaction', built['count'] == 1, built)
        s.open_settings()
        s.page.evaluate("()=>{const v=document.querySelector('#dt-audio-volume'); v.value='55'; v.dispatchEvent(new Event('change',{bubbles:true}));}")
        s.page.wait_for_timeout(120)
        scheduled = s.pending_timers(1600, 1600)
        check('A3 a theme sound scheduled its 1600 ms bus-cleanup timer', scheduled >= 1, scheduled)
        s.stop_plugin()
        leftover = s.pending_timers(1600, 1600)
        check('A3 teardown cancels the pending sound-cleanup timer (no orphan setTimeout)', leftover == 0, leftover)
        closed = s.audio_state()
        check('A3 teardown closes the AudioContext', closed['closed'] >= 1 and all(x == 'closed' for x in closed['states']), closed)
        check('A3 no page errors', not s.real_errors(), s.real_errors()[:4])
    except Exception as e:
        check('A3-timer did not complete (test step raised)', False, repr(e)[:140])
    finally:
        s.close()

print('\n%d/%d passed' % (sum(c for _, c in results), len(results)))
with open('tests/audio_lifecycle_results.json', 'w', encoding='utf-8') as output:
    json.dump(results, output, indent=1)
sys.exit(0 if all(c for _, c in results) else 1)
