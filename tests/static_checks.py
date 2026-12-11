import re, subprocess, hashlib, sys, os
SP = 'src/dat-theme-batman.js'; BP = 'baseline/externalized-intermediate/Dat-theme-Discord-4.2.1-beta.17.txt'
RS = open(SP, 'rb').read(); RB = open(BP, 'rb').read()     # raw bytes: sizes and hashes are computed from these
S = RS.decode('utf-8'); B = RB.decode('utf-8')               # text only for pattern checks (len(S) would be CHARACTERS)
def git_bytes(spec):
    r = subprocess.run(['git', 'show', spec], capture_output=True); return r.stdout if r.returncode == 0 else None
prev = git_bytes('batman-2:src/dat-theme-batman.js')   # previous release (tag batman-2), if present
res = []
def check(n, c, d=''): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n + (('  [%s]' % (d,)) if d else ''))
check('JS syntax valid (node --check)', subprocess.run(['node', '--check', 'src/dat-theme-batman.js']).returncode == 0)
check('Externalized intermediate hash matches baseline/SHA256SUMS and the owner-supplied value', hashlib.sha256(RB).hexdigest() == 'e7fde5613e9cf3d2056ddb1f48517eec8853d759f7e8cf5d3f9330e3a085a55c' and 'e7fde5613e9cf3d2056ddb1f48517eec8853d759f7e8cf5d3f9330e3a085a55c  externalized-intermediate' in open('baseline/SHA256SUMS', encoding='utf-8').read())
check('Intermediate byte-identical to the originally imported blob (history not rewritten)', subprocess.run(['git', 'hash-object', BP], capture_output=True, text=True, encoding='utf-8').stdout.strip() == subprocess.run(['git', 'rev-parse', 'afc6dde:baseline/dat-theme-4.2.1-beta.17.js'], capture_output=True, text=True, encoding='utf-8').stdout.strip())
prov = open('baseline/PROVENANCE.md', encoding='utf-8').read()
check('PROVENANCE names both files, sizes and hashes; says original is absent/unverified', all(x in prov for x in ('1,028,440', '5283b2ea7386608e7ab50b1e39434a42fcb6232e5d46ed4d19f81cac3bcf29f2', '340,786', 'e7fde5613e9c')) and 'NOT preserved' in prov)
check('No image data URIs other than the 2 original SVG fallbacks', len(re.findall(r"data:image/(?!svg\+xml)", S)) == 0 and S.count("'data:image/svg+xml,'") == 2)
check('No long base64 payloads (>=200 chars)', not re.search(r"[A-Za-z0-9+/=]{200,}", S))
check('No removed-embedded-JPEG decoder references (no atob for images)', S.count('atob(') == 1 and 'base64url' in S[S.index('atob(')-300:S.index('atob(')+50])
PIN = 'https://raw.githubusercontent.com/vk56de2019tt-create/discord-bg/d4d028b5f04e0ca1b3c7f6ef30c8772ee18e6ffc/batman-moon.webp'
check('Exactly one Batman URL constant, and it is the commit-pinned URL (no mutable main)', len(re.findall(r"const BATMAN_WALLPAPER_URL\s*=", S)) == 1 and ("BATMAN_WALLPAPER_URL = '" + PIN + "'") in S and S.count('batman-moon.webp') == 2 and 'discord-bg/main/batman' not in S)
check('Git blob SHA documented next to the constant', '1c4d6d2b86a42c2b9975e2a9af963643321b58ea' in S)
check('Exactly five hosted URL constants: pinned Batman, legacy light desktop.jpeg, bat signal, joker, alfred', len(re.findall(r"'https://raw\.githubusercontent\.com[^']*'", S)) == 5 and all(x in S for x in (
    "const BATMAN_WALLPAPER_URL = 'https://raw.githubusercontent.com/vk56de2019tt-create/discord-bg/d4d028b5f04e0ca1b3c7f6ef30c8772ee18e6ffc/batman-moon.webp'",
    "const LEGACY_LIGHT_WALLPAPER_URL = 'https://raw.githubusercontent.com/vk56de2019tt-create/discord-bg/main/desktop.jpeg'",
    "const BAT_SIGNAL_URL = 'https://raw.githubusercontent.com/vk56de2019tt-create/discord-bg/main/bat-signal-flash-16x9.svg'",
    "const JOKER_WALLPAPER_URL = 'https://raw.githubusercontent.com/vk56de2019tt-create/batman-theme/main/assets/joker-gotham-cinematic.webp'",
    "const ALFRED_PORTRAIT_URL = 'https://raw.githubusercontent.com/vk56de2019tt-create/batman-theme/main/assets/alfred-pennyworth-comic-portrait.webp'")), len(re.findall(r"'https://raw\.githubusercontent\.com[^']*'", S)))
