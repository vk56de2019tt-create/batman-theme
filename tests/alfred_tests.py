"""Work Item A6 - Alfred notice cards: severity, theming, bounds and ownership.

The Alfred card is this theme's own notification surface. It must
  * say what kind of notice it is (info / success / warning / error),
  * follow the active profile's colors instead of hard-coded ones,
  * stay bounded (clipped message, clamped lifetime, at most three cards),
  * keep the fixed gold outline (#C9A400) and role="status",
  * hide the portrait if it cannot be loaded,
  * and own its dismiss timer, so disabling the theme leaves no timer behind.

The notices are triggered through the plugin's own runtime.notify().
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

CARDS = """() => Array.from(document.querySelectorAll('.dat-alfred-toast')).map(c => ({
  role: c.getAttribute('role'),
  severity: c.getAttribute('data-severity'),
  badge: (c.querySelector('.dat-alfred-severity') || {}).textContent || '',
  text: (c.querySelector('.dat-alfred-message') || {}).textContent || '',
  background: c.style.background,
  border: c.style.border,
  stroke: c.style.webkitTextStroke || c.style.webkitTextStroke,
  portrait: (function () { const img = c.querySelector('img'); return img ? img.style.display : 'none-el'; })()
}))"""


with sync_playwright() as p:
    s = Session(p, SRC, seed=seed)
    try:
        s.start_plugin()

        # --- severity -------------------------------------------------------------
        s.page.evaluate("() => window.__inst.runtime.notify('A warning, sir.', 'warning', 5000)")
        s.page.evaluate("() => window.__inst.runtime.notify('Something failed.', 'error', 5000)")
        s.page.evaluate("() => window.__inst.runtime.notify('Plain notice.', 'nonsense', 5000)")
        s.page.wait_for_timeout(300)
        cards = s.page.evaluate(CARDS)
        check('A6 the notice card is marked as a status region', bool(cards) and all(c['role'] == 'status' for c in cards), cards)
        severities = [c['severity'] for c in cards]
        check('A6 a warning notice is marked as a warning', 'warning' in severities, severities)
        check('A6 an error notice is marked as an error', 'error' in severities, severities)
        check('A6 an unknown type falls back to info', 'info' in severities, severities)
        badges = [c['badge'] for c in cards]
        check('A6 the card names the severity in plain language', 'Warning' in badges and 'Alert' in badges, badges)

        # --- theming and the fixed gold ------------------------------------------
        themed = all('--dt-elevated-rgb' in c['background'] for c in cards)
        check('A6 the card follows the active profile colors', themed, [c['background'] for c in cards])
        gold = all('rgba(201,164,0,0.65)' in c['border'].replace(' ', '') for c in cards)
        check('A6 the fixed gold outline is unchanged', gold, [c['border'] for c in cards])
        stroke = all('0.2px' in (c['stroke'] or '') and '201,164,0' in (c['stroke'] or '').replace(' ', '') for c in cards)
        check('A6 the gold text stroke is unchanged', stroke, [c['stroke'] for c in cards])

        # --- portrait fallback ----------------------------------------------------
        check('A6 the portrait hides itself when it cannot be loaded', all(c['portrait'] == 'none' for c in cards), [c['portrait'] for c in cards])

        # --- bounded message ------------------------------------------------------
        s.page.evaluate("() => window.__inst.runtime.notify('x'.repeat(1000), 'info', 5000)")
        s.page.wait_for_timeout(200)
        cards = s.page.evaluate(CARDS)
        longest = max((len(c['text']) for c in cards), default=0)
        check('A6 a very long message is clipped', longest <= 400, longest)
        check('A6 the clipped message ends with an ellipsis', any(c['text'].endswith('\u2026') for c in cards), [c['text'][-6:] for c in cards])

        # --- bounded stack --------------------------------------------------------
        for _ in range(6):
            s.page.evaluate("() => window.__inst.runtime.notify('Flood test.', 'info', 5000)")
        s.page.wait_for_timeout(200)
        cards = s.page.evaluate(CARDS)
        check('A6 at most three notices are on screen', len(cards) <= 3, len(cards))

        # --- bounded lifetime -----------------------------------------------------
        s.page.evaluate("() => window.__inst.runtime.notify('Short lived.', 'info', 100)")
        s.page.wait_for_timeout(700)
        cards = s.page.evaluate(CARDS)
        check('A6 a lifetime below the minimum is clamped, so the card is still there', len(cards) >= 1, len(cards))

        # --- owned timer ----------------------------------------------------------
        pending_before = s.pending_timers(4000, 6000)
        check('A6 the dismiss timer exists while the notice is up', pending_before >= 1, pending_before)
        s.stop_plugin()
        s.page.wait_for_timeout(300)
        pending_after = s.pending_timers(4000, 6000)
        check('A6 disabling the theme cancels the notice timer', pending_after == 0, pending_after)
        remaining = s.page.evaluate("() => document.querySelectorAll('.dat-alfred-toast').length")
        check('A6 disabling the theme removes the notice cards', remaining == 0, remaining)
    except Exception as exc:  # noqa: BLE001
        check('A6 the Alfred notice hooks did not complete', False, repr(exc)[:160])
    finally:
        s.close()

passed = sum(1 for _, c in res if c)
print('\n%d/%d passed' % (passed, len(res)))
sys.exit(0 if passed == len(res) else 1)
