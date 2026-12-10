"""Stamp the real SHA-256 and byte size of the shipped plugin into the release notes.

The release notes quote the plugin's hash and size. Those two numbers are
meaningless if they are typed by hand: they drift the moment the source
changes. This script writes the actual values into the notes so the recorded
hash is always the hash of the file that is being released.

Run it after every source change and before committing:
    python3 tools/stamp_release.py
"""
import hashlib
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)

SRC = 'src/dat-theme-batman.js'
REL = 'release/dat-theme-batman.plugin.js'
NOTES = 'release/BATMAN_RELEASE_NOTES_AND_VERIFICATION.txt'

src_bytes = open(SRC, 'rb').read()
rel_bytes = open(REL, 'rb').read()

if src_bytes != rel_bytes:
    print('FAIL: %s and %s are not byte-identical. Copy src over release first.' % (SRC, REL))
    sys.exit(1)
if b'\r' in src_bytes:
    print('FAIL: %s contains CR bytes; the release must be LF-only.' % SRC)
    sys.exit(1)

sha = hashlib.sha256(src_bytes).hexdigest()
size = len(src_bytes)

notes = open(NOTES, encoding='utf-8').read()
original = notes

# Accept either a first-time placeholder or an already-stamped value, so the
# script is idempotent across the many commits in this release.
notes = re.sub(r'^SHA-256\s+:\s+(?:__SHA256__|[0-9a-f]{64})\s*$', 'SHA-256      : ' + sha, notes, flags=re.M)
notes = re.sub(r'^Size\s+:\s+(?:__SIZE__|[0-9,]+)\s+bytes\s*$', 'Size         : %s bytes' % format(size, ','), notes, flags=re.M)

if '__SHA256__' in notes or '__SIZE__' in notes:
    print('FAIL: the release notes still contain a placeholder. Update tools/stamp_release.py.')
    sys.exit(1)

if notes != original:
    open(NOTES, 'w', encoding='utf-8', newline='\n').write(notes)
    print('stamped %s' % NOTES)

print('sha256 %s' % sha)
print('size   %s bytes' % format(size, ','))
