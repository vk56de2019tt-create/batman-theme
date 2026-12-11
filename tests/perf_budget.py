"""Part B performance gate: batman.3 baseline versus the current plugin.

The gate measures in real headless Chromium (mocked BetterDiscord API, synthetic
network assets), never browser-launch time.  It records JS factory+constructor+start
time, hosted-wallpaper first-paint latency, idle timer/rAF activity, and the JS heap
delta after an idle period.  Baseline and candidate use the same clock, profile,
preferences, image bytes, viewport, and cold browser lifecycle.

Usage:
    python3 tests/perf_budget.py
    python3 tests/perf_budget.py --idle-seconds 2       # fast developer run
    python3 tests/perf_budget.py --candidate path.js    # alternate candidate
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
sys.path.insert(0, str(ROOT / 'tests'))
from live_harness import KEY, Session  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

BASELINE_COMMIT = 'be23d104c6e13be392f3c043cc3a613576ebb0c6'
BASELINE_VERSION = '4.2.1-beta.17.batman.3'
CANDIDATE_VERSION = '4.2.1-beta.17.batman.4'
DEFAULT_IDLE_SECONDS = 30
MEMORY_HEADROOM_BYTES = 2 * 1024 * 1024
INIT_HEADROOM_MS = 250.0
PAINT_HEADROOM_MS = 500.0
ABSOLUTE_INIT_MS = 1000.0
ABSOLUTE_PAINT_MS = 10000.0

CONFIG = {
    'schemaVersion': 4,
    'preferences': {
        'enabled': True, 'settingsShortcut': 'Alt+Shift+T',
        'performanceMode': False, 'setupComplete': True,
        'loadGoogleFonts': False, 'presetPaletteEnabled': True,
        'presetPaletteShortcut': 'Ctrl+Shift+P', 'appearanceMode': 'manual',
        'manualProfileId': 'builtin:batman', 'lightProfileId': 'builtin:porcelain-gold',
        'darkProfileId': 'builtin:batman', 'schedule': {'lightAt': '07:00', 'darkAt': '19:00'},
        'effectsEnabled': True, 'audioMuted': True, 'audioVolume': 0.4,
        'audioMuteShortcut': 'Ctrl+Shift+M', 'alfredNotifications': True,
    },
    'activeProfileId': 'builtin:batman', 'profiles': {},
    'assignments': {'servers': {}, 'dms': {}},
}
SEED = {KEY: {'dat-theme-config': json.dumps(CONFIG)}}

PERF_HOOK = r"""(() => {
  const state = {
    startedAt: 0, firstPaintMs: 0, firstPaintToken: '',
    decodeCalls: 0, decodeAfterComplete: 0,
    counts: { timeoutScheduled: 0, intervalScheduled: 0, intervalCalls: 0, rafScheduled: 0 },
    timers: new Map(), intervals: new Map(), frames: new Set(),
  };
  window.__perf = state;
  const nativeSetTimeout = window.setTimeout.bind(window);
  const nativeClearTimeout = window.clearTimeout.bind(window);
  const nativeSetInterval = window.setInterval.bind(window);
  const nativeClearInterval = window.clearInterval.bind(window);
  const nativeRAF = window.requestAnimationFrame.bind(window);
  const nativeCancelRAF = window.cancelAnimationFrame.bind(window);
  window.setTimeout = function (fn, delay) {
    const args = Array.prototype.slice.call(arguments, 2);
    let id;
    id = nativeSetTimeout(function () {
      state.timers.delete(id);
      return typeof fn === 'function' ? fn.apply(this, args) : undefined;
    }, delay);
    state.counts.timeoutScheduled++;
    state.timers.set(id, { delay: Number(delay) || 0 });
    return id;
  };
  window.clearTimeout = function (id) { state.timers.delete(id); return nativeClearTimeout(id); };
  window.setInterval = function (fn, delay) {
    const args = Array.prototype.slice.call(arguments, 2);
    const id = nativeSetInterval(function () { return typeof fn === 'function' ? fn.apply(this, args) : undefined; }, delay);
    state.counts.intervalScheduled++; state.counts.intervalCalls++; state.intervals.set(id, { delay: Number(delay) || 0 });
    return id;
  };
  window.clearInterval = function (id) { state.intervals.delete(id); return nativeClearInterval(id); };
  window.requestAnimationFrame = function (fn) {
    let id;
    id = nativeRAF(function (ts) { state.frames.delete(id); return typeof fn === 'function' ? fn.call(this, ts) : undefined; });
    state.counts.rafScheduled++; state.frames.add(id); return id;
  };
  window.cancelAnimationFrame = function (id) { state.frames.delete(id); return nativeCancelRAF(id); };
  const originalDecode = HTMLImageElement.prototype.decode;
  HTMLImageElement.prototype.decode = function () {
    state.decodeCalls++; if (this.complete) state.decodeAfterComplete++;
    return originalDecode.apply(this, arguments);
  };
  const observer = new MutationObserver(() => {
    if (!state.startedAt || state.firstPaintMs) return;
    const token = document.documentElement.style.getPropertyValue('--md-wallpaper') || '';
    if (token.indexOf('batman-moon.webp') === -1) return;
    state.firstPaintToken = token;
    nativeRAF(() => nativeRAF(() => {
      if (!state.firstPaintMs) state.firstPaintMs = performance.now() - state.startedAt;
    }));
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
})()"""

START_SCRIPT = r"""(src) => {
  const state = window.__perf;
  const t0 = performance.now();
  const module = { exports: {} };
  new Function('module', 'window', 'document', src)(module, window, document);
  const t1 = performance.now();
  const instance = new module.exports({});
  const t2 = performance.now();
  state.startedAt = t2;
  const startResult = instance.start();
  const t3 = performance.now();
  window.__Plugin = module.exports;
  window.__inst = instance;
  return {
    factoryMs: t1 - t0, constructMs: t2 - t1, startMs: t3 - t2,
    totalMs: t3 - t0, startResult: startResult,
    decodeCallsAtReturn: state.decodeCalls,
  };
}"""

SNAPSHOT_SCRIPT = r"""() => {
  const state = window.__perf;
  return {
    timers: Array.from(state.timers.values()),
    intervals: Array.from(state.intervals.values()),
    rafOutstanding: state.frames.size,
    rafScheduled: state.counts.rafScheduled,
    timeoutScheduled: state.counts.timeoutScheduled,
    intervalScheduled: state.counts.intervalScheduled,
    intervalCalls: state.counts.intervalCalls,
    decodeCalls: state.decodeCalls,
    decodeAfterComplete: state.decodeAfterComplete,
    firstPaintMs: state.firstPaintMs,
    firstPaintToken: state.firstPaintToken,
  };
}"""

EFFECT_SCRIPT = r"""() => {
  const nodes = Array.from(document.querySelectorAll('#dat-bat-signal-fx, #dat-cape-fx'));
  const fixed = nodes.filter((node) => getComputedStyle(node).position === 'fixed');
  const properties = [];
  nodes.forEach((node) => {
    if (!node.getAnimations) return;
    node.getAnimations().forEach((animation) => {
      if (!animation.effect || !animation.effect.getKeyframes) return;
      animation.effect.getKeyframes().forEach((frame) => {
        Object.keys(frame).forEach((key) => {
          if (['offset', 'computedOffset', 'easing', 'composite'].indexOf(key) === -1) properties.push(key);
        });
      });
    });
  });
  return { nodes: nodes.length, fullScreenLayers: fixed.length, animatedProperties: Array.from(new Set(properties)) };
}"""

RESULTS = []


def check(name, condition, detail=''):
    ok = bool(condition)
    RESULTS.append((name, ok))
    print(('PASS ' if ok else 'FAIL ') + name + (('  [%s]' % (detail,)) if detail else ''))


def git_bytes(spec):
    proc = subprocess.run(['git', 'show', spec], cwd=str(ROOT), capture_output=True)
    if proc.returncode != 0:
        raise RuntimeError('git show %s failed: %s' % (spec, proc.stderr.decode('utf-8', 'replace').strip()))
    return proc.stdout


def source_version(source):
    match = re.search(r"const VERSION = '([^']+)'", source)
    return match.group(1) if match else ''


def measure(pw, label, source_bytes, idle_seconds):
    source = source_bytes.decode('utf-8')
    session = Session(pw, 'src/dat-theme-batman.js', seed=SEED, source_text=source)
    result = {
        'label': label, 'bytes': len(source_bytes),
        'sha256': hashlib.sha256(source_bytes).hexdigest(), 'version': source_version(source),
    }
    try:
        session.page.evaluate(PERF_HOOK)
        result['timing'] = session.page.evaluate(START_SCRIPT, source)
        deadline = time.monotonic() + 15.0
        while time.monotonic() < deadline:
            if session.page.evaluate('() => window.__perf.firstPaintMs > 0'):
                break
            time.sleep(0.05)
        session.page.wait_for_timeout(750)
        result['steadyStart'] = session.page.evaluate(SNAPSHOT_SCRIPT)
        cdp = session.ctx.new_cdp_session(session.page)
        cdp.send('HeapProfiler.collectGarbage')
        heap_start = int(cdp.send('Runtime.getHeapUsage')['usedSize'])
        session.page.wait_for_timeout(int(idle_seconds * 1000))
        cdp.send('HeapProfiler.collectGarbage')
        heap_end = int(cdp.send('Runtime.getHeapUsage')['usedSize'])
        result['steadyEnd'] = session.page.evaluate(SNAPSHOT_SCRIPT)
        result['heap'] = {
            'startBytes': heap_start, 'endBytes': heap_end,
            'deltaBytes': heap_end - heap_start,
        }
        result['startupAlfredRequests'] = sum('alfred-pennyworth' in url for url in session.other)
        result['startupAudioContexts'] = session.audio_state()['count']
        result['batmanRequests'] = session.hits['batman']

        session.open_settings()
        session.page.evaluate("() => document.querySelector('#dt-preview-catwoman').click()")
        session.page.wait_for_timeout(100)
        result['effects'] = session.page.evaluate(EFFECT_SCRIPT)

        session.dispatch_pointerdown()
        result['audioAfterGesture'] = session.audio_state()['count']
        has_notify = session.page.evaluate("() => !!(window.__inst.runtime && typeof window.__inst.runtime.notify === 'function')")
        if has_notify:
            session.page.evaluate("() => window.__inst.runtime.notify('Performance lazy check', 'info', 3000, true)")
            session.page.wait_for_timeout(250)
        result['alfredAfterNotice'] = sum('alfred-pennyworth' in url for url in session.other)
        result['notifyAvailable'] = has_notify

        # Queue a repair frame and stop in the same JS turn so the ownership check
        # observes the frame before the browser gets a chance to run it.
        session.page.evaluate("() => { if (window.__inst && window.__inst.onSwitch) window.__inst.onSwitch(); if (window.__inst) window.__inst.stop(); }")
        result['afterStop'] = session.page.evaluate(SNAPSHOT_SCRIPT)
        session.page.wait_for_timeout(300)
        result['afterStopSettled'] = session.page.evaluate(SNAPSHOT_SCRIPT)
        result['errors'] = session.real_errors()
    except Exception as exc:  # noqa: BLE001
        result['error'] = repr(exc)
    finally:
        session.close()
    return result


def fmt_bytes(value):
    return '%+d bytes (%.3f MiB)' % (value, value / 1048576.0)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--candidate', default='src/dat-theme-batman.js')
    parser.add_argument('--baseline', default=BASELINE_COMMIT)
    parser.add_argument('--idle-seconds', type=int, default=DEFAULT_IDLE_SECONDS)
    args = parser.parse_args()

    candidate_path = Path(args.candidate)
    if not candidate_path.is_absolute():
        candidate_path = ROOT / candidate_path
    candidate_bytes = candidate_path.read_bytes()
    baseline_bytes = git_bytes('%s:src/dat-theme-batman.js' % args.baseline)
    try:
        candidate_label = str(candidate_path.relative_to(ROOT))
    except ValueError:
        candidate_label = str(candidate_path)

    print('BATMAN THEME PART B — PERFORMANCE BUDGET')
    print('baseline : %s (%s)' % (args.baseline, BASELINE_VERSION))
    print('candidate: %s (%s)' % (candidate_label, source_version(candidate_bytes.decode('utf-8'))))
    print('idle     : %d s per cold Chromium session' % args.idle_seconds)
    print('budgets  : init +%.0f ms; first paint +%.0f ms; idle heap +%d bytes (%.3f MiB)' % (
        INIT_HEADROOM_MS, PAINT_HEADROOM_MS, MEMORY_HEADROOM_BYTES, MEMORY_HEADROOM_BYTES / 1048576.0))
    print('')

    with sync_playwright() as pw:
        baseline = measure(pw, 'batman.3', baseline_bytes, args.idle_seconds)
        candidate = measure(pw, 'candidate', candidate_bytes, args.idle_seconds)

    for item in (baseline, candidate):
        print('\n[%s] %s bytes sha256=%s version=%s' % (
            item['label'], item['bytes'], item['sha256'], item['version']))
        if item.get('error'):
            print('  ERROR %s' % item['error'])
            continue
        timing = item['timing']
        print('  JS factory/construct/start: %.3f / %.3f / %.3f ms; total %.3f ms' % (
            timing['factoryMs'], timing['constructMs'], timing['startMs'], timing['totalMs']))
        print('  hosted wallpaper first paint: %.3f ms' % item['steadyStart']['firstPaintMs'])
        print('  idle one-shot/repeating/rAF: start=%d/%d/%d; end=%d/%d/%d; new rAF=%d' % (
            len(item['steadyStart']['timers']), len(item['steadyStart']['intervals']), item['steadyStart']['rafOutstanding'],
            len(item['steadyEnd']['timers']), len(item['steadyEnd']['intervals']), item['steadyEnd']['rafOutstanding'],
            item['steadyEnd']['rafScheduled'] - item['steadyStart']['rafScheduled']))
        print('  heap delta after idle: %s' % fmt_bytes(item['heap']['deltaBytes']))
        print('  effects: %s' % item['effects'])
        print('  lazy: wallpaper decodes=%d (after load=%d), Alfred requests startup=%d after notice=%d, AudioContext startup=%d after gesture=%d' % (
            item['steadyStart']['decodeCalls'], item['steadyStart']['decodeAfterComplete'],
            item['startupAlfredRequests'], item['alfredAfterNotice'],
            item['startupAudioContexts'], item['audioAfterGesture']))
        print('  after stop: timers=%d intervals=%d rAF=%d' % (
            len(item['afterStop']['timers']), len(item['afterStop']['intervals']), item['afterStop']['rafOutstanding']))

    check('baseline commit resolves to batman.3', baseline.get('version') == BASELINE_VERSION, baseline.get('version'))
    check('candidate identifies as batman.4', candidate.get('version') == CANDIDATE_VERSION, candidate.get('version'))
    check('baseline and candidate both loaded without harness errors', not baseline.get('error') and not candidate.get('error'),
          (baseline.get('error'), candidate.get('error')))
    if baseline.get('error') or candidate.get('error'):
        print('\n0/%d passed' % len(RESULTS))
        return 1

    b, c = baseline, candidate
    check('candidate has no setInterval/polling primitive', 'setInterval(' not in candidate_bytes.decode('utf-8'))
    check('candidate has no active interval and no interval callback', c['steadyEnd']['intervalCalls'] == 0 and not c['steadyEnd']['intervals'])
    check('candidate has no persistent timer loop in steady idle state',
          c['steadyEnd']['timeoutScheduled'] == c['steadyStart']['timeoutScheduled'] and len(c['steadyEnd']['timers']) == len(c['steadyStart']['timers']),
          (c['steadyStart']['timers'], c['steadyEnd']['timers'], c['steadyEnd']['timeoutScheduled'] - c['steadyStart']['timeoutScheduled']))
    check('candidate schedules no rAF continuously and leaves none outstanding',
          c['steadyEnd']['rafScheduled'] == c['steadyStart']['rafScheduled'] and c['steadyEnd']['rafOutstanding'] == 0,
          (c['steadyStart']['rafScheduled'], c['steadyEnd']['rafScheduled'], c['steadyEnd']['rafOutstanding']))
    check('candidate wallpaper is fetched and decoded exactly once', c['batmanRequests'] == 1 and c['steadyStart']['decodeCalls'] == 1 and c['steadyStart']['decodeAfterComplete'] == 1,
          (c['batmanRequests'], c['steadyStart']['decodeCalls'], c['steadyStart']['decodeAfterComplete']))
    check('candidate decode is deferred until the image has loaded', c['timing']['decodeCallsAtReturn'] == 0 and c['steadyStart']['decodeAfterComplete'] == 1,
          (c['timing']['decodeCallsAtReturn'], c['steadyStart']['decodeAfterComplete']))
    check('candidate Alfred portrait is lazy', c['startupAlfredRequests'] == 0 and c['notifyAvailable'] and c['alfredAfterNotice'] >= 1,
          (c['startupAlfredRequests'], c['notifyAvailable'], c['alfredAfterNotice']))
    check('candidate AudioContext is lazy and unlocks on the first gesture', c['startupAudioContexts'] == 0 and c['audioAfterGesture'] == 1,
          (c['startupAudioContexts'], c['audioAfterGesture']))
    check('candidate adds at most one full-screen effect layer versus batman.3',
          c['effects']['fullScreenLayers'] <= b['effects']['fullScreenLayers'] + 1,
          (b['effects']['fullScreenLayers'], c['effects']['fullScreenLayers']))
    allowed_properties = {'opacity', 'transform'}
    check('candidate effects animate only transform/opacity', set(c['effects']['animatedProperties']) <= allowed_properties,
          c['effects']['animatedProperties'])
    check('candidate teardown leaves no pending timer, interval, or rAF', not c['afterStop']['timers'] and not c['afterStop']['intervals'] and c['afterStop']['rafOutstanding'] == 0,
          (c['afterStop']['timers'], c['afterStop']['intervals'], c['afterStop']['rafOutstanding']))
    check('candidate JS parse+init does not regress beyond budget', c['timing']['totalMs'] <= b['timing']['totalMs'] + INIT_HEADROOM_MS and c['timing']['totalMs'] <= ABSOLUTE_INIT_MS,
          (b['timing']['totalMs'], c['timing']['totalMs']))
    check('candidate hosted-wallpaper first paint does not regress beyond budget',
          0 < c['steadyStart']['firstPaintMs'] <= b['steadyStart']['firstPaintMs'] + PAINT_HEADROOM_MS and c['steadyStart']['firstPaintMs'] <= ABSOLUTE_PAINT_MS,
          (b['steadyStart']['firstPaintMs'], c['steadyStart']['firstPaintMs']))
    check('candidate idle heap delta stays within baseline plus small constant',
          c['heap']['deltaBytes'] <= b['heap']['deltaBytes'] + MEMORY_HEADROOM_BYTES,
          (b['heap']['deltaBytes'], c['heap']['deltaBytes']))
    check('baseline and candidate have no unexpected page errors', not b['errors'] and not c['errors'], (b['errors'], c['errors']))

    passed = sum(1 for _, ok in RESULTS if ok)
    print('\n%d/%d passed' % (passed, len(RESULTS)))
    return 0 if passed == len(RESULTS) else 1


if __name__ == '__main__':
    sys.exit(main())
