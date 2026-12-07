import re, subprocess, hashlib, sys
S = open('src/dat-theme-batman.js').read(); B = open('baseline/dat-theme-4.2.1-beta.17.js').read()
res = []
def check(n, c, d=''): res.append((n, bool(c))); print(('PASS ' if c else 'FAIL ') + n + (('  [%s]' % (d,)) if d else ''))
check('JS syntax valid (node --check)', subprocess.run(['node', '--check', 'src/dat-theme-batman.js']).returncode == 0)
check('Baseline file hash recorded in baseline/SHA256SUMS matches', hashlib.sha256(B.encode()).hexdigest() in open('baseline/SHA256SUMS').read())
check('Baseline file unchanged vs git HEAD~', subprocess.run(['git', 'diff', '--quiet', 'afc6dde', '--', 'baseline']).returncode == 0)
check('No image data URIs other than the 2 original SVG fallbacks', len(re.findall(r"data:image/(?!svg\+xml)", S)) == 0 and S.count("'data:image/svg+xml,'") == 2)
check('No long base64 payloads (>=200 chars)', not re.search(r"[A-Za-z0-9+/=]{200,}", S))
check('No removed-embedded-JPEG decoder references (no atob for images)', S.count('atob(') == 1 and 'base64url' in S[S.index('atob(')-300:S.index('atob(')+50])
check('Exactly one Batman asset URL constant', len(re.findall(r"BATMAN_DEFAULT_WALLPAPER_URL\s*=", S)) == 1 and S.count('batman-moon.webp') == 2 and len(re.findall(r"'https://raw\.githubusercontent\.com[^']*'", S)) == 1)
check('Asset URL is short HTTPS, no query/credentials', re.search(r"BATMAN_DEFAULT_WALLPAPER_URL = '(https://raw\.githubusercontent\.com/vk56de2019tt-create/discord-bg/main/batman-moon\.webp)'", S) is not None)
check('Old desktop.jpeg constant fully removed', 'DAT_THEME_WALLPAPER_URL' not in S and 'desktop.jpeg' not in S)
check('Both SVG fallbacks still present', 'DARK_SWIRL_DATA_URL' in S and 'SWIRL_DATA_URL' in S and "rawImage = bgUrl || (activeProfile.mode === 'dark' ? DARK_SWIRL_DATA_URL : SWIRL_DATA_URL)" in S)
check('Fixed gold text outline unchanged (#C9A400, 0.2px)', "TEXT_OUTLINE_COLOR = '#C9A400'" in S and "TEXT_OUTLINE_WIDTH = '0.2px'" in S)
def preset_block(src, pid):
    m = re.search(r"    '%s': \{.*?\n    \}" % re.escape(pid), src, re.S); return m.group(0) if m else None
for pid in ('builtin:porcelain-gold', 'builtin:midnight', 'builtin:minimal', 'builtin:clarity'):
    check('Existing preset byte-identical to baseline: ' + pid, preset_block(S, pid) is not None and preset_block(S, pid).rstrip(',') == preset_block(B, pid).rstrip(','))
check('Batman preset present and dark', "'builtin:batman'" in S and "name: 'Batman', mode: 'dark'" in S)
ver = set(re.findall(r"4\.2\.1-beta\.17\.batman\.1", S)); hdr = re.search(r"@version (\S+)", S).group(1); const = re.search(r"const VERSION = '([^']+)'", S).group(1)
check('Version metadata consistent (header == VERSION == 4.2.1-beta.17.batman.1)', hdr == const == '4.2.1-beta.17.batman.1', (hdr, const))
check('Header identifies unofficial derivative', 'BATMAN EDITION: unofficial derivative' in S)
for pat, name in ((r'setInterval\(', 'no setInterval'), (r"addEventListener\('scroll'", 'no scroll listeners')):
    check('No NEW ' + name, len(re.findall(pat, S)) <= len(re.findall(pat, B)), (len(re.findall(pat, S)), len(re.findall(pat, B))))
check('MutationObserver count unchanged', S.count('new MutationObserver') == B.count('new MutationObserver'), (S.count('new MutationObserver'), B.count('new MutationObserver')))
check('requestAnimationFrame count unchanged', S.count('requestAnimationFrame') == B.count('requestAnimationFrame'))
check('createObjectURL/revokeObjectURL counts unchanged (custom-wallpaper pipeline intact)', S.count('createObjectURL') == B.count('createObjectURL') and S.count('revokeObjectURL') == B.count('revokeObjectURL'))
check('Custom-wallpaper validation intact (validateWallpaperUrl occurrences unchanged)', S.count('validateWallpaperUrl') == B.count('validateWallpaperUrl'))
check('No parallax added; @keyframes count unchanged', S.lower().count('parallax') == B.lower().count('parallax') and S.count('@keyframes') == B.count('@keyframes'))
print('size baseline=%d bytes, batman=%d bytes, delta=%+d' % (len(B), len(S), len(S) - len(B)))
sys.exit(0 if all(c for _, c in res) else 1)
