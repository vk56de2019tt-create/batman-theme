"""Work Item A7 - daylight-saving correctness for the time-locked windows.

Policy (user decision): when a daylight-saving change skips the local hour a
window starts in, the window runs at the first valid local hour and keeps its
length. In America/Chicago the clocks jump 01:59 -> 03:00 on 2026-03-08, so
the Joker window (02:00-03:00) must run 03:00-04:00 that day.

The plugin resolves its windows from the real local wall clock, so every case
runs in a Chromium context with a pinned timezone and a pinned clock
(tests/live_harness.py). The settings dialog reports the active window, which
is what the assertions read.
"""
import json
import sys

sys.path.insert(0, 'tests')
from live_harness import Session, run, KEY   # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

SRC = sys.argv[1] if len(sys.argv) > 1 else 'src/dat-theme-batman.js'
res = []


def check(name, cond, detail=''):
    res.append((name, bool(cond)))
    print(('PASS ' if cond else 'FAIL ') + name + (('  [%s]' % (detail,)) if detail else ''))


base = run(SRC, {})['config']
base['preferences']['setupComplete'] = True
seed = {KEY: {'dat-theme-config': json.dumps(base)}}

TZ = 'America/Chicago'


def status_at(playwright, clock):
    """The settings dialog's locked-window status at a pinned local time."""
    s = Session(playwright, SRC, seed=seed, clock=clock, timezone=TZ)
    try:
        s.start_plugin()
        s.open_settings()
        return s.page.inner_text('#dt-locked-status')
    finally:
        s.close()


with sync_playwright() as p:
    # A normal day: the windows behave exactly as documented.
    st = status_at(p, [2026, 6, 15, 2, 30])
    check('A7 on a normal day the Joker window is active at 02:30', 'Active now: Joker' in st, st)
    check('A7 on a normal day the Joker window reports 02:00-03:00', '(02:00-03:00)' in st, st)

    st = status_at(p, [2026, 6, 15, 3, 30])
    check('A7 on a normal day no window is active at 03:30', 'Active now:' not in st, st)

    st = status_at(p, [2026, 6, 15, 0, 30])
    check('A7 on a normal day the Catwoman window is active at 00:30', 'Active now: Catwoman' in st, st)

    # Spring forward: 2026-03-08, 01:59 -> 03:00 in America/Chicago.
    st = status_at(p, [2026, 3, 8, 3, 30])
    check('A7 on the spring-forward day the Joker window runs at the first valid hour', 'Active now: Joker' in st, st)
    check('A7 on the spring-forward day the Joker window is shifted to 03:00-04:00', '(03:00-04:00)' in st, st)

    st = status_at(p, [2026, 3, 8, 4, 30])
    check('A7 on the spring-forward day the window is over by 04:30', 'Active now:' not in st, st)

    st = status_at(p, [2026, 3, 8, 0, 30])
    check('A7 the Catwoman window is unaffected by the spring-forward shift', 'Active now: Catwoman (00:00-01:00)' in st, st)

# White-box guard: one clock reading per resolution, so the active window and the
# next transition can never disagree because the minute rolled over mid-resolution.
src_text = open(SRC, encoding='utf-8').read()
start = src_text.index('function describeAppearanceResolution(')
end = src_text.index('function syncAppearanceController(')
body = src_text[start:end]
readings = body.count('new Date()')
check('A7 the appearance resolver reads the clock exactly once', readings == 1, readings)

passed = sum(1 for _, c in res if c)
print('\n%d/%d passed' % (passed, len(res)))
sys.exit(0 if passed == len(res) else 1)
