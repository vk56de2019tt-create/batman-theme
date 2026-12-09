Batman Theme - asset manifest
=============================

The plugin never embeds image bytes. Every wallpaper, overlay and portrait is loaded over
HTTPS from the separate `vk56de2019tt-create/discord-bg` repository, so the images can be
replaced without shipping a new plugin build.

REQUIRED FILES (current location: repository `vk56de2019tt-create/discord-bg`, branch `main`)
----------------------------------------------------------------------------------------------
| File in discord-bg                         | Used by                                       | Status on 2026-12-08 |
|--------------------------------------------|-----------------------------------------------|----------------------|
| batman-moon.webp                           | default wallpaper (Batman preset and clones)   | present (11,644 B)  |
| bat-signal-flash-16x9.svg                  | bat-signal transition overlay                  | present (4,261 B)   |
| desktop.jpeg                               | legacy light wallpaper                         | present (510,848 B) |
| phone.jpeg                                 | legacy mobile wallpaper                        | present (276,464 B) |
| joker-gotham-cinematic.webp                | Joker window wallpaper (02:00-03:00)           | MISSING (404)       |
| catwoman-gotham-cinematic.webp             | Catwoman window wallpaper (00:00-01:00)        | MISSING (404)       |
| alfred-pennyworth-comic-portrait.webp      | portrait in Alfred-style notices               | MISSING (404)       |

HOW THE PLUGIN REFERENCES THEM
------------------------------
`src/dat-theme-batman.js`, near the top of the file:

    const BATMAN_WALLPAPER_URL   = '.../discord-bg/d4d028b5f04e0ca1b3c7f6ef30c8772ee18e6ffc/batman-moon.webp';
    const LEGACY_LIGHT_WALLPAPER_URL = '.../discord-bg/main/desktop.jpeg';
    const BAT_SIGNAL_URL         = '.../discord-bg/main/bat-signal-flash-16x9.svg';
    const JOKER_WALLPAPER_URL    = '.../discord-bg/main/joker-gotham-cinematic.webp';
    const CATWOMAN_WALLPAPER_URL = '.../discord-bg/main/catwoman-gotham-cinematic.webp';
    const ALFRED_PORTRAIT_URL    = '.../discord-bg/main/alfred-pennyworth-comic-portrait.webp';

The Batman wallpaper is pinned to a full commit SHA so the displayed image cannot change
without a plugin update. The other five use the `main` branch, so pushing the missing files
makes them work immediately with no plugin update.

WHAT HAPPENS WHILE A FILE IS MISSING
------------------------------------
* Missing Joker/Catwoman wallpaper: the request fails, the wallpaper loader keeps the previous
  image in place and the theme itself (palette, lock, effects, sound) still works.
* Missing Alfred portrait: the `<img>` element fires `error` and hides itself; the Alfred
  notice card still appears with its title, message and dismiss button.
* No crash, no console error spam, no broken layout.

HOW TO PUBLISH THE MISSING FILES
---------------------------------
1. Put the three files in a local clone of `discord-bg` at the repository root, keeping the
   exact names above.
2. Commit and push to `main`:

       git add joker-gotham-cinematic.webp catwoman-gotham-cinematic.webp alfred-pennyworth-comic-portrait.webp
       git commit -m "assets: add Joker, Catwoman and Alfred artwork"
       git push origin main

3. Verify (all three must answer 200):

       curl -I https://raw.githubusercontent.com/vk56de2019tt-create/discord-bg/main/joker-gotham-cinematic.webp
       curl -I https://raw.githubusercontent.com/vk56de2019tt-create/discord-bg/main/catwoman-gotham-cinematic.webp
       curl -I https://raw.githubusercontent.com/vk56de2019tt-create/discord-bg/main/alfred-pennyworth-comic-portrait.webp

IMAGE REQUIREMENTS ENFORCED BY THE LOADER
------------------------------------------
* HTTPS only, public hostnames only (no IP literals, no local/reserved names, no nonstandard
  ports), up to three individually verified redirects, no cookies and no referrer headers.
* Max 8 MiB per download, 15-second total limit, dimensions limited to 8,192 px per side and
  16 megapixels.
* Static PNG, single-frame GIF, non-animated WebP, BMP, JPEG and eligible AVIF. Animated
  PNG/APNG, multi-frame GIF, animated WebP and AVIF sequences are rejected.
* The Alfred portrait is used as a small square thumbnail, so a roughly square crop works best.
  The two wallpapers should be large enough to look good at 3440x1440.
