"""Cancellation tests for disabling the theme while wallpaper work is in flight.
They drive the REAL settings control #dt-reset-enabled (not plugin stop()/start()) and assert that the
underlying work is actually cancelled: Chromium aborts the hosted image request, the image is detached with
its source cleared, the desktop HTTPS request is destroyed, long timers settle, blob URLs are revoked, and the
loading indicator resets. Mocked BetterDiscord API in real Chromium (not real Discord); synthetic images."""
import json, sys
sys.path.insert(0, 'tests')
from live_harness import Session, run, KEY, BATMAN_URL, CUSTOM_URL
from playwright.sync_api import sync_playwright
SRC = sys.argv[1] if len(sys.argv) > 1 else 'src/dat-theme-batman.js'
results = []
def check(name, cond, detail=''):
    results.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ') + name + (('  [%s]' % (detail,)) if detail else ''))
tail = lambda t: t[-44:]
is_batman = lambda t: t.endswith(BATMAN_URL + '")')
TOGGLE = '#dt-reset-enabled'; UID = 'user:0123456789abcdef0123'

cfg = run(SRC, {})['config']; cfg['preferences']['setupComplete'] = True
def seed(active, custom=True, mid=False):
    c = json.loads(json.dumps(cfg))
    if custom: c['profiles'][UID] = dict(id=UID, kind='user', name='Mine', mode='dark', sourcePresetId='builtin:batman', wallpaper=dict(url=CUSTOM_URL))
    c['activeProfileId'] = active; c['preferences']['manualProfileId'] = active
    return {KEY: {'dat-theme-config': json.dumps(c)}}
SEED_BATMAN = seed('builtin:batman', custom=False); SEED_TWO = seed('builtin:batman'); SEED_MID = seed('builtin:midnight', custom=False)
def off(s, wait=400): s.click(TOGGLE, wait)
def on(s, wait=700): s.click(TOGGLE, wait)
def live(s): return [i for i in s.imgs() if i['src']]
def aborted(s): return [u for u, f in s.failed if u == BATMAN_URL and 'ERR_ABORTED' in str(f)]

