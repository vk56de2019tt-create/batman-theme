"""Real Chromium regressions for the automatic Catwoman/Joker window boundaries.

The clock is pinned to a fixed local wall-clock spec and the browser timezone is
fixed as well. Timers remain real: the plugin's own one-shot timer must perform
the transition. The observer never invokes sync, preview, or any UI action.
"""
import json
import sys
import time

sys.path.insert(0, 'tests')
from live_harness import Session, run, KEY  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

SRC = sys.argv[1] if len(sys.argv) > 1 else 'src/dat-theme-batman.js'
res = []
TZ = 'America/Chicago'


def check(name, cond, detail=''):
    res.append((name, bool(cond)))
    print(('PASS ' if cond else 'FAIL ') + name + (('  [%s]' % (detail,)) if detail else ''))


def read_state(session):
    return session.page.evaluate("""()=>{
      const root=document.documentElement,body=document.body;
      const inst=window.__inst;
      const runtime=inst&&inst.runtime;
      const appearance=runtime&&runtime.modules&&runtime.modules.AppearanceController&&runtime.modules.AppearanceController.state;
      const engine=runtime&&runtime.modules&&runtime.modules.ThemeEngine;
      const effective=engine&&engine.getEffective&&engine.getEffective();
      return {
        nowMs:Date.now(),
        owner:root.getAttribute('data-dat-theme-owner-version'),
        styles:['dat-theme-style','dat-theme-core','dat-theme-extra','dat-theme-theme-engine'].filter(id=>document.getElementById(id)).length,
        lockedWindow:appearance&&appearance.lockedWindow,
        lockedWindowRange:appearance&&appearance.lockedWindowRange,
        reason:appearance&&appearance.reason,
        timerActive:appearance&&appearance.timerActive,
        nextTransition:appearance&&appearance.nextTransition&&new Date(appearance.nextTransition).toISOString(),
        effectiveProfileId:effective&&effective.id,
        effectiveProfileName:effective&&effective.name,
        wallpaper:body.style.getPropertyValue('--md-wallpaper').trim(),
        outline:getComputedStyle(body).getPropertyValue('--dt-text-outline-color').trim(),
        canvas:body.style.getPropertyValue('--dt-canvas').trim(),
        accent:body.style.getPropertyValue('--dt-accent').trim(),
        highlight:body.style.getPropertyValue('--dt-highlight').trim()
      };
    }""")


def state_at(playwright, clock, base):
    """Start the plugin at one local wall-clock reading and read public state."""
    seed = {KEY: {'dat-theme-config': json.dumps(base)}}
    session = Session(playwright, SRC, seed=seed, clock=clock, timezone=TZ)
    try:
        session.start_plugin()
        return read_state(session)
    finally:
        session.close()


def observe_boundary(playwright, clock, base, target_locked, expected_profile):
    """Start immediately before a boundary and wait for the plugin's own timer."""
    seed = {KEY: {'dat-theme-config': json.dumps(base)}}
    session = Session(playwright, SRC, seed=seed, clock=clock, timezone=TZ)
    try:
        session.start_plugin(wait=100)
        before = read_state(session)
        deadline = time.time() + 8
        transition = None
        while time.time() < deadline:
            state = read_state(session)
            if state['lockedWindow'] == target_locked and state['effectiveProfileId'] == expected_profile:
                transition = state
                break
            session.page.wait_for_timeout(25)
        return before, transition, session.real_errors()
    finally:
        session.close()


base = run(SRC, {})['config']
base['preferences']['setupComplete'] = True
with sync_playwright() as playwright:
    joker_before = state_at(playwright, [2026, 6, 15, 1, 58, 59], base)
    joker_during = state_at(playwright, [2026, 6, 15, 2, 0, 1], base)
    joker_after = state_at(playwright, [2026, 6, 15, 3, 0, 1], base)
    catwoman_during = state_at(playwright, [2026, 6, 15, 0, 0, 1], base)
    catwoman_after = state_at(playwright, [2026, 6, 15, 1, 0, 1], base)
    live_joker_before, live_joker_transition, live_joker_errors = observe_boundary(
        playwright, [2026, 6, 15, 1, 59, 59], base, 'joker', 'builtin:joker')
    live_joker_end_before, live_joker_end, live_joker_end_errors = observe_boundary(
        playwright, [2026, 6, 15, 2, 59, 59], base, '', 'builtin:batman')
    live_catwoman_before, live_catwoman_transition, live_catwoman_errors = observe_boundary(
        playwright, [2026, 6, 15, 23, 59, 59], base, 'catwoman', 'builtin:catwoman')

