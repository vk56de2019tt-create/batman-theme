# Source provenance (corrects the first release notes)

There are TWO distinct beta.17 files. The Batman Edition derives from the second one.

| | Original beta.17 | Externalized intermediate |
|---|---|---|
| File name | `message.txt` | `Dat-theme-Discord-4.2.1-beta.17.txt` |
| Size | 1,028,440 bytes | 340,786 bytes |
| SHA-256 | `5283b2ea7386608e7ab50b1e39434a42fcb6232e5d46ed4d19f81cac3bcf29f2` | `e7fde5613e9cf3d2056ddb1f48517eec8853d759f7e8cf5d3f9330e3a085a55c` |
| In this repo? | **No.** Name/size/hash were supplied by the project owner; the file itself was never provided to this build, so it is NOT preserved here and its hash was NOT verified. | **Yes**, as a hash-verified immutable reference *by project convention* (see the note below); verified at import and by `tests/static_checks.py`. |
| Wallpaper | embedded JPEG | loaded from an external URL (`desktop.jpeg`) |

- The Batman Edition source was derived from the externalized intermediate, not from the 1 MB original.
- The intermediate appears to differ from the original through the wallpaper externalization. That claim is
  the project owner's; no diff against the original has been run because the original is unavailable here.
- Neither file may be edited. To preserve the original, add it as `baseline/original-beta.17/message.txt`,
  make it read-only, and confirm it hashes to the value above.
- The first release notes called the 340 KB file "your original beta.17". That was wrong.

## What "immutable" means here
Immutability is a project convention enforced by hashes, not by the filesystem. Git does not store a normal read-only
permission bit (it records only the executable bit), so a fresh clone gives writable files. `tests/static_checks.py`
enforces the convention: it checks the intermediate's SHA-256, and that its git blob is identical to the blob imported in
the baseline commit, so any edit fails the checks. Optionally, after cloning, mark it read-only locally:

    chmod 444 baseline/externalized-intermediate/*

That `chmod 444` step is a local convenience; nothing in the repository depends on it.
