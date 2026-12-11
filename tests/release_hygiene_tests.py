"""Work Item A9 - release hygiene and truthfulness checks.

These are static contract checks about the repository and the release documents.
They are deliberately separate from tests/static_checks.py (which guards the
engine and the wallpaper pipeline) so that a failure here points at the
documentation/release bookkeeping rather than at the theme engine.

Every check here was recorded as FAILING against the parent commit before the
corresponding fix; see tests/results/MUTATION_CHECKS.txt.
"""
import hashlib
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)

SP = 'src/dat-theme-batman.js'
RP = 'release/dat-theme-batman.plugin.js'
NOTES = 'release/BATMAN_RELEASE_NOTES_AND_VERIFICATION.txt'
README = 'README.md'
PLAN = 'docs/batmanplan.txt'

SRC_BYTES = open(SP, 'rb').read()
REL_BYTES = open(RP, 'rb').read()
S = SRC_BYTES.decode('utf-8')
NOTES_TXT = open(NOTES, encoding='utf-8').read()
README_TXT = open(README, encoding='utf-8').read()
PLAN_TXT = open(PLAN, encoding='utf-8').read()

res = []


def check(name, cond, detail=''):
    res.append((name, bool(cond)))
    print(('PASS ' if cond else 'FAIL ') + name + (('  [%s]' % (detail,)) if detail else ''))


def git_bytes(spec):
    r = subprocess.run(['git', 'show', spec], capture_output=True)
    return r.stdout if r.returncode == 0 else None


# ---------------------------------------------------------------- A9.1
# The release copy must be byte-identical to the source. A divergence here is
# how a release ships a file that was never tested.
check('release/dat-theme-batman.plugin.js is byte-identical to src/dat-theme-batman.js',
      SRC_BYTES == REL_BYTES,
      'src %d bytes / %s ; release %d bytes / %s' % (
          len(SRC_BYTES), hashlib.sha256(SRC_BYTES).hexdigest()[:12],
          len(REL_BYTES), hashlib.sha256(REL_BYTES).hexdigest()[:12]))

# Both files must use LF only. A CRLF rewrite changes the SHA-256 and breaks
# the hash-pinned baseline comparison in tests/static_checks.py.
check('src and release contain no CR bytes (LF only)',
      b'\r' not in SRC_BYTES and b'\r' not in REL_BYTES)

# ---------------------------------------------------------------- A9.2
# "Start fresh" must name the real default profile instead of a hard-coded
# string that can drift away from makeDefaultConfig().
default_profile_id = re.search(r"activeProfileId:\s*'([^']+)'", S).group(1)
profile_name = re.search(r"'%s':\s*\{.*?name:\s*'([^']+)'" % re.escape(default_profile_id), S, re.S).group(1)
check('Start-fresh confirmation reads the default profile name from the live profile table',
      'makeDefaultConfig().activeProfileId' in S
      and 'BUILTIN_PROFILES[defaultProfileId]' in S
      and "'The current saved configuration will be replaced with the default ' + defaultProfileName + ' profile." in S,
      profile_name)
check('Start-fresh confirmation no longer hard-codes "Porcelain Gold"',
      'replaced with the default Porcelain Gold profile' not in S)

# ---------------------------------------------------------------- A9.3
# The release notes must not claim checks that were never run. The previous
# release claimed "Purpose-built harnesses PASS" for four harnesses that do
# not exist in this repository.
claimed_harnesses = re.findall(r'Purpose-built harnesses\s+PASS \(([^)]*)\)', NOTES_TXT)
harness_names = [n.strip() for n in (claimed_harnesses[0].split(',') if claimed_harnesses else [])]
unverifiable = [n for n in harness_names if n and not os.path.exists(os.path.join('tests', n + '.py'))]
check('Release notes make no unverifiable harness claims',
      not unverifiable, 'claimed but not present: %s' % (', '.join(unverifiable) or '-'))

# Every suite the release notes list as PASS must exist in the repo and be
# wired into tests/run_all.sh.
runner = open('tests/run_all.sh', encoding='utf-8').read()
listed_suites = re.findall(r'tests/([a-z0-9_]+\.py)', NOTES_TXT)
missing_suites = [s for s in set(listed_suites)
                  if not os.path.exists(os.path.join('tests', s)) or s not in runner]
check('Every suite named in the release notes exists and is wired into tests/run_all.sh',
      not missing_suites, 'missing/unwired: %s' % (', '.join(sorted(missing_suites)) or '-'))