check('Legacy URL identical to the baseline URL', "https://raw.githubusercontent.com/vk56de2019tt-create/discord-bg/main/desktop.jpeg" in B)
check('Old constants/helpers removed (no dangling references)', all(x not in S for x in ('DAT_THEME_WALLPAPER_URL', 'BATMAN_DEFAULT_WALLPAPER_URL', 'profileUsesHostedDefaultWallpaper')))
check('Selection function present and used by loader and dedup key', S.count('getDefaultWallpaperSource(') >= 3)
check('Latch release only when a load is in flight', 'const loadWasInFlight =' in S and 'if (loadWasInFlight) currentWallpaperChoice = null;' in S)
check('About panel version is dynamic (VERSION) - no hard-coded beta.17 text in UI template', 'Batman Theme ${VERSION} (Batman Edition' in S and 'Batman Theme 4.2.1-beta.17 (desktop preview)' not in S)
check('Both SVG fallbacks still present', 'DARK_SWIRL_DATA_URL' in S and 'SWIRL_DATA_URL' in S and "rawImage = bgUrl || (activeProfile.mode === 'dark' ? DARK_SWIRL_DATA_URL : SWIRL_DATA_URL)" in S)
check('Fixed gold text outline unchanged (#C9A400, 0.2px)', "TEXT_OUTLINE_COLOR = '#C9A400'" in S and "TEXT_OUTLINE_WIDTH = '0.2px'" in S)
def preset_block(src, pid):
    m = re.search(r"    '%s': \{.*?\n    \}" % re.escape(pid), src, re.S); return m.group(0) if m else None
# The batman.4 contrast audit intentionally changed only these measured fields.
# Restoring their old values must reproduce the original beta.17 preset exactly,
# so this continues to guard every unrelated preset field against drift.
CONTRAST_ADJUSTED_FIELDS = {
    'builtin:porcelain-gold': {'selection': ('#9bb8e6', '#c5d6f1')},
    'builtin:midnight': {'selection': ('#384b66', '#2e3f56')},
    'builtin:minimal': {'textSubtle': ('#646c78', '#5a6270'), 'selection': ('#a3b3c8', '#dbe4f0')},
    'builtin:clarity': {'textSubtle': ('#526b8d', '#4a6182'), 'selection': ('#8fb0de', '#cddcef')},
}
for pid, fields in CONTRAST_ADJUSTED_FIELDS.items():
    current = preset_block(S, pid); original = preset_block(B, pid)
    restored = current
    values_ok = bool(current and original)
    for field, (old_value, new_value) in fields.items():
        old_token = "%s: '%s'" % (field, old_value); new_token = "%s: '%s'" % (field, new_value)
        values_ok = values_ok and old_token in original and new_token in current
        if current: restored = restored.replace(new_token, old_token)
    check('Existing preset differs from baseline only by measured contrast fields: ' + pid,
          values_ok and restored.rstrip(',') == original.rstrip(','), (current, original))
