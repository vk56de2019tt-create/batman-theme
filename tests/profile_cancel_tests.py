"""Cancellation tests for CHANGING PROFILE (wallpaper choice), BLOCKED saved URLs, PAGEHIDE and plugin TEARDOWN
while the hosted default wallpaper (Batman WebP / legacy JPEG) is pending.
Profile changes are made through the REAL profile selector (#dt-profile-select); pagehide/pageshow are real window events;
teardown uses the plugin's own stop() (which runs the 'wallpaper-manager' teardown via surrenderRuntime).
Private functions are never called. They assert ACTUAL cancellation: Chromium net::ERR_ABORTED, image src cleared and
onload/onerror detached, long timers back to the idle baseline, exactly-one fresh request, and that late
resolve/reject of the old decode (or release of the old network request) cannot change the wallpaper.
Mocked BetterDiscord API in real Chromium (not real Discord); synthetic images."""
import json, sys
sys.path.insert(0, 'tests')
from live_harness import Session, run, KEY, BATMAN_URL, LEGACY_URL, CUSTOM_URL
from playwright.sync_api import sync_playwright
SRC = sys.argv[1] if len(sys.argv) > 1 else 'src/dat-theme-batman.js'
results = []
def check(name, cond, detail=''):
    results.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ') + name + (('  [%s]' % (detail,)) if detail else ''))
tail = lambda t: t[-44:]
is_batman = lambda t: t.endswith(BATMAN_URL + '")')
is_legacy = lambda t: t.endswith(LEGACY_URL + '")')
is_svg = lambda t: 'data:image/svg' in t
CLEARED = {'src': '', 'onload': False, 'onerror': False}
UID = 'user:0123456789abcdef0123'      # dark, Batman-derived, valid custom wallpaper
SVG = 'user:1111111111111111111a'      # dark, Midnight-derived, no wallpaper -> built-in SVG
BLK = 'user:2222222222222222222b'      # dark, Batman-derived, BLOCKED saved wallpaper URL
BCL = 'user:3333333333333333333c'      # dark, Batman-derived clone, no wallpaper -> Batman default
BLT = 'user:4444444444444444444d'      # LIGHT, Batman-derived clone, no wallpaper -> Batman default (different choice key)
BLOCKED_URL = 'https://localhost/blocked.png'

cfg = run(SRC, {})['config']; cfg['preferences']['setupComplete'] = True
def seed(active):
    c = json.loads(json.dumps(cfg)); P = c['profiles']
    P[UID] = dict(id=UID, kind='user', name='Custom', mode='dark', sourcePresetId='builtin:batman', wallpaper=dict(url=CUSTOM_URL))
    P[SVG] = dict(id=SVG, kind='user', name='SvgDark', mode='dark', sourcePresetId='builtin:midnight', wallpaper=dict(url=''))
    P[BLK] = dict(id=BLK, kind='user', name='Blocked', mode='dark', sourcePresetId='builtin:batman', wallpaper=dict(url=BLOCKED_URL))
    P[BCL] = dict(id=BCL, kind='user', name='BatClone', mode='dark', sourcePresetId='builtin:batman', wallpaper=dict(url=''))
    P[BLT] = dict(id=BLT, kind='user', name='BatLight', mode='light', sourcePresetId='builtin:batman', wallpaper=dict(url=''))
    c['activeProfileId'] = active; c['preferences']['manualProfileId'] = active
    return {KEY: {'dat-theme-config': json.dumps(c)}}
live = lambda s: [i for i in s.imgs() if i['src']]
aborted = lambda s: [u for u, f in s.failed if u == BATMAN_URL and 'ERR_ABORTED' in str(f)]
def stored_url(s, pid): return json.loads(s.store()[KEY]['dat-theme-config'])['profiles'][pid]['wallpaper']['url']

