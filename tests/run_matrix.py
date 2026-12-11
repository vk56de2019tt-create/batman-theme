import json, sys
sys.path.insert(0, 'tests')
from live_harness import run, Session, KEY, BATMAN_URL, LEGACY_URL, CUSTOM_URL
from playwright.sync_api import sync_playwright
B = sys.argv[1] if len(sys.argv) > 1 else 'src/dat-theme-batman.js'
BASE = 'baseline/externalized-intermediate/Dat-theme-Discord-4.2.1-beta.17.txt'
results = []
def check(name, cond, detail=''):
    results.append((name, bool(cond), detail)); print(('PASS ' if cond else 'FAIL ') + name + (('  [' + str(detail) + ']') if detail else ''))
seed_from = lambda c: {KEY: {'dat-theme-config': json.dumps(c)}}
is_batman = lambda t: t.endswith(BATMAN_URL + '")')
is_legacy = lambda t: t.endswith(LEGACY_URL + '")')
is_svg = lambda t: 'data:image/svg' in t
is_blob = lambda t: t.startswith('url("blob:')
tail = lambda t: t[-48:]

# ---- S1 fresh install ----
r = run(B, {}); cfg = r['config']
check('S1 fresh install: pinned Batman WebP applied', is_batman(r['token']), tail(r['token']))
check('S1 fresh install: exactly one Batman request, to the commit-pinned URL', r['hits'] == {'batman': 1, 'legacy': 0, 'custom': 0} and r['urls'] == [BATMAN_URL], r['hits'])
check('S1 fresh install: no blob/object URLs on default path, no errors, no unexpected requests', r['createObjectURL_calls'] == 0 and not r['errors'] and not r['other_requests'], (r['createObjectURL_calls'], r['errors'], r['other_requests']))
check('S1 fresh install: Batman is the active profile', cfg['activeProfileId'] == 'builtin:batman', cfg['activeProfileId'])
check('S1 stored config holds no image bytes', 'base64' not in json.dumps(cfg) and len(json.dumps(cfg)) < 6000, len(json.dumps(cfg)))
def mk(active, **prefs):
    c = json.loads(json.dumps(cfg)); c['activeProfileId'] = active; c['preferences']['manualProfileId'] = active; c['preferences'].update(prefs); c['preferences']['setupComplete'] = True; return c
uid = 'user:0123456789abcdef0123'
def with_user(active_base, profile):
    c = mk(active_base); c['profiles'][uid] = dict(id=uid, kind='user', **profile); c['activeProfileId'] = uid; c['preferences']['manualProfileId'] = uid; return c

# ---- S2 offline fallback and recovery ----
r = run(B, {'fail': True, 'steps': ['unfail', 'restart']})
check('S2 offline: falls back to the built-in SVG, no uncaught errors', is_svg(r['token']) and not r['errors'], r['errors'])
check('S2 retry after recovery loads Batman (no permanent latch)', is_batman(r['after'][-1]['token']), tail(r['after'][-1]['token']))

# ---- Built-in default wallpaper per profile (fix 2) ----
r = run(B, {'seed': seed_from(mk('builtin:batman'))})
check('P1 Batman preset -> Batman WebP only', is_batman(r['token']) and r['hits']['batman'] == 1 and r['hits']['legacy'] == 0, r['hits'])
for pid in ('builtin:porcelain-gold', 'builtin:minimal', 'builtin:clarity'):
    r = run(B, {'seed': seed_from(mk(pid))})
    check('P2 %s -> original desktop.jpeg, Batman never requested' % pid, is_legacy(r['token']) and r['hits']['legacy'] == 1 and r['hits']['batman'] == 0, (tail(r['token']), r['hits']))
r = run(B, {'seed': seed_from(mk('builtin:midnight'))})
check('P3 Midnight -> built-in SVG, zero hosted requests', is_svg(r['token']) and r['hits']['batman'] == 0 and r['hits']['legacy'] == 0, r['hits'])
r = run(B, {'seed': seed_from(with_user('builtin:batman', dict(name='Bat dark', mode='dark', sourcePresetId='builtin:batman', wallpaper=dict(url=''))))})
check('P4 Batman clone (dark) -> Batman WebP', is_batman(r['token']) and r['hits']['batman'] == 1, r['hits'])
r = run(B, {'seed': seed_from(with_user('builtin:batman', dict(name='Bat light', mode='light', sourcePresetId='builtin:batman', wallpaper=dict(url=''))))})
check('P5 Batman clone with color mode changed to LIGHT -> still Batman WebP', is_batman(r['token']) and r['hits']['batman'] == 1 and r['hits']['legacy'] == 0, (tail(r['token']), r['hits']))
r = run(B, {'seed': seed_from(with_user('builtin:batman', dict(name='Mid', mode='dark', sourcePresetId='builtin:midnight', wallpaper=dict(url=''))))})
check('P6 Midnight clone -> SVG, no hosted requests', is_svg(r['token']) and sum(r['hits'].values()) == 0, r['hits'])
r = run(B, {'seed': seed_from(with_user('builtin:batman', dict(name='Porc', mode='light', sourcePresetId='builtin:porcelain-gold', wallpaper=dict(url=''))))})
check('P7 Porcelain clone (light) -> desktop.jpeg', is_legacy(r['token']) and r['hits']['batman'] == 0, r['hits'])

