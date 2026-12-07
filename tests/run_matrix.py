import json, sys
sys.path.insert(0, 'tests')
from live_harness import run
B, BASE = 'src/dat-theme-batman.js', 'baseline/dat-theme-4.2.1-beta.17.js'
BAT = r'batman-moon\.webp'; OLD = r'desktop\.jpeg'
KEY = 'dat-theme-localstorage-v1'
results = []
def check(name, cond, detail=''):
    results.append((name, bool(cond), detail)); print(('PASS ' if cond else 'FAIL ') + name + (('  [' + str(detail) + ']') if detail else ''))
def seed_from(cfg_obj): return {KEY: {'dat-theme-config': json.dumps(cfg_obj)}}
is_batman = lambda t: 'batman-moon.webp' in t
is_svg = lambda t: 'data:image/svg' in t

# S1 fresh install
r = run(B, BAT, {})
cfg = json.loads(r['stored_cfg']) if r['stored_cfg'] else None
check('S1 fresh install: Batman wallpaper applied', is_batman(r['token']), r['token'][-45:])
check('S1 fresh install: exactly one asset request', r['asset_requests'] == 1, r['asset_requests'])
check('S1 fresh install: no blob/object URLs on default path', r['createObjectURL_calls'] == 0)
check('S1 fresh install: no console/page errors', not r['errors'], r['errors'])
check('S1 fresh install: no unexpected network requests', not r['other_requests'], r['other_requests'])
check('S1 fresh install: Batman is active profile', cfg and cfg.get('activeProfileId') == 'builtin:batman', cfg and cfg.get('activeProfileId'))
check('S1 stored config contains no image bytes', cfg and 'base64' not in json.dumps(cfg) and len(json.dumps(cfg)) < 6000, cfg and len(json.dumps(cfg)))
def mk(active, **prefs):
    c = json.loads(json.dumps(cfg)); c['activeProfileId'] = active; c['preferences']['manualProfileId'] = active; c['preferences'].update(prefs); c['preferences']['setupComplete'] = True; return c

# S2 failure -> SVG fallback -> later retry succeeds
r = run(B, BAT, {'fail': True, 'steps': ['unfail', 'restart']})
check('S2 offline: falls back to built-in SVG', is_svg(r['token']), r['token'][-45:])
check('S2 offline: no uncaught errors', not r['errors'], r['errors'])
check('S2 retry after recovery loads Batman (no permanent latch)', is_batman(r['after'][-1]['token']), r['after'][-1])

# S3 existing Midnight: unchanged (SVG, no request)
r = run(B, BAT, {'seed': seed_from(mk('builtin:midnight'))})
check('S3 Midnight unchanged: SVG fallback, zero asset requests', is_svg(r['token']) and r['asset_requests'] == 0, (r['token'][:30], r['asset_requests']))
# S4 existing light preset: hosted default (now Batman) -- documented behavior change
r = run(B, BAT, {'seed': seed_from(mk('builtin:porcelain-gold'))})
check('S4 light preset uses hosted default (Batman), one request', is_batman(r['token']) and r['asset_requests'] == 1, (r['token'][:30], r['asset_requests']))
# S5 custom wallpaper user profile: Batman asset NOT requested
uid = 'user:0123456789abcdef0123'
c5 = mk('builtin:batman'); c5['profiles'][uid] = {'id': uid, 'kind': 'user', 'name': 'Mine', 'mode': 'dark', 'sourcePresetId': 'builtin:batman', 'wallpaper': {'url': 'https://example.com/custom.png'}}
c5['activeProfileId'] = uid; c5['preferences']['manualProfileId'] = uid
r = run(B, BAT, {'seed': seed_from(c5)})
check('S5 custom wallpaper profile: Batman default NOT forced', r['asset_requests'] == 0 and not is_batman(r['token']), (r['asset_requests'], r['token'][-45:]))
bd = r['bd_store'][KEY]['dat-theme-config']; saved = json.loads(bd)
check('S5 custom URL preserved in saved config', saved['profiles'][uid]['wallpaper']['url'] == 'https://example.com/custom.png')
# S6 user clone of Batman with empty URL -> hosted Batman default
c6 = mk('builtin:batman'); c6['profiles'][uid] = {'id': uid, 'kind': 'user', 'name': 'Batman Copy', 'mode': 'dark', 'sourcePresetId': 'builtin:batman', 'wallpaper': {'url': ''}}
c6['activeProfileId'] = uid; c6['preferences']['manualProfileId'] = uid
r = run(B, BAT, {'seed': seed_from(c6)})
check('S6 Batman clone (empty URL) shows Batman default', is_batman(r['token']) and r['asset_requests'] == 1, (r['token'][:30], r['asset_requests']))
# S6b user clone of Midnight (dark, empty URL) unchanged
c6b = json.loads(json.dumps(c6)); c6b['profiles'][uid]['sourcePresetId'] = 'builtin:midnight'
r = run(B, BAT, {'seed': seed_from(c6b)})
check('S6b Midnight clone unchanged (SVG, no request)', is_svg(r['token']) and r['asset_requests'] == 0, (r['token'][:30], r['asset_requests']))
# S7 live preset switching incl. same-mode dark<->dark
r = run(B, BAT, {'steps': ['profile:builtin:midnight', 'profile:builtin:batman']})
a = r['after']
check('S7 Batman -> Midnight switches to SVG', is_svg(a[0]['token']), a[0]['token'][:30])
check('S7 Midnight -> Batman restores Batman (dedupe key fix)', is_batman(a[1]['token']), a[1]['token'][:30])
check('S7 switching causes bounded requests (<=2 total)', a[1]['asset_requests'] <= 2, a[1]['asset_requests'])
# S8 repeated disable/enable
r = run(B, BAT, {'steps': ['restart', 'restart', 'restart']})
check('S8 3x stop/start: Batman still applied, no errors', is_batman(r['after'][-1]['token']) and not r['errors'], r['errors'])
check('S8 3x stop/start: bounded requests (<= 4 total, no leaks via blob)', r['after'][-1]['asset_requests'] <= 4 and r['createObjectURL_calls'] == 0, (r['after'][-1]['asset_requests'], r['createObjectURL_calls']))
# S9 old-profile migration: config lacking wallpaper field entirely
c9 = mk('builtin:batman'); c9['profiles'][uid] = {'id': uid, 'kind': 'user', 'name': 'Old', 'mode': 'dark'}
c9['activeProfileId'] = uid; c9['preferences']['manualProfileId'] = uid
r = run(B, BAT, {'seed': seed_from(c9)})
check('S9 old profile w/o wallpaper value migrates without errors', not r['errors'] and r['token'] != '', r['errors'])
# S10 baseline regression parity
rb = run(BASE, OLD, {'seed': seed_from(mk('builtin:midnight'))})
check('B1 baseline Midnight behaviour identical (SVG, 0 requests)', is_svg(rb['token']) and rb['asset_requests'] == 0)
rb = run(BASE, OLD, {'seed': seed_from(mk('builtin:porcelain-gold'))})
check('B2 baseline light preset loaded hosted default (desktop.jpeg) once', 'desktop.jpeg' in rb['token'] and rb['asset_requests'] == 1, (rb['token'][:40], rb['asset_requests']))
print('\n%d/%d passed' % (sum(1 for x in results if x[1]), len(results)))
json.dump(results, open('tests/matrix_results.json', 'w'), indent=1)
sys.exit(0 if all(x[1] for x in results) else 1)