check('Batman preset present and dark', "'builtin:batman'" in S and "name: 'Batman', mode: 'dark'" in S)
ver = set(re.findall(r"4\.2\.1-beta\.17\.batman\.\d+", S)); hdr = re.search(r"@version (\S+)", S).group(1); const = re.search(r"const VERSION = '([^']+)'", S).group(1)
check('Version metadata consistent (header == VERSION == 4.2.1-beta.17.batman.N)', hdr == const and re.fullmatch(r'4\.2\.1-beta\.17\.batman\.\d+', hdr) and ver == {hdr}, (hdr, const, sorted(ver)))
check('Header identifies unofficial derivative', 'Unofficial Batman Edition derivative' in S)
for pat, name in ((r'setInterval\(', 'no setInterval'), (r"addEventListener\('scroll'", 'no scroll listeners')):
    check('No NEW ' + name, len(re.findall(pat, S)) <= len(re.findall(pat, B)), (len(re.findall(pat, S)), len(re.findall(pat, B))))
check('MutationObserver count unchanged', S.count('new MutationObserver') == B.count('new MutationObserver'), (S.count('new MutationObserver'), B.count('new MutationObserver')))
check('requestAnimationFrame count unchanged', S.count('requestAnimationFrame') == B.count('requestAnimationFrame'))
check('createObjectURL/revokeObjectURL counts unchanged (custom-wallpaper pipeline intact)', S.count('createObjectURL') == B.count('createObjectURL') and S.count('revokeObjectURL') == B.count('revokeObjectURL'))
check('Custom-wallpaper validation intact (validateWallpaperUrl occurrences unchanged)', S.count('validateWallpaperUrl') == B.count('validateWallpaperUrl'))
check('No parallax added; @keyframes count unchanged', S.lower().count('parallax') == B.lower().count('parallax') and S.count('@keyframes') == B.count('@keyframes'))
# ---- cancellation wiring (this pass) ----
dis = S[S.index('const loadWasInFlight ='):]; dis = dis[:dis.index('paintBg();')]
check('Disable path uses both real cancel helpers; plain increments only when a helper had nothing to cancel', 'if (!cancelCurrentWallpaperLoad(false)) externalWallpaperAttempt++;' in dis and 'if (!cancelDefaultWallpaperLoad()) { wallpaperAttempt++; clearWallpaperTimer(); }' in dis and dis.count('externalWallpaperAttempt++') == 1 and dis.count('wallpaperAttempt++') == 1, dis[:60])
cdl = S[S.index('function cancelDefaultWallpaperLoad()'):]; cdl = cdl[:cdl.index('function finishWallpaper(')]
check('Default cancel invalidates the attempt BEFORE detaching/clearing the image', cdl.index('wallpaperAttempt++;') < cdl.index('releaseDefaultImage();'), None)
rdi = S[S.index('function releaseDefaultImage()'):]; rdi = rdi[:rdi.index('// Stops the hosted default')]
check('Release detaches load/error handlers, clears src and drops the reference', 'activeDefaultImage = null;' in rdi and 'image.onload = null; image.onerror = null; image.src = \'\';' in rdi)
check('Hosted loader registers its image as the active one; finishWallpaper releases the reference', 'activeDefaultImage = image;' in S and 'activeDefaultImage = null; // this attempt is finished' in S)
cc = S[S.index('function cancelCurrentWallpaperLoad('):]; cc = cc[:cc.index('// Which wallpaper a profile')]
check('Existing custom cancel increments the attempt BEFORE aborting the request', cc.index('externalWallpaperAttempt++;') < cc.index('.abort()'))