with sync_playwright() as p:
    s = Session(p, SRC, seed=seed('builtin:midnight'))
    try: s.start_plugin(); BASE = s.long_timers()
    finally: s.close()
    # BASE includes the appearance controller's timer for the next automatic time-locked
    # window boundary (Catwoman 00:00-01:00 / Joker 02:00-03:00). RELEASED is what must
    # remain once the plugin releases its work (pagehide / stop): every long timer gone.
    RELEASED = 0
    print('reference: idle long timers =', BASE, '| after release =', RELEASED)

    def pending(start='builtin:batman', **kw):
        s = Session(p, SRC, seed=seed(start), hold_load=True, **kw); s.start_plugin()
        return s

    # ---- A: profile change during pending default LOAD ----
    s = pending()
    try:
        t0 = s.long_timers()
        check('A setup: Batman request held, one live image, fallback timer armed', len(s.held) == 1 and len(live(s)) == 1 and t0 > BASE, (len(s.held), len(live(s)), t0, BASE))
        s.select_profile('builtin:midnight')
        check('A old image cancelled: src cleared, load/error handlers detached', s.imgs() == [CLEARED], s.imgs())
        check('A the browser aborted the pending Batman request', len(aborted(s)) == 1, s.failed)
        check('A fallback timer cleared (long timers back to idle baseline)', s.long_timers() == BASE, (s.long_timers(), BASE))
        check('A Midnight shows its built-in SVG; no new hosted request was started', is_svg(s.token()) and s.hits == {'batman': 1, 'legacy': 0, 'custom': 0}, (tail(s.token()), s.hits))
        s.release_held(); s.page.wait_for_timeout(1000)
        check('A late result of the old request cannot apply (still SVG, no errors)', is_svg(s.token()) and not s.real_errors(), (tail(s.token()), s.real_errors()))
    except Exception as e: check('A did not complete (test step raised)', False, repr(e)[:110])
    finally: s.close()

    # ---- B: profile change during pending default DECODE (old decode resolves / rejects afterwards) ----
    for how in ('resolve', 'reject'):
        s = Session(p, SRC, seed=seed('builtin:batman'), hold_decode=True)
        try:
            s.start_plugin()
            check('B[%s] setup: image loaded, decode held, wallpaper not applied' % how, s.decode_state() == {'decodes': 1, 'srcSets': 1} and not is_batman(s.token()), s.decode_state())
            s.select_profile(SVG)
            check('B[%s] old image detached and source cleared; long timers at baseline' % how, s.imgs() == [CLEARED] and s.long_timers() == BASE, (s.imgs(), s.long_timers()))
            before = s.token()
            (s.resolve_decode if how == 'resolve' else s.reject_decode)(0)
            check('B[%s] late old decode %s changes nothing: SVG profile keeps its built-in wallpaper' % (how, how), s.token() == before and is_svg(s.token()) and not is_batman(s.token()), tail(s.token()))
            check('B[%s] no replacement Batman request, nothing live, config intact' % how, s.decode_state() == {'decodes': 1, 'srcSets': 1} and not live(s) and s.config()['activeProfileId'] == SVG, (s.decode_state(), len(live(s))))
        except Exception as e: check('B[%s] did not complete (test step raised)' % how, False, repr(e)[:110])
        finally: s.close()

    # ---- C: switch to a valid custom-wallpaper profile ----
    s = pending()
    try:
        s.select_profile(UID, 2200); b = s.blobs()
        check('C old Batman request cancelled (src cleared, handlers detached, browser aborted)', s.imgs() == [CLEARED] and len(aborted(s)) == 1, (s.imgs(), len(aborted(s))))
        check('C only the custom wallpaper becomes active: one desktop HTTPS request, one blob, applied', len(s.node_reqs()) == 1 and len(b['created']) == 1 and s.token() == 'url("%s")' % b['created'][0], (len(s.node_reqs()), b, tail(s.token())))
        check('C no outstanding long timers; Batman was requested only once', s.long_timers() == BASE and s.hits['batman'] == 1, (s.long_timers(), s.hits))
        s.release_held(); s.page.wait_for_timeout(1000)
        check('C late old Batman result cannot replace the custom wallpaper', s.token() == 'url("%s")' % b['created'][0] and not s.real_errors(), (tail(s.token()), s.real_errors()))
    except Exception as e: check('C did not complete (test step raised)', False, repr(e)[:110])
    finally: s.close()

    # ---- D: switch to a profile whose saved wallpaper URL is BLOCKED ----
    for mode in ('load', 'decode'):
        s = Session(p, SRC, seed=seed('builtin:batman'), hold_load=(mode == 'load'), hold_decode=(mode == 'decode'))
        try:
            s.start_plugin(); prev = s.token()
            s.select_profile(BLK, 1200)
            check('D[%s] policy branch taken (blocked-policy), nothing fetched for the blocked URL' % mode, s.load_method() == 'blocked-policy' and len(s.node_reqs()) == 0 and BLOCKED_URL not in [u for u, _ in s.failed] and not [u for u in s.other if 'localhost' in u], (s.load_method(), s.other))
            check('D[%s] old Batman work cancelled: image cleared + detached, timers at baseline' % mode, s.imgs() == [CLEARED] and s.long_timers() == BASE, (s.imgs(), s.long_timers()))
            if mode == 'load': check('D[load] browser aborted the pending Batman request', len(aborted(s)) == 1, s.failed)
            check('D[%s] blocked URL preserved in the profile; previous visible wallpaper unchanged; no Batman substituted' % mode, stored_url(s, BLK) == BLOCKED_URL and s.token() == prev and not is_batman(s.token()), (stored_url(s, BLK), tail(s.token()), tail(prev)))
            if mode == 'load': s.release_held(); s.page.wait_for_timeout(1000)
            else: s.resolve_decode(0); s.reject_decode(0)
            check('D[%s] late Batman completion cannot change the visible wallpaper; URL still preserved' % mode, s.token() == prev and stored_url(s, BLK) == BLOCKED_URL and not s.real_errors(), (tail(s.token()), s.real_errors()))
            s.select_profile('builtin:midnight', 800)
            check('D[%s] later switch to another profile still works afterwards (Midnight SVG)' % mode, is_svg(s.token()), tail(s.token()))
        except Exception as e: check('D[%s] did not complete (test step raised)' % mode, False, repr(e)[:110])
        finally: s.close()

    # ---- E: switch to the legacy hosted light wallpaper ----
    s = pending()
    try:
        s.select_profile('builtin:porcelain-gold', 2000)
        check('E old Batman request cancelled (src cleared, handlers detached, browser aborted)', s.imgs() == [CLEARED] and len(aborted(s)) == 1, (s.imgs(), len(aborted(s))))
        check('E exactly one legacy request, applied; Batman requested only once', s.hits == {'batman': 1, 'legacy': 1, 'custom': 0} and is_legacy(s.token()), (s.hits, tail(s.token())))
        check('E timers at baseline', s.long_timers() == BASE, (s.long_timers(), BASE))
        s.release_held(); s.page.wait_for_timeout(1000)
        check('E late old Batman result cannot replace the legacy wallpaper', is_legacy(s.token()) and not s.real_errors(), (tail(s.token()), s.real_errors()))
    except Exception as e: check('E did not complete (test step raised)', False, repr(e)[:110])
    finally: s.close()

    # ---- G: Batman-derived profile -> another profile while still loading ----
    s = pending(BCL)
    try:
        check('G1 setup: Batman-derived clone has its Batman request pending', len(s.held) == 1 and len(live(s)) == 1, (len(s.held), len(live(s))))
        s.select_profile('builtin:midnight')
        check('G1 clone -> Midnight cancels the pending Batman request', s.imgs() == [CLEARED] and len(aborted(s)) == 1 and s.long_timers() == BASE and is_svg(s.token()), (s.imgs(), len(aborted(s)), s.long_timers()))
        s.release_held(); s.page.wait_for_timeout(800)
        check('G1 late old result cannot apply', is_svg(s.token()), tail(s.token()))
    except Exception as e: check('G1 did not complete (test step raised)', False, repr(e)[:110])
    finally: s.close()
    s = pending()
    try:
        s.select_profile(BLT)
        im = s.imgs()
        # Old and new image use the SAME URL, so Chromium coalesces them into one in-flight network request: no
        # ERR_ABORTED is expected here. What must hold is that the OLD IMAGE is cancelled and exactly ONE new image exists.
        check('G2 Batman -> Batman-derived LIGHT clone: old image cancelled (src cleared, handlers detached), exactly one new image live',
              len(im) == 2 and im[0] == CLEARED and bool(im[1]['src']) and len(live(s)) == 1 and s.hits['batman'] == 1 and len(s.held) == 1, (im, s.hits, len(s.held)))
        s.release_held(); s.page.wait_for_timeout(1200)
        check('G2 the replacement completes and applies Batman once; no leftover timers or errors', is_batman(s.token()) and s.long_timers() == BASE and not s.real_errors(), (tail(s.token()), s.long_timers(), s.real_errors()))
    except Exception as e: check('G2 did not complete (test step raised)', False, repr(e)[:110])
    finally: s.close()
    s = pending()
    try:
        s.select_profile(BCL)
        check('G3 Batman -> Batman-derived dark clone (same wallpaper): request NOT restarted (de-duplicated), still one live', len(live(s)) == 1 and s.hits['batman'] == 1 and len(aborted(s)) == 0, (len(live(s)), s.hits, len(aborted(s))))
    except Exception as e: check('G3 did not complete (test step raised)', False, repr(e)[:110])
    finally: s.close()

    # ---- F: pagehide and teardown ----
    for kind in ('load', 'decode'):
        s = Session(p, SRC, seed=seed('builtin:batman'), hold_load=(kind == 'load'), hold_decode=(kind == 'decode'))
        try:
            s.start_plugin(); t0 = s.long_timers()
            if kind == 'load': check('F1[load] setup: request held, timer armed', len(s.held) == 1 and len(live(s)) == 1 and t0 > BASE, (len(s.held), t0, BASE))
            else: check('F1[decode] setup: decode held', s.decode_state() == {'decodes': 1, 'srcSets': 1}, s.decode_state())
            s.page.evaluate("()=>window.dispatchEvent(new Event('pagehide'))"); s.page.wait_for_timeout(500)
            check('F1[%s] pagehide releases the image: src cleared, handlers detached' % kind, s.imgs() == [CLEARED], s.imgs())
            if kind == 'load': check('F1[load] browser aborted the request', len(aborted(s)) == 1, s.failed)
            check('F1[%s] timers released (baseline)' % kind, s.long_timers() == RELEASED, (s.long_timers(), RELEASED))
            before = s.token()
            if kind == 'load': s.release_held()
            else: s.resolve_decode(0); s.reject_decode(0)
            s.page.wait_for_timeout(700)
            check('F1[%s] old callbacks cannot change the wallpaper while hidden' % kind, s.token() == before and not is_batman(s.token()), (tail(s.token()), tail(before)))
            s.page.evaluate("()=>window.dispatchEvent(new Event('pageshow'))"); s.page.wait_for_timeout(1200)
            st = s.decode_state()
            check('F1[%s] pageshow restoration starts exactly one fresh attempt' % kind, st['srcSets'] == 2 and len(live(s)) == 1 and (len(s.held) == 1 if kind == 'load' else st['decodes'] == 2), (st, len(live(s)), len(s.held)))
            if kind == 'load': s.release_held(); s.page.wait_for_timeout(1200)
            else: s.resolve_decode(1); s.page.wait_for_timeout(500)
            check('F1[%s] the fresh attempt applies Batman; timers at baseline; no errors' % kind, is_batman(s.token()) and s.long_timers() == BASE and not s.real_errors(), (tail(s.token()), s.long_timers(), s.real_errors()))
        except Exception as e: check('F1[%s] did not complete (test step raised)' % kind, False, repr(e)[:110])
        finally: s.close()

    for kind in ('load', 'decode'):
        s = Session(p, SRC, seed=seed('builtin:batman'), hold_load=(kind == 'load'), hold_decode=(kind == 'decode'))
        try:
            s.start_plugin()
            s.page.evaluate("()=>window.__inst.stop()"); s.page.wait_for_timeout(500)
            check('F2[%s] stop() releases the default image: src cleared, handlers detached' % kind, s.imgs() == [CLEARED], s.imgs())
            if kind == 'load': check('F2[load] browser aborted the request', len(aborted(s)) == 1, s.failed)
            check('F2[%s] timers released (baseline)' % kind, s.long_timers() == RELEASED, (s.long_timers(), RELEASED))
            if kind == 'load': s.release_held()
            else: s.resolve_decode(0); s.reject_decode(0)
            s.page.wait_for_timeout(800)
            check('F2[%s] old callbacks cannot repaint after stop (no wallpaper token, no Batman background)' % kind, not is_batman(s.token()) and s.token() == '', tail(s.token()))
            s.page.evaluate("()=>{window.__inst=new window.__Plugin({}); window.__inst.start();}"); s.page.wait_for_timeout(1500)
            st = s.decode_state()
            check('F2[%s] start() of a new instance begins exactly one fresh attempt; old one stays dead' % kind, st['srcSets'] == 2 and len(live(s)) == 1 and (len(s.held) == 1 if kind == 'load' else st['decodes'] == 2), (st, len(live(s)), len(s.held)))
            if kind == 'load': s.release_held(); s.page.wait_for_timeout(1200)
            else: s.resolve_decode(1); s.page.wait_for_timeout(500)
            check('F2[%s] restart completes: Batman applied, timers at baseline, no errors' % kind, is_batman(s.token()) and s.long_timers() == BASE and not s.real_errors(), (tail(s.token()), s.long_timers(), s.real_errors()))
        except Exception as e: check('F2[%s] did not complete (test step raised)' % kind, False, repr(e)[:110])
        finally: s.close()

print('\n%d/%d passed' % (sum(c for _, c in results), len(results)))
with open('tests/profile_cancel_results.json', 'w', encoding='utf-8') as output:
    json.dump(results, output, indent=1)
sys.exit(0 if all(c for _, c in results) else 1)
