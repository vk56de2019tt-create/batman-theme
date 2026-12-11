"""Configurable mute-shortcut tests (Work Item A2).

The theme sounds used to be toggled by a hard-coded Ctrl+Shift+M. It is now a
normal, persisted preference (`audioMuteShortcut`) that flows through defaults,
validation, repair/migration, the settings UI and the key handler.

Covers: default value, migration of an old config that predates the key, repair
of an invalid stored value, the handler honouring the configured combo, the UI
save path, and the collision guard against the settings/palette shortcuts.
"""
import json, sys
sys.path.insert(0, 'tests')
from live_harness import Session, run, KEY
from playwright.sync_api import sync_playwright
SRC = sys.argv[1] if len(sys.argv) > 1 else 'src/dat-theme-batman.js'
results = []
def check(name, cond, detail=''):
    results.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ') + name + (('  [%s]' % (detail,)) if detail else ''))

base = run(SRC, {})['config']
base['preferences']['setupComplete'] = True

def seeded(overrides=None, drop=False):
    cfg = json.loads(json.dumps(base))
    if overrides: cfg['preferences'].update(overrides)
    if drop: cfg['preferences'].pop('audioMuteShortcut', None)
    return {KEY: {'dat-theme-config': json.dumps(cfg)}}

with sync_playwright() as p:
    # T1: default value + a config that predates the key migrates to the default
    s = Session(p, SRC, seed=seeded(drop=True))
    try:
        s.start_plugin()
        s.page.keyboard.press('Control+Shift+M'); s.page.wait_for_timeout(250)
        cfg = s.config()
        check('A2 old config without the key migrates to the default Ctrl+Shift+M',
              cfg['preferences'].get('audioMuteShortcut') == 'Ctrl+Shift+M', cfg['preferences'].get('audioMuteShortcut'))
        check('A2 default Ctrl+Shift+M toggles the theme mute', cfg['preferences'].get('audioMuted') is True, cfg['preferences'].get('audioMuted'))
    except Exception as e: check('A2 default/migration did not complete', False, repr(e)[:140])
    finally: s.close()

    # T2: an invalid stored shortcut is repaired to the default (not fatal)
    s = Session(p, SRC, seed=seeded({'audioMuteShortcut': 'M'}))
    try:
        s.start_plugin()
        s.page.keyboard.press('Control+Shift+M'); s.page.wait_for_timeout(250)
        cfg = s.config()
        check('A2 invalid stored mute shortcut is repaired to the default',
              cfg['preferences'].get('audioMuteShortcut') == 'Ctrl+Shift+M' and cfg['preferences'].get('audioMuted') is True,
              (cfg['preferences'].get('audioMuteShortcut'), cfg['preferences'].get('audioMuted')))
    except Exception as e: check('A2 invalid-repair did not complete', False, repr(e)[:140])
    finally: s.close()

    # T3: the handler honours the configured combo and ignores the old default
    s = Session(p, SRC, seed=seeded({'audioMuteShortcut': 'Ctrl+Alt+Shift+Y'}))
    try:
        s.start_plugin()
        s.page.keyboard.press('Control+Shift+M'); s.page.wait_for_timeout(200)
        after_old = s.config()['preferences'].get('audioMuted')
        s.page.keyboard.press('Control+Alt+Shift+Y'); s.page.wait_for_timeout(250)
        after_new = s.config()['preferences'].get('audioMuted')
        check('A2 old default combo does nothing when rebound', after_old is False, after_old)
        check('A2 the configured combo toggles the mute', after_new is True, after_new)
    except Exception as e: check('A2 rebound-handler did not complete', False, repr(e)[:140])
    finally: s.close()

    # T4: settings UI persists a rebind and refuses to reuse another theme shortcut
    s = Session(p, SRC, seed=seeded())
    try:
        s.start_plugin(); s.open_settings()
        help_text = s.page.inner_text('#dt-audio-mute-help')
        check('A2 settings shows the current mute shortcut (not a hard-coded label)', 'Current mute shortcut' in help_text, help_text[:60])
        s.page.evaluate("()=>{const i=document.querySelector('#dt-audio-mute-shortcut'); i.value='Ctrl+Alt+Shift+Y'; i.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#dt-audio-mute-shortcut-save').click();}")
        s.page.wait_for_timeout(300)
        saved = s.config()['preferences'].get('audioMuteShortcut')
        check('A2 UI save persists the rebind', saved == 'Ctrl+Alt+Shift+Y', saved)
        s.page.evaluate("()=>{const i=document.querySelector('#dt-audio-mute-shortcut'); i.value='Alt+Shift+T'; i.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#dt-audio-mute-shortcut-save').click();}")
        s.page.wait_for_timeout(300)
        kept = s.config()['preferences'].get('audioMuteShortcut')
        check('A2 UI refuses a mute shortcut identical to the settings shortcut', kept == 'Ctrl+Alt+Shift+Y', kept)
        s.page.evaluate("()=>{const i=document.querySelector('#dt-audio-mute-shortcut'); i.value='Ctrl+Shift+P'; i.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('#dt-audio-mute-shortcut-save').click();}")
        s.page.wait_for_timeout(300)
        kept2 = s.config()['preferences'].get('audioMuteShortcut')
        check('A2 UI refuses a mute shortcut identical to the palette shortcut', kept2 == 'Ctrl+Alt+Shift+Y', kept2)
    except Exception as e: check('A2 settings-UI did not complete', False, repr(e)[:140])
    finally: s.close()

print('\n%d/%d passed' % (sum(c for _, c in results), len(results)))
with open('tests/shortcut_config_results.json', 'w', encoding='utf-8') as output:
    json.dump(results, output, indent=1)
sys.exit(0 if all(c for _, c in results) else 1)
