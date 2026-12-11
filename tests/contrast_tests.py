"""Work Item A8 - contrast matrix and the Joker palette.

The contrast audit checked a handful of semantic combinations. It never looked
at the selection color, so the Joker preset's subtle text (#9d8aa9) on its
selection color (#3d2a4f) measured 4.04:1 - below the 4.5:1 the audit uses for
small text - and nothing reported it.

Now:
  * the selection color is part of the audited surfaces,
  * the settings dialog renders a full text-on-surface matrix (every foreground
    against every background, with the measured ratio), and
  * every built-in preset passes every measured pair.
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

# 2026-06-15 02:30 local (America/Chicago) is inside the Joker window, so the
# active profile is the Joker preset.
CLOCK = [2026, 6, 15, 2, 30]

with sync_playwright() as p:
    s = Session(p, SRC, seed=seed, clock=CLOCK, timezone='America/Chicago')
    try:
        s.start_plugin()
        s.open_settings()

        matrix = s.page.evaluate("""() => Array.from(document.querySelectorAll('#dt-contrast-matrix td')).map(td => ({
          foreground: td.getAttribute('data-foreground'),
          background: td.getAttribute('data-background'),
          ratio: parseFloat(td.getAttribute('data-ratio')),
          pass: td.getAttribute('data-pass')
        }))""")
        check('A8 the settings dialog renders a contrast matrix', len(matrix) >= 20, len(matrix))
        check('A8 the matrix includes the selection background', any(c['background'] == 'Selection' for c in matrix), matrix[:2])
        check('A8 the matrix includes subtle text', any(c['foreground'] == 'Subtle text' for c in matrix), matrix[:2])
        pair = [c for c in matrix if c['foreground'] == 'Subtle text' and c['background'] == 'Selection']
        check('A8 subtle text on the selection color is measured', len(pair) == 1, pair)
        if pair:
            check('A8 subtle text on the selection color clears 4.5:1', pair[0]['ratio'] >= 4.5, pair[0]['ratio'])
        failing = [c for c in matrix if c['pass'] != 'true']
        check('A8 no matrix cell fails', not failing, failing[:4])

        # Every built-in preset, not just the active one.
        failures = s.page.evaluate("""() => {
          const modules = window.__inst.runtime.modules;
          const out = [];
          modules.ProfileStore.listBuiltIn().forEach(profile => {
            modules.Contrast.audit(profile).forEach(row => {
              if (row.status === 'unverified') return;
              if (!row.pass) out.push(profile.id + ' :: ' + row.label + ' = ' + row.ratio.toFixed(2));
            });
          });
          return out;
        }""")
        check('A8 every built-in preset passes every measured contrast pair', not failures, failures[:6])
    except Exception as exc:  # noqa: BLE001
        check('A8 the contrast hooks did not complete', False, repr(exc)[:200])
    finally:
        s.close()

passed = sum(1 for _, c in res if c)
print('\n%d/%d passed' % (passed, len(res)))
sys.exit(0 if passed == len(res) else 1)