check('Joker is not active immediately before 02:00', joker_before['lockedWindow'] == '' and joker_before['effectiveProfileId'] == 'builtin:batman')
check('Joker activates at 02:00', joker_during['lockedWindow'] == 'joker' and joker_during['lockedWindowRange'] == '02:00-03:00')
check('Joker reason is exact at 02:00', joker_during['reason'] == 'Time-locked: Joker (until 03:00)')
check('Joker profile is exact at 02:00', joker_during['effectiveProfileId'] == 'builtin:joker' and joker_during['effectiveProfileName'] == 'Joker')
check('Joker palette is exact at 02:00', (joker_during['canvas'], joker_during['accent'], joker_during['highlight']) == ('#0d0710', '#7dff4d', '#a855f7'))
check('Joker window ends at 03:00', joker_after['lockedWindow'] == '' and joker_after['effectiveProfileId'] == 'builtin:batman')
check('Catwoman activates at 00:00', catwoman_during['lockedWindow'] == 'catwoman' and catwoman_during['lockedWindowRange'] == '00:00-01:00')
check('Catwoman reason is exact at 00:00', catwoman_during['reason'] == 'Time-locked: Catwoman (until 01:00)')
check('Catwoman profile is exact at 00:00', catwoman_during['effectiveProfileId'] == 'builtin:catwoman' and catwoman_during['effectiveProfileName'] == 'Catwoman')
check('Catwoman window ends at 01:00', catwoman_after['lockedWindow'] == '' and catwoman_after['effectiveProfileId'] == 'builtin:batman')
check('gold outline survives every locked boundary state', all(state['outline'] == '#C9A400' for state in (joker_before, joker_during, joker_after, catwoman_during, catwoman_after)))
check('one-shot timer is armed at every boundary state', all(state['timerActive'] for state in (joker_before, joker_during, joker_after, catwoman_during, catwoman_after)))
check('managed theme styles exist at every sampled boundary state', all(state['styles'] == 4 for state in (joker_before, joker_during, joker_after, catwoman_during, catwoman_after)))
check('live timer activates Joker without an observer action', live_joker_transition is not None and live_joker_before['lockedWindow'] == '' and live_joker_transition['lockedWindow'] == 'joker' and live_joker_transition['effectiveProfileId'] == 'builtin:joker')
check('live Joker transition uses the exact palette and reason', live_joker_transition is not None and (live_joker_transition['canvas'], live_joker_transition['accent'], live_joker_transition['highlight']) == ('#0d0710', '#7dff4d', '#a855f7') and live_joker_transition['reason'] == 'Time-locked: Joker (until 03:00)')
check('live timer restores Batman when Joker ends', live_joker_end is not None and live_joker_end_before['lockedWindow'] == 'joker' and live_joker_end['lockedWindow'] == '' and live_joker_end['effectiveProfileId'] == 'builtin:batman')
check('live timer activates Catwoman without an observer action', live_catwoman_transition is not None and live_catwoman_before['lockedWindow'] == '' and live_catwoman_transition['lockedWindow'] == 'catwoman' and live_catwoman_transition['effectiveProfileId'] == 'builtin:catwoman')
check('live Catwoman transition uses the exact palette and reason', live_catwoman_transition is not None and (live_catwoman_transition['canvas'], live_catwoman_transition['accent'], live_catwoman_transition['highlight']) == ('#07090a', '#d4a256', '#7fe3b0') and live_catwoman_transition['reason'] == 'Time-locked: Catwoman (until 01:00)')
check('live boundary transitions produce no runtime errors', not live_joker_errors and not live_joker_end_errors and not live_catwoman_errors)
check('live boundary transitions retain the gold outline', live_joker_transition is not None and live_joker_end is not None and live_catwoman_transition is not None and live_joker_transition['outline'] == '#C9A400' and live_joker_end['outline'] == '#C9A400' and live_catwoman_transition['outline'] == '#C9A400')
check('live boundary transitions retain all managed styles', live_joker_transition is not None and live_joker_end is not None and live_catwoman_transition is not None and live_joker_transition['styles'] == 4 and live_joker_end['styles'] == 4 and live_catwoman_transition['styles'] == 4)

passed = sum(1 for _, passed in res if passed)
print('\n%d/%d passed' % (passed, len(res)))
sys.exit(0 if passed == len(res) else 1)