# ---- complete default-wallpaper cancellation coverage (this pass) ----
spw = S[S.index('function setProfileWallpaper('):]; spw = spw[:spw.index('\n  function ', 10)]
blk = spw[spw.index('if (hasRequestedUrl && !normalized) {'):spw.index('// The de-duplication key')]
check('Blocked-URL branch cancels the custom load AND the default load, before touching state', 'cancelCurrentWallpaperLoad(false);' in blk and blk.count('cancelDefaultWallpaperLoad();') == 1 and blk.index('cancelDefaultWallpaperLoad();') < blk.index("lastWallpaperLoadMethod = 'blocked-policy'"))
check('Blocked-URL branch still preserves bgUrl/URL: no bgUrl assignment, no paintBg, no loadWallpaper call', 'bgUrl' not in blk and 'paintBg()' not in blk and 'loadWallpaper()' not in blk and 'return false;' in blk)
main = spw[spw.index('// The de-duplication key'):]
check('Profile-change path cancels the default load before invalidating/starting a replacement', main.index('cancelDefaultWallpaperLoad();') < main.index('externalWallpaperAttempt++;') and main.index('cancelCurrentWallpaperLoad(false);') < main.index('cancelDefaultWallpaperLoad();') < main.index('loadWallpaper();'))
check('setProfileWallpaper calls cancelDefaultWallpaperLoad exactly twice (blocked branch + choice change)', spw.count('cancelDefaultWallpaperLoad()') == 2)
ph = S[S.index('function onPageHide()'):]; ph = ph[:ph.index('function onVisibilityChange(')]
check('onPageHide uses the existing cancelDefaultWallpaperLoad helper (once)', ph.count('cancelDefaultWallpaperLoad();') == 1 and ph.index('cancelCurrentWallpaperLoad(false);') < ph.index('cancelDefaultWallpaperLoad();') < ph.index('currentWallpaperChoice = null;'))
td = S[S.index("registerTeardown('wallpaper-manager'"):]; td = td[:td.index('  });')]
check("'wallpaper-manager' teardown uses the existing cancelDefaultWallpaperLoad helper (once), before clearing caches", td.count('cancelDefaultWallpaperLoad();') == 1 and td.index('cancelDefaultWallpaperLoad();') < td.index('decodedWallpaperCache.forEach'))
check('Exactly one cancelDefaultWallpaperLoad implementation (no second cancellation path)', S.count('function cancelDefaultWallpaperLoad(') == 1 and S.count('function releaseDefaultImage(') == 1)
check('Total cancelDefaultWallpaperLoad call sites = 5 (disable, blocked, profile change, pagehide, teardown)', S.count('cancelDefaultWallpaperLoad()') - S.count('function cancelDefaultWallpaperLoad()') == 5, S.count('cancelDefaultWallpaperLoad()'))
prevc = git_bytes('batman-2-lifecycle-cancel:src/dat-theme-batman.js')
if prevc is not None:
    P_ = prevc.decode('utf-8')
    def fn2(src, name): i = src.index('\n  function %s(' % name); return src[i:src.index('\n  function ', i + 10)]
    for nm in ('cancelDefaultWallpaperLoad', 'releaseDefaultImage', 'finishWallpaper', 'useWallpaperResource', 'loadWallpaper', 'cancelCurrentWallpaperLoad', 'setThemeEnabled', 'validateWallpaperUrl', 'getDefaultWallpaperSource', 'requestWallpaperBlob'):
        check('Unchanged vs batman-2-lifecycle-cancel: ' + nm, fn2(S, nm) == fn2(P_, nm))
    dd = [l for l in __import__('difflib').unified_diff(P_.split('\n'), S.split('\n'), lineterm='', n=0) if l[:1] in '+-' and l[:3] not in ('+++', '---')]
    check('Source diff vs batman-2-lifecycle-cancel is additions only (8 lines: 4 calls + 4 comment lines)', len(dd) == 8 and all(l[0] == '+' for l in dd), len(dd))