with sync_playwright() as p:
    # idle reference: outstanding long timers with no wallpaper work in flight.
    # BASE includes the appearance controller's timer for the next automatic
    # time-locked window boundary (Catwoman 00:00-01:00 / Joker 02:00-03:00),
    # which stays armed while the theme is running.
    # RELEASED is what must remain after the plugin releases its work
    # (disable / pagehide / stop): every long timer must be gone.
    s = Session(p, SRC, seed=SEED_MID)
    try: s.start_plugin(); BASE = s.long_timers()
    finally: s.close()
    RELEASED = 0
    print('reference: idle long timers =', BASE, '| after release =', RELEASED)

    # ---------------- default (hosted) wallpaper ----------------
    s = Session(p, SRC, seed=SEED_BATMAN, hold_load=True)
    try:
        s.start_plugin(); pending_timers = s.long_timers()
        check('L5 setup: default image request in flight, fallback timer armed', len(s.held) == 1 and len(live(s)) == 1 and pending_timers > BASE, (len(s.held), pending_timers, BASE))
        off(s); im = s.imgs()
        check('L5 disable cancels the image: source cleared and load/error handlers detached', im[0] == {'src': '', 'onload': False, 'onerror': False}, im)
        check('L5 the browser actually aborted the pending network request', len(aborted(s)) == 1, s.failed)
        check('L5 fallback timer settled (no outstanding long timers)', s.long_timers() == RELEASED, (s.long_timers(), RELEASED))
        on(s); im = s.imgs()
        check('L5 re-enable starts exactly one fresh attempt (one live image, one new request)', len(im) == 2 and len(live(s)) == 1 and len(s.held) == 2 and s.long_timers() == pending_timers, (len(im), len(live(s)), len(s.held), s.long_timers()))
        s.release_held(); s.page.wait_for_timeout(1200)
        check('L5 fresh attempt completes: Batman applied, no leftover live-timer, no errors', is_batman(s.token()) and s.long_timers() == BASE and not s.real_errors(), (tail(s.token()), s.long_timers(), s.real_errors()))
    except Exception as e: check('L5 did not complete (test step raised)', False, repr(e)[:110])
    finally: s.close()

    for order in ('old-first', 'new-first'):
        s = Session(p, SRC, seed=SEED_BATMAN, hold_decode=True)
        try:
            s.start_plugin(); timers_pending = s.long_timers()
            off(s); im = s.imgs()
            check('L6[%s] disable during DECODE detaches the image and clears its source' % order, im[0] == {'src': '', 'onload': False, 'onerror': False} and s.long_timers() == RELEASED, (im, s.long_timers()))
            on(s)
            check('L6[%s] re-enable: exactly one fresh decode, one live image' % order, s.decode_state() == {'decodes': 2, 'srcSets': 2} and len(live(s)) == 1, (s.decode_state(), len(live(s))))
            if order == 'old-first':
                s.resolve_decode(0); stale_ok = not is_batman(s.token()); s.resolve_decode(1)
                check('L6[old-first] old decode resolving first changes nothing; new one then shows Batman', stale_ok and is_batman(s.token()), tail(s.token()))
            else:
                s.resolve_decode(1); s.reject_decode(0)
                check('L6[new-first] old decode REJECTING after the new success cannot clear Batman', is_batman(s.token()), tail(s.token()))
        except Exception as e: check('L6[%s] did not complete (test step raised)' % order, False, repr(e)[:110])
        finally: s.close()

    # ---------------- custom wallpaper ----------------
    def custom_pending(s, **flags):
        s.start_plugin(); assert is_batman(s.token())
        for k, v in flags.items(): s.set_flag(k, v)
        s.select_profile(UID, 1200)

    for ignores in (False, True):
        tag = 'L7b' if ignores else 'L7a'
        s = Session(p, SRC, seed=SEED_TWO)
        try:
            custom_pending(s, __holdNode=True, __nodeIgnoresDestroy=ignores); pend = s.long_timers(); rq = s.node_reqs()
            check('%s setup: desktop HTTPS request pending, loading active, previous wallpaper still shown' % tag, len(rq) == 1 and rq[0]['ended'] and not rq[0]['destroyed'] and s.load_active() and not s.cancel_button_disabled() and is_batman(s.token()) and pend > BASE, (rq, pend, tail(s.token())))
            off(s)
            rq = s.node_reqs()
            check('%s disable aborts the request itself (transport destroyed)' % tag, rq[0]['destroyed'], rq)
            check('%s timers settled: 15 s deadline and request-budget timers cleared' % tag, s.long_timers() == RELEASED, (s.long_timers(), RELEASED))
            check('%s loading state reset (diagnostics, Cancel button, method)' % tag, not s.load_active() and s.cancel_button_disabled() and s.load_method() == 'cancelled', s.load_method())
            cfg_now = json.loads(s.store()[KEY]['dat-theme-config'])
            check('%s previous wallpaper kept visible and saved custom URL intact' % tag, is_batman(s.token()) and cfg_now['profiles'][UID]['wallpaper']['url'] == CUSTOM_URL, tail(s.token()))
            on(s); rq = s.node_reqs()
            check('%s re-enable: exactly one fresh request, timers not accumulating' % tag, len(rq) == 2 and sum(1 for r in rq if not r['destroyed']) == 1 and s.long_timers() == pend, (rq, s.long_timers(), pend))
            s.release_node(0)
            check('%s late response of the cancelled request changes nothing (no wallpaper, no blob)' % tag, is_batman(s.token()) and s.blobs()['created'] == [], (tail(s.token()), s.blobs()))
            s.release_node(1); b = s.blobs()
            check('%s fresh request completes: custom wallpaper active as the single blob, timers settled, no errors' % tag, s.token() == 'url("%s")' % b['created'][0] and len(b['created']) == 1 and b['revoked'] == [] and s.long_timers() == BASE and not s.real_errors(), (b, s.long_timers(), s.real_errors()))
        except Exception as e: check('%s did not complete (test step raised)' % tag, False, repr(e)[:110])
        finally: s.close()

    s = Session(p, SRC, seed=SEED_TWO)
    try:
        custom_pending(s, __holdBlobLoad=True); pend = s.long_timers(); b = s.blobs(); im = s.imgs()
        check('L8 setup: Blob URL created, blob image still loading', len(b['created']) == 1 and b['revoked'] == [] and im[-1]['onload'] and im[-1]['src'] == '' and is_batman(s.token()), (b, im))
        off(s); b = s.blobs(); im = s.imgs()
        check('L8 disable revokes the pending Blob URL and detaches the blob image', b['revoked'] == b['created'] and im[-1] == {'src': '', 'onload': False, 'onerror': False}, (b, im))
        check('L8 timers settled, loading state reset, previous wallpaper kept', s.long_timers() == RELEASED and not s.load_active() and s.cancel_button_disabled() and is_batman(s.token()), (s.long_timers(), tail(s.token())))
        on(s); rq = s.node_reqs(); b = s.blobs()
        check('L8 re-enable: exactly one fresh request and one fresh Blob URL', len(rq) == 2 and len(b['created']) == 2 and len(s.page.evaluate('()=>window.__heldBlob')) == 2, (len(rq), b))
        s.set_flag('__holdBlobLoad', False); s.release_blob_loads(); b = s.blobs()
        check('L8 late load of the cancelled image cannot change anything; fresh blob becomes the wallpaper', s.token() == 'url("%s")' % b['created'][1] and b['revoked'] == [b['created'][0]] and s.long_timers() == BASE and not s.real_errors(), (tail(s.token()), b, s.real_errors()))
    except Exception as e: check('L8 did not complete (test step raised)', False, repr(e)[:110])
    finally: s.close()

    for order in ('old-first', 'new-first'):
        s = Session(p, SRC, seed=SEED_TWO)
        try:
            # hold decode only AFTER Batman has loaded, so the custom blob's decode is the pending one
            custom_pending(s, __holdDecode=True); b = s.blobs()
            check('L9[%s] setup: custom Blob image decode pending' % order, s.decode_state()['decodes'] >= 1 and len(b['created']) == 1 and is_batman(s.token()), (s.decode_state(), b))
            decodes_before = s.decode_state()['decodes']
            off(s); b = s.blobs()
            check('L9[%s] disable revokes the Blob URL; timers settled; loading reset' % order, b['revoked'] == b['created'] and s.long_timers() == RELEASED and not s.load_active() and s.cancel_button_disabled(), (b, s.long_timers()))
            on(s, 1200); b = s.blobs(); d = s.page.evaluate('()=>window.__decodes.length')
            check('L9[%s] re-enable: exactly one fresh blob + one fresh decode' % order, len(b['created']) == 2 and d == decodes_before + 1, (len(b['created']), d, decodes_before))
            if order == 'old-first':
                s.resolve_decode(decodes_before - 1); ok = is_batman(s.token()); s.resolve_decode(decodes_before)
                check('L9[old-first] stale decode resolving first changes nothing; fresh one applies its own blob', ok and s.token() == 'url("%s")' % b['created'][1], tail(s.token()))
            else:
                s.resolve_decode(decodes_before); s.reject_decode(decodes_before - 1)
                check('L9[new-first] stale decode REJECTING later cannot undo the fresh wallpaper', s.token() == 'url("%s")' % b['created'][1] and b['created'][1] not in s.blobs()['revoked'], tail(s.token()))
        except Exception as e: check('L9[%s] did not complete (test step raised)' % order, False, repr(e)[:110])
        finally: s.close()

    # ---------------- repeated cycles while held: nothing accumulates ----------------
    N = 5
    s = Session(p, SRC, seed=SEED_BATMAN, hold_load=True)
    try:
        s.start_plugin(); steady = s.long_timers(); series = []
        for _ in range(N): off(s, 300); on(s, 500); series.append((len(live(s)), s.long_timers()))
        check('L10a default image x%d cycles: always one live image, constant timers, every old request aborted' % N, all(x == (1, steady) for x in series) and len(aborted(s)) == N, (series, len(aborted(s))))
        s.release_held(); s.page.wait_for_timeout(1200)
        check('L10a after the cycles the single remaining attempt completes', is_batman(s.token()) and s.long_timers() == BASE, (tail(s.token()), s.long_timers()))
    except Exception as e: check('L10a did not complete (test step raised)', False, repr(e)[:110])
    finally: s.close()

    s = Session(p, SRC, seed=SEED_TWO)
    try:
        custom_pending(s, __holdNode=True); steady = s.long_timers(); series = []
        for _ in range(N): off(s, 300); on(s, 500); rq = s.node_reqs(); series.append((sum(1 for r in rq if not r['destroyed']), s.long_timers()))
        rq = s.node_reqs()
        check('L10b HTTPS x%d cycles: one live request, constant timers, %d destroyed, no blobs' % (N, N), all(x == (1, steady) for x in series) and len(rq) == N + 1 and sum(r['destroyed'] for r in rq) == N and s.blobs()['created'] == [], (series, len(rq)))
        s.release_node(N); b = s.blobs()
        check('L10b the one remaining request completes with a single blob', s.token() == 'url("%s")' % b['created'][0] and len(b['created']) == 1 and s.long_timers() == BASE, (b, s.long_timers()))
    except Exception as e: check('L10b did not complete (test step raised)', False, repr(e)[:110])
    finally: s.close()

    s = Session(p, SRC, seed=SEED_TWO)
    try:
        custom_pending(s, __holdBlobLoad=True); series = []
        for _ in range(N): off(s, 300); on(s, 700); b = s.blobs(); series.append((len(b['created']) - len(b['revoked']), s.long_timers()))
        steady = series[0][1]; b = s.blobs()
        check('L10c blob load x%d cycles: exactly one un-revoked Blob URL at any time, constant timers' % N, all(x == (1, steady) for x in series) and len(b['created']) == N + 1 and len(b['revoked']) == N, (series, b))
    except Exception as e: check('L10c did not complete (test step raised)', False, repr(e)[:110])
    finally: s.close()

    # ---------------- completed wallpapers still do not reload ----------------
    s = Session(p, SRC, seed=SEED_TWO)
    try:
        s.start_plugin(); s.select_profile(UID, 1800); tok = s.token(); b0 = s.blobs()
        off(s); on(s, 1000)
        check('L11 completed CUSTOM wallpaper: ordinary disable/re-enable makes no new request, keeps blob', len(s.node_reqs()) == 1 and s.token() == tok and tok == 'url("%s")' % b0['created'][0] and s.blobs()['revoked'] == [], (len(s.node_reqs()), s.blobs()))
    except Exception as e: check('L11 did not complete (test step raised)', False, repr(e)[:110])
    finally: s.close()

print('\n%d/%d passed' % (sum(c for _, c in results), len(results)))
with open('tests/cancellation_results.json', 'w', encoding='utf-8') as output:
    json.dump(results, output, indent=1)
sys.exit(0 if all(c for _, c in results) else 1)