# ---- Custom wallpaper: real success, precedence, persistence, restore (via real UI) ----
custom_profile = dict(name='Mine', mode='dark', sourcePresetId='builtin:batman', wallpaper=dict(url=CUSTOM_URL))
r = run(B, {'seed': seed_from(with_user('builtin:batman', custom_profile))})
check('C1 custom wallpaper actually becomes active (decoded blob from the custom URL)', is_blob(r['token']) and r['hits']['custom'] == 1, (tail(r['token']), r['hits']))
check('C1 custom wallpaper takes precedence: Batman and legacy never requested', r['hits']['batman'] == 0 and r['hits']['legacy'] == 0 and not r['errors'], (r['hits'], r['errors']))
saved = json.loads(r['bd_store'][KEY]['dat-theme-config'])
check('C1 saved custom URL intact', saved['profiles'][uid]['wallpaper']['url'] == CUSTOM_URL, saved['profiles'][uid]['wallpaper'])
r2 = run(B, {'seed': r['bd_store']})
check('C2 persistence: after a reload from stored data the custom wallpaper is active again', is_blob(r2['token']) and r2['hits']['batman'] == 0, (tail(r2['token']), r2['hits']))
with sync_playwright() as p:
    s = Session(p, B, seed=seed_from(with_user('builtin:batman', custom_profile)))
    try:
        s.start_plugin(); was_custom = is_blob(s.token())
        s.click('#dt-wallpaper-reset', 1800)
        stored = json.loads(s.store()[KEY]['dat-theme-config'])['profiles'][uid]['wallpaper']['url']
        check('C3 "Use profile default background" (real button) restores Batman and clears the saved URL', was_custom and is_batman(s.token()) and stored == '', (was_custom, tail(s.token()), repr(stored)))
    finally: s.close()

# ---- Version in About panel (fix 4) ----
import re as _re
_SRC = open(B, encoding='utf-8').read()
VERSION = _re.search(r"const VERSION = '([^']+)'", _SRC).group(1)
with sync_playwright() as p:
    s = Session(p, B, seed=seed_from(mk('builtin:batman')))
    try:
        s.start_plugin(); s.open_settings()
        about = s.page.evaluate("()=>{const h=[...document.querySelectorAll('#dat-theme-settings-dialog h3')].find(x=>x.textContent.includes('About')); return h? h.nextElementSibling.textContent : ''}")
        check('A1 About panel shows the live Batman Edition VERSION, no stale beta.17 text',
              ('Batman Theme ' + VERSION + ' (Batman Edition') in about and '(desktop preview)' not in about.replace('Batman Edition · desktop preview)', ''), about[:70])
    finally: s.close()

# ---- Switching, restart, migration (unchanged from first pass) ----
r = run(B, {'steps': ['profile:builtin:midnight', 'profile:builtin:batman', 'profile:builtin:porcelain-gold']})
a = r['after']
check('S7 Batman -> Midnight -> Batman -> Porcelain repaint correctly each time', is_svg(a[0]['token']) and is_batman(a[1]['token']) and is_legacy(a[2]['token']), [tail(x['token'])[-20:] for x in a])
check('S7 switching makes bounded requests (<=1 Batman, <=1 legacy)', a[2]['hits']['batman'] <= 1 and a[2]['hits']['legacy'] <= 1, a[2]['hits'])
r = run(B, {'steps': ['restart', 'restart', 'restart']})
check('S8 plugin-level stop/start x3: Batman applied, no errors, no blob URLs', is_batman(r['after'][-1]['token']) and not r['errors'] and r['createObjectURL_calls'] == 0, (r['errors'], r['createObjectURL_calls']))
r = run(B, {'seed': seed_from(with_user('builtin:batman', dict(name='Old', mode='dark')))})
check('S9 old profile without a wallpaper field migrates without errors', not r['errors'] and r['token'] != '', r['errors'])

# ---- Baseline parity on the externalized intermediate ----
rb = run(BASE, {'seed': seed_from(mk('builtin:midnight'))})
check('B1 baseline Midnight: SVG, zero hosted requests (identical to derived P3)', is_svg(rb['token']) and sum(rb['hits'].values()) == 0)
rb = run(BASE, {'seed': seed_from(mk('builtin:porcelain-gold'))})
rd = run(B, {'seed': seed_from(mk('builtin:porcelain-gold'))})
check('B2 light preset: derived build requests the SAME wallpaper URL as the baseline', rb['urls'] == rd['urls'] == [LEGACY_URL] and rb['token'] == rd['token'], (rb['urls'], rd['urls']))
print('\n%d/%d passed' % (sum(1 for x in results if x[1]), len(results)))
with open('tests/matrix_results.json', 'w', encoding='utf-8') as output:
    json.dump(results, output, indent=1)
sys.exit(0 if all(x[1] for x in results) else 1)