# ---- everything that must be preserved is byte-identical to the previous release (tag batman-2) ----
if prev is not None:
    T = prev.decode('utf-8')
    def between(src, a, b): i = src.index(a); return src[i:src.index(b, i + len(a))]
    def fn(src, name, indent='  '): i = src.index('\n%sfunction %s(' % (indent, name)); return src[i:src.index('\n%sfunction ' % indent, i + 10)]
    BLK_BLOCK = ("      // The previous wallpaper stays visible, so a pending default (Batman/legacy) request must not\n"
                 "      // be allowed to replace it later: really cancel it, not just make its callbacks stale.\n"
                 "      cancelDefaultWallpaperLoad();\n")
    PRF_BLOCK = ("    // A different wallpaper choice supersedes any pending default (hosted) request or decode.\n"
                 "    // Invalidates the attempt first, then detaches and releases the image.\n"
                 "    cancelDefaultWallpaperLoad();\n")
    regions = {
        'Batman preset + palette': lambda x: re.search(r"    'builtin:batman': \{.*?\n    \}", x, re.S).group(0),
        'pinned Batman URL + blob SHA + legacy URL constants': lambda x: between(x, '  // Batman Edition wallpaper, hosted', "  const BATMAN_PRESET_ID = 'builtin:batman';"),
        'getDefaultWallpaperSource': lambda x: fn(x, 'getDefaultWallpaperSource'),
        'fixed gold text outline': lambda x: between(x, '  const TEXT_OUTLINE_COLOR', '  // Batman Edition wallpaper, hosted'),
        'SVG fallbacks': lambda x: between(x, '  const SWIRL_SVG', '  const DARK_SWIRL_DATA_URL'),
        'About panel template line': lambda x: [l for l in x.split('\n') if 'About and recovery' in l][0],
        'VERSION constant': lambda x: re.search(r"const VERSION = '[^']+';", x).group(0),
        'wallpaper URL validation (validateWallpaperUrl)': lambda x: fn(x, 'validateWallpaperUrl'),
        'host blocklist': lambda x: between(x, 'function isBlockedDesktopWallpaperHostname(', '\nfunction ', ),
        'desktop HTTPS adapter (createBetterDiscordHttpRequest)': lambda x: between(x, 'function createBetterDiscordHttpRequest(', 'function createDesktopHttpRequest('),
        'requestWallpaperBlob (redirect/MIME/size policy)': lambda x: fn(x, 'requestWallpaperBlob'),
        'cancelCurrentWallpaperLoad': lambda x: fn(x, 'cancelCurrentWallpaperLoad'),
        'setProfileWallpaper and the custom loader (minus the two intentional cancelDefaultWallpaperLoad blocks)': lambda x: fn(x, 'setProfileWallpaper').replace(BLK_BLOCK, '').replace(PRF_BLOCK, ''),
        'profile normalization': lambda x: fn(x, 'normalizeUserProfile'),
        'config migration': lambda x: fn(x, 'migrateConfigData'),
        'safe mode entry': lambda x: fn(x, 'enterSafeMode'),
    }
    for name, f in regions.items():
        try: same = f(S) == f(T)
        except Exception as e: same = False; name += ' (region not found: %r)' % (e,)
        check('Unchanged vs batman-2: ' + name, same)
    d = [l for l in __import__('difflib').unified_diff(T.split('\n'), S.split('\n'), lineterm='', n=0) if l[:1] in '+-' and l[:3] not in ('+++', '---')]
    check('Total source change vs batman-2 stays small (surgical)', len(d) <= 80, '%d changed lines' % len(d))
plan = open('docs/batmanplan.txt', 'rb').read(); plan0 = git_bytes('afc6dde:docs/batmanplan.txt')
check('docs/batmanplan.txt: original plan text preserved verbatim as a prefix; status note appended', plan0 is not None and plan.startswith(plan0) and 'STATUS NOTE' in plan[len(plan0):].decode('utf-8') and 'original-baseline preservation criterion remains UNMET' in plan.decode('utf-8'))
check('PROVENANCE: reference is hash-verified by project convention, not claimed inherently read-only; chmod 444 explained', 'by project convention' in prov and 'chmod 444' in prov and 'does not store a normal read-only' in prov and '**Yes**, read-only' not in prov)