# ---------------------------------------------------------------- A9.4
# The loose tests/*_results.json files are write-only artifacts: no test reads
# them. Keeping stale copies in the repository is what made the release notes
# claim results that the current source does not produce.
loose = [f for f in os.listdir('tests') if f.endswith('_results.json')]
tracked = subprocess.run(['git', 'ls-files', 'tests'], capture_output=True, text=True, encoding='utf-8').stdout.split()
tracked_loose = [f for f in tracked if f.endswith('_results.json')]
check('No stale loose tests/*_results.json artifacts are tracked in git',
      not tracked_loose, 'tracked: %s' % (', '.join(tracked_loose) or '-'))

# ---------------------------------------------------------------- A9.5
# The release notes must carry the version that is actually in the plugin.
plugin_version = re.search(r"@version (\S+)", S).group(1)
notes_version = re.search(r"Version\s+:\s*(\S+)", NOTES_TXT).group(1)
check('Release notes version matches the plugin @version',
      plugin_version == notes_version, '%s vs %s' % (plugin_version, notes_version))

# The recorded SHA-256 in the release notes must match the file on disk.
noted_sha = re.findall(r'\b([0-9a-f]{64})\b', NOTES_TXT)
actual_sha = hashlib.sha256(SRC_BYTES).hexdigest()
check('Release notes record the SHA-256 of the shipped plugin file',
      actual_sha in noted_sha, 'actual %s ; recorded %s' % (actual_sha[:16], noted_sha[:1]))

# The recorded byte size must match the file on disk.
noted_size = re.search(r'^Size\s+:\s*([\d,]+) bytes\s*$', NOTES_TXT, re.M)
check('Release notes record the byte size of the shipped plugin file',
      noted_size is not None and int(noted_size.group(1).replace(',', '')) == len(SRC_BYTES),
      'noted %s ; actual %d' % (noted_size.group(1) if noted_size else '-', len(SRC_BYTES)))

# ---------------------------------------------------------------- A9.6
# README must not advertise a shortcut the plugin does not implement, and the
# "known gap" section must be honest about the state of the artwork.
check('README documents the configurable mute shortcut instead of a hard-coded one',
      'audioMuteShortcut' in README_TXT or 'mute shortcut' in README_TXT.lower(),
      '')
# Ctrl+Shift+M may still be mentioned, but only as the default of a shortcut
# the user can rebind - never as a fixed binding.
check('README presents Ctrl+Shift+M as a rebindable default, not a fixed binding',
      'Ctrl+Shift+M' not in README_TXT
      or ('reassignable' in README_TXT.lower() and 'configurable mute shortcut' in README_TXT.lower()))

# ---------------------------------------------------------------- A9.7
# The plan document must keep the original text verbatim as a prefix; the
# status note is appended, never edited into the plan.
plan0 = git_bytes('afc6dde:docs/batmanplan.txt')
check('docs/batmanplan.txt keeps the original plan text verbatim as a prefix',
      plan0 is not None and PLAN_TXT.startswith(plan0.decode('utf-8')))

# ---------------------------------------------------------------- A9.8
# .gitattributes must pin the line endings, otherwise a Windows checkout
# rewrites the plugin to CRLF and changes its SHA-256.
ga = open('.gitattributes', encoding='utf-8').read() if os.path.exists('.gitattributes') else ''
check('.gitattributes pins LF for the plugin and excludes the hash-pinned baseline',
      '*.js text eol=lf' in ga and 'baseline/externalized-intermediate/*.txt -text' in ga)

# ---------------------------------------------------------------- A9.9
# Runtime check: the confirmation the user actually sees must name the default
# profile that makeDefaultConfig() selects. This drives the real settings UI.
def runtime_start_fresh_message():
    sys.path.insert(0, 'tests')
    from live_harness import Session, run, KEY
    from playwright.sync_api import sync_playwright
    cfg = run(SP, {})['config']
    cfg['preferences']['setupComplete'] = True
    # The "Discard saved configuration and start fresh" button lives in the
    # recovery panel, which is only shown when a recovery copy exists.
    seed = {KEY: {'dat-theme-config': json.dumps(cfg),
                  'dat-theme-config-pre-load-repair': json.dumps(cfg)}}
    with sync_playwright() as p:
        s = Session(p, SP, seed=seed)
        try:
            s.start_plugin()
            s.open_settings()
            s.page.wait_for_timeout(300)
            s.page.click('#dt-discard-config')
            s.page.wait_for_timeout(400)
            return s.page.inner_text('#dt-action-dialog .dt-action-card p')
        finally:
            s.close()


try:
    import json
    message = runtime_start_fresh_message()
    check('Start-fresh dialog names the default profile at runtime',
          ('default ' + profile_name + ' profile') in message, message[:120])
except Exception as exc:  # a browser failure must not be silently swallowed
    check('Start-fresh dialog names the default profile at runtime', False, repr(exc)[:140])

print('\n%d/%d passed' % (sum(c for _, c in res), len(res)))
sys.exit(0 if all(c for _, c in res) else 1)
