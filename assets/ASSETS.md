Batman Theme - asset manifest
=============================

The plugin never embeds image bytes. Every wallpaper, overlay and portrait is loaded over
HTTPS from a separate repository, so the images can be replaced without shipping a new
plugin build.

WHERE EACH ASSET LIVES
----------------------
| Asset                         | Repository / path                                                       | Status on 2026-12-08 |
|-------------------------------|-------------------------------------------------------------------------|----------------------|
| batman-moon.webp              | vk56de2019tt-create/discord-bg @ d4d028b5 (commit-pinned URL)           | present (11,644 B)  |
| desktop.jpeg                  | vk56de2019tt-create/discord-bg @ main                                    | present (510,848 B) |
| bat-signal-flash-16x9.svg     | vk56de2019tt-create/discord-bg @ main                                    | present (4,261 B)   |
| joker-gotham-cinematic.webp   | vk56de2019tt-create/batman-theme @ main, assets/                         | MISSING (404)       |
| catwoman-gotham-cinematic.webp| vk56de2019tt-create/batman-theme @ main, assets/                         | MISSING (404)       |
| alfred-pennyworth-comic-portrait.webp | vk56de2019tt-create/batman-theme @ main, assets/                  | MISSING (404)       |

HOW THE PLUGIN REFERENCES THEM
------------------------------
`src/dat-theme-batman.js`, near the top of the file:

    const BATMAN_WALLPAPER_URL   = '.../discord-bg/d4d028b5f04e0ca1b3c7f6ef30c8772ee18e6ffc/batman-moon.webp';
    const LEGACY_LIGHT_WALLPAPER_URL = '.../discord-bg/main/desktop.jpeg';
    const BAT_SIGNAL_URL         = '.../discord-bg/main/bat-signal-flash-16x9.svg';
    const JOKER_WALLPAPER_URL    = '.../batman-theme/main/assets/joker-gotham-cinematic.webp';
    const CATWOMAN_WALLPAPER_URL = '.../batman-theme/main/assets/catwoman-gotham-cinematic.webp';
    const ALFRED_PORTRAIT_URL    = '.../batman-theme/main/assets/alfred-pennyworth-comic-portrait.webp';

The Batman wallpaper is pinned to a full commit SHA so the displayed image cannot change
without a plugin update. The rest use the `main` branch, so pushing the missing files makes
them work immediately with no plugin update.

PUBLISHING THE MISSING FILES
----------------------------
1. Clone this repository and put the three files in the `assets/` folder, keeping the exact
   names above:

       git clone https://github.com/vk56de2019tt-create/batman-theme.git
       cd batman-theme
       # copy joker-gotham-cinematic.webp, catwoman-gotham-cinematic.webp and
       # alfred-pennyworth-comic-portrait.webp into assets/
       git add assets/
       git commit -m "assets: add Joker, Catwoman and Alfred artwork"
       git push origin main

2. Verify (all three must answer 200):

       curl -I https://raw.githubusercontent.com/vk56de2019tt-create/batman-theme/main/assets/joker-gotham-cinematic.webp
       curl -I https://raw.githubusercontent.com/vk56de2019tt-create/batman-theme/main/assets/catwoman-gotham-cinematic.webp
       curl -I https://raw.githubusercontent.com/vk56de2019tt-create/batman-theme/main/assets/alfred-pennyworth-comic-portrait.webp

3. Restart Discord (or just wait for BetterDiscord to reload the plugin). Nothing else to do.

ALTERNATIVE LOCATION
--------------------
If you would rather publish the three files in the `discord-bg` repository instead, push
them there under the same names and change the three constants above to
`https://raw.githubusercontent.com/vk56de2019tt-create/discord-bg/main/<file>`. That is a
one-line change per asset and needs a plugin update, which is why the theme repository is
the default.

WHAT HAPPENS WHILE A FILE IS MISSING
------------------------------------
* Missing Joker/Catwoman wallpaper: the request fails, the wallpaper loader keeps the previous
  image in place and the theme itself (palette, lock, effects, sound) still works.
* Missing Alfred portrait: the `<img>` element fires `error` and hides itself; the Alfred
  notice card still appears with its title, message and dismiss button.
* No crash, no console error spam, no broken layout.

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