# ---- Batman feature release: locked windows, transition effects, sounds, Alfred notices ----
check('Time-locked windows are exactly Catwoman 00:00-01:00 and Joker 02:00-03:00', "{ id: 'catwoman', profileId: 'builtin:catwoman', start: '00:00', end: '01:00'" in S and "{ id: 'joker', profileId: 'builtin:joker', start: '02:00', end: '03:00'" in S)
check('Locked presets exist and are flagged timeLocked', "'builtin:catwoman': {" in S and "'builtin:joker': {" in S and S.count('timeLocked: true') == 2)
check('Locked presets are hidden from the pickers and cannot be pinned', "option.profile.timeLocked" in S and "profile.timeLocked" in S and 'candidateProfile.timeLocked' in S)
check('Appearance controller honours the lock and schedules its boundaries', 'findActiveLockedWindow' in S and 'nextLockedWindowBoundary' in S and 'appearanceState.lockedWindow' in S and "appearanceState.selectedMode !== 'scheduled'" not in S)
check('Lock overrides manual, system, scheduled and per-context profiles', 'appearanceState.lockedWindow ? globalProfile : resolveContextProfile' in S and "'Time-locked: ' + activeLocked.window.label" in S)
check('Bat-signal and cape effects exist and respect reduced motion', 'function triggerBatSignal()' in S and 'function runCapeSweep()' in S and 'prefers-reduced-motion: reduce' in S and "mixBlendMode = 'screen'" in S)
check('Web Audio placeholder sounds exist and no audio bytes are embedded', 'function playThemeSound(' in S and 'createOscillator' in S and 'data:audio' not in S)
check('Alfred notices are used for this plugin only', 'function showAlfredToast(' in S and "id = 'dat-alfred-toasts'" in S and 'api.UI.showToast' in S and 'fallbackToast' in S)
check('Alfred portrait is hosted, not embedded', 'alfred-pennyworth-comic-portrait.webp' in S)
check('Time-locked assets are hosted from the Batman Theme repository assets folder', 'vk56de2019tt-create/batman-theme/main/assets/joker-gotham-cinematic.webp' in S and 'vk56de2019tt-create/batman-theme/main/assets/alfred-pennyworth-comic-portrait.webp' in S)
check('Catwoman is palette-only: its preset has no wallpaper URL and no Catwoman artwork constant', "'builtin:catwoman'" in S and 'catwoman-gotham-cinematic' not in S and "wallpaper: { url: '', brightness: 1, saturation: 1, blur: 0, dim: 0.16, positionX: 50, positionY: 45, scale: 'cover' }" in S)
check('New preferences are defaulted, validated and persisted', all(x in S for x in ("effectsEnabled: true", "audioMuted: false", "audioVolume: 0.4", "alfredNotifications: true")) and "'effectsEnabled', 'audioMuted', 'audioVolume', 'alfredNotifications'" in S)
check('Mute shortcut is registered and removed with the runtime listeners', S.count("addEventListener('keydown', onThemeAudioMuteToggle, true)") == 1 and S.count("removeEventListener('keydown', onThemeAudioMuteToggle, true)") == 1)
check('Effects and Alfred notices are cleaned up on teardown', "registerTeardown('batman-effects', teardownBatmanEffects);" in S and 'function teardownBatmanEffects()' in S)
check('Settings expose the locked modes, previews, volume, mute, effects and Alfred toggles', all(x in S for x in ('id="dt-locked-status"', 'id="dt-preview-catwoman"', 'id="dt-preview-joker"', 'id="dt-effects-enabled"', 'id="dt-audio-muted"', 'id="dt-audio-volume"', 'id="dt-alfred-notifications"')))
check('Plugin is presented as Batman Theme', "@name Batman Theme" in S and 'Batman Theme Settings' in S and 'Welcome to Batman Theme' in S)
# ---- sizes: UTF-8 BYTE lengths, cross-checked against the filesystem and the recorded values ----
check('Reported sizes are UTF-8 byte lengths and equal the on-disk sizes (not character counts)', len(RB) == os.path.getsize(BP) and len(RS) == os.path.getsize(SP) and len(RS) != len(S) and len(RB) != len(B), (len(RB), os.path.getsize(BP), len(RS), os.path.getsize(SP)))
check('Externalized intermediate is 340,786 bytes (SHA-256 verified above)', len(RB) == 340786, len(RB))
if prev is not None: check('Previous release (tag batman-2) is 344,145 bytes', len(prev) == 344145, len(prev))
print('size  externalized intermediate: %d bytes (%d characters)' % (len(RB), len(B)))
print('size  Batman plugin (current):   %d bytes (%d characters)   delta vs intermediate: %+d bytes' % (len(RS), len(S), len(RS) - len(RB)))
print('sha256 Batman plugin (current):  %s' % hashlib.sha256(RS).hexdigest())
if prev is not None: print('size  previous release batman-2: %d bytes; sha256 %s' % (len(prev), hashlib.sha256(prev).hexdigest()))
sys.exit(0 if all(c for _, c in res) else 1)
