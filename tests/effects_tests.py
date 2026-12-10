"""Work Items A4 + A5 - bat-signal flash timing and its short sound.

A4: a window open (or a preview) fires the bat-signal flash for at most 500 ms,
    scaling 0.92 -> 1.06 (a quick beacon blink, not a 2.2 s slideshow).
A5: the same flash is accompanied by the short synthesized 'batsignal' stinger,
    so the visual and the audio are wired together.

Runs in real Chromium through tests/live_harness.py. The sound is observed by
wrapping AudioContext.prototype.createOscillator and recording the frequencies
the plugin schedules (784/1568/120 for the batsignal stinger). Nothing is
asserted about loudness or the mixer, only that the intended voices start.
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
base['preferences'].update({
    'setupComplete': True, 'effectsEnabled': True,
    'audioMuted': False, 'audioVolume': 0.4,
})
seed = {KEY: {'dat-theme-config': json.dumps(base)}}

with sync_playwright() as p:
    s = Session(p, SRC, seed=seed)
    try:
        s.start_plugin()
        s.open_settings()
        # Record every oscillator frequency the plugin schedules, and the
        # duration/transform of any animation applied to the flash node.
        s.page.evaluate("""() => {
          window.__freqs = [];
          const P = window.AudioContext.prototype;
          const orig = P.createOscillator;
          P.createOscillator = function () {
            const osc = orig.call(this);
            const set = osc.frequency.setValueAtTime.bind(osc.frequency);
            osc.frequency.setValueAtTime = function (v, t) { window.__freqs.push(Math.round(v)); return set(v, t); };
            return osc;
          };
        }""")
        s.dispatch_pointerdown()          # browsers need a gesture before audio
        s.page.evaluate("() => document.querySelector('#dt-preview-joker').click()")
        s.page.wait_for_timeout(150)      # the flash is live at this point
        r = s.page.evaluate("""() => {
          const node = document.querySelector('#dat-bat-signal-fx');
          if (!node) return { present: false };
          const anims = node.getAnimations ? node.getAnimations() : [];
          const anim = anims[0];
          const timing = anim && anim.effect ? anim.effect.getTiming() : null;
          const frames = anim && anim.effect ? anim.effect.getKeyframes() : [];
          return {
            present: true,
            duration: timing ? timing.duration : null,
            scales: frames.map(f => (f.transform || '')).filter(Boolean)
          };
        }""")
        check('A4 the bat-signal flash node is created with the effects enabled', r.get('present'), r)
        dur = r.get('duration')
        check('A4 the flash lasts at most 500 ms', isinstance(dur, (int, float)) and dur <= 500, dur)
        scales = r.get('scales') or []
        check('A4 the flash starts at scale(0.92) and ends at scale(1.06)',
              bool(scales) and 'scale(0.92)' in scales[0] and 'scale(1.06)' in scales[-1], scales)

        s.page.wait_for_timeout(500)
        freqs = s.page.evaluate("() => window.__freqs.slice()")
        check('A5 the batsignal stinger plays with the flash (784 Hz first voice)', 784 in freqs, freqs)
        check('A5 the batsignal stinger includes its high harmonic (1568 Hz)', 1568 in freqs, freqs)
    except Exception as exc:  # noqa: BLE001
        check('A4/A5 the effects hooks did not complete', False, repr(exc)[:160])
    finally:
        s.close()

passed = sum(1 for _, c in res if c)
print('\n%d/%d passed' % (passed, len(res)))
sys.exit(0 if passed == len(res) else 1)
