/**
 * @name Batman Theme
 * @author Dat Theme
 * @description Batman Theme desktop adapter (experimental port of the 4.2.0 theme engine). Unofficial Batman Edition derivative of 4.2.1-beta.17 with an externally hosted Batman/moon default wallpaper, automatic time-locked Catwoman (00:00-01:00) and Joker (02:00-03:00) modes, bat-signal/cape transitions, optional theme sounds, and Alfred-style notices.
 * @version 4.2.1-beta.17.batman.4
 */

'use strict';

const DAT_THEME_PLUGIN_NAME = 'Dat Theme';
const DAT_THEME_STORAGE_KEY = 'dat-theme-localstorage-v1';
const DAT_THEME_SAFE_MODE_KEY = 'dat-theme-safe-mode';

function createDatThemeStorage(api) {
  if (!api || !api.Data || typeof api.Data.load !== 'function' || typeof api.Data.save !== 'function') {
    throw new Error('BetterDiscord data storage is unavailable; Batman Theme will not start without persistent settings.');
  }
  let values = Object.create(null);
  let writesEnabled = false;
  let pendingWrites = false;
  // Stage constructor-time migrations in memory until this runtime has claimed
  // the shared Discord DOM owner. A blocked/duplicate plugin must not rewrite
  // the current instance's persisted configuration.
  // Fail closed. Treating an unreadable or malformed store as empty could let
  // the next preference save overwrite the user's only recovery copy.
  const saved = api.Data.load(DAT_THEME_STORAGE_KEY);
  if (saved !== undefined && saved !== null) {
    if (typeof saved !== 'object' || Array.isArray(saved)) {
      throw new Error('Batman Theme plugin storage is malformed; existing data was left untouched.');
    }
    Object.keys(saved).forEach(function (key) {
      if (typeof saved[key] !== 'string') {
        throw new Error('Batman Theme plugin storage contains a non-string value; existing data was left untouched.');
      }
      values[key] = saved[key];
    });
  }

  function commit(next) {
    if (writesEnabled) {
      api.Data.save(DAT_THEME_STORAGE_KEY, Object.assign({}, next));
      values = next;
      return;
    }
    values = next;
    pendingWrites = true;
  }

  function activateWrites() {
    if (writesEnabled) return true;
    if (pendingWrites) api.Data.save(DAT_THEME_STORAGE_KEY, Object.assign({}, values));
    writesEnabled = true;
    pendingWrites = false;
    return true;
  }

  return Object.freeze({
    activateWrites: activateWrites,
    get writesEnabled() { return writesEnabled; },
    get hasPendingWrites() { return pendingWrites; },
    getItem: function (key) {
      const name = String(key);
      return Object.prototype.hasOwnProperty.call(values, name) ? values[name] : null;
    },
    setItem: function (key, value) {
      const next = Object.assign(Object.create(null), values);
      next[String(key)] = String(value);
      commit(next);
    },
    removeItem: function (key) {
      const name = String(key);
      if (!Object.prototype.hasOwnProperty.call(values, name)) return;
      const next = Object.assign(Object.create(null), values);
      delete next[name];
      commit(next);
    },
    key: function (index) {
      const keys = Object.keys(values);
      return Number.isInteger(index) && index >= 0 && index < keys.length ? keys[index] : null;
    },
    get length() { return Object.keys(values).length; },
    clear: function () { commit(Object.create(null)); }
  });
}

function isBlockedDesktopWallpaperHostname(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (!host || host.length > 253 || host.indexOf('..') !== -1) return true;
  if (host.charAt(0) === '[' || host.indexOf(':') !== -1 || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return true;
  if (/^(?:0x[0-9a-f]+|[0-9]+)$/i.test(host)) return true;
  const blockedSuffixes = ['.localhost', '.local', '.localdomain', '.internal', '.home', '.home.arpa', '.lan', '.corp', '.test', '.invalid', '.example', '.onion', '.arpa'];
  if (host === 'localhost' || blockedSuffixes.some(function (suffix) { return host === suffix.slice(1) || host.endsWith(suffix); })) return true;
  if (host.indexOf('.') === -1) return true;
  const labels = host.split('.');
  const tld = labels[labels.length - 1];
  if (tld.length < 2 || !/^(?:[a-z]{2,}|xn--[a-z0-9-]{2,})$/i.test(tld)) return true;
  return !/^[a-z0-9.-]+$/i.test(host);
}

function discardWallpaperResponse(response) {
  if (!response || typeof response.destroy !== 'function') return false;
  if (typeof response.on === 'function') response.on('error', function () {});
  try { response.destroy(); return true; }
  catch (_) { return false; }
}

function parseIpv4Parts(address) {
  const parts = String(address || '').split('.');
  if (parts.length !== 4) return null;
  const values = parts.map(function (part) {
    if (!/^\d{1,3}$/.test(part)) return -1;
    const value = Number(part);
    return value >= 0 && value <= 255 ? value : -1;
  });
  return values.some(function (value) { return value < 0; }) ? null : values;
}

function isPublicWallpaperAddress(address, family) {
  const value = String(address || '').toLowerCase();
  if (value.indexOf('%') !== -1) return false;
  if (family === 4 || (!family && value.indexOf(':') === -1)) {
    const p = parseIpv4Parts(value);
    if (!p) return false;
    const a = p[0], b = p[1], c = p[2];
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && ((b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99) || b === 168)) return false;
    if (a === 198 && ((b === 18 || b === 19) || (b === 51 && c === 100))) return false;
    if (a === 203 && b === 0 && c === 113) return false;
    if (a >= 240) return false;
    return true;
  }
  if (family !== 6 && value.indexOf(':') === -1) return false;
  // Only global-unicast 2000::/3 addresses are eligible. This excludes
  // unspecified, loopback, link-local, unique-local and multicast ranges.
  let normalized = value;
  if (normalized.indexOf('.') !== -1) {
    const split = normalized.lastIndexOf(':');
    const ipv4 = parseIpv4Parts(normalized.slice(split + 1));
    if (!ipv4) return false;
    const hi = ((ipv4[0] << 8) | ipv4[1]).toString(16);
    const lo = ((ipv4[2] << 8) | ipv4[3]).toString(16);
    normalized = normalized.slice(0, split + 1) + hi + ':' + lo;
  }
  const halves = normalized.split('::');
  if (halves.length > 2) return false;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if (left.concat(right).some(function (part) { return !/^[0-9a-f]{1,4}$/.test(part); })) return false;
  const groups = left.concat(new Array(Math.max(0, 8 - left.length - right.length)).fill('0'), right);
  if (groups.length !== 8) return false;
  const g = groups.map(function (part) { return parseInt(part, 16); });
  if ((g[0] & 0xe000) !== 0x2000) return false; // 2000::/3 only
  if (g[0] === 0x2001 && (g[1] <= 0x01ff || g[1] === 0x0db8)) return false; // IANA special-purpose 2001::/23 and documentation 2001:db8::/32
  if (g[0] === 0x2002) return false; // 6to4 embeds an IPv4 destination
  if (g[0] === 0x3fff && (g[1] & 0xf000) === 0x0000) return false; // documentation 3fff::/20
  return true;
}

function createPublicDnsLookup(dnsModule) {
  if (!dnsModule || typeof dnsModule.lookup !== 'function') {
    throw new Error('DNS address verification is unavailable; external wallpaper loading is disabled.');
  }
  return function (hostname, options, callback) {
    const originalOptions = options || {};
    dnsModule.lookup(hostname, { all: true, verbatim: true, family: originalOptions.family || 0, hints: originalOptions.hints || 0 }, function (error, addresses) {
      if (error) { callback(error); return; }
      if (!Array.isArray(addresses) || !addresses.length || addresses.some(function (item) {
        return !item || !isPublicWallpaperAddress(item.address, item.family);
      })) {
        callback(new Error('Wallpaper hostname resolved to a non-public or unverifiable IP address.'));
        return;
      }
      if (originalOptions.all) callback(null, addresses);
      else callback(null, addresses[0].address, addresses[0].family);
    });
  };
}

function readWallpaperDimensions(bytes, contentType) {
  if (!bytes || typeof bytes.length !== 'number') return null;
  const n = bytes.length;
  const ascii = function (offset, length) {
    if (offset < 0 || offset + length > n) return '';
    let result = '';
    for (let i = 0; i < length; i++) result += String.fromCharCode(bytes[offset + i]);
    return result;
  };
  const u16le = function (i) { return i + 1 < n ? bytes[i] | (bytes[i + 1] << 8) : 0; };
  const u24le = function (i) { return i + 2 < n ? bytes[i] + bytes[i + 1] * 256 + bytes[i + 2] * 65536 : 0; };
  const u32le = function (i) { return i + 3 < n ? bytes[i] + bytes[i + 1] * 256 + bytes[i + 2] * 65536 + bytes[i + 3] * 16777216 : 0; };
  const u32be = function (i) { return i + 3 < n ? bytes[i] * 16777216 + bytes[i + 1] * 65536 + bytes[i + 2] * 256 + bytes[i + 3] : 0; };
  let dimensions = null;
  if (n >= 33 && bytes[0] === 0x89 && ascii(1, 3) === 'PNG' && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a && ascii(12, 4) === 'IHDR') {
    let animated = false;
    let chunkOffset = 8;
    let seenIhdr = false;
    let seenIdat = false;
    let seenIend = false;
    while (chunkOffset + 12 <= n) {
      const chunkLength = u32be(chunkOffset);
      const chunkType = ascii(chunkOffset + 4, 4);
      const chunkEnd = chunkOffset + 12 + chunkLength;
      // PNG chunk lengths include data and CRC. Never accept a truncated
      // chunk chain or stop scanning before the required IEND terminator.
      if (!Number.isSafeInteger(chunkEnd) || chunkEnd > n) return null;
      if (!seenIhdr) {
        if (chunkType !== 'IHDR' || chunkLength !== 13 || chunkOffset !== 8) return null;
        seenIhdr = true;
      } else if (chunkType === 'IHDR') {
        return null; // PNG has exactly one IHDR, and it must be first.
      }
      if (chunkType === 'acTL') {
        // APNG requires acTL before the first IDAT. A misplaced control
        // chunk is malformed and is rejected rather than treated as static.
        if (seenIdat || chunkLength !== 8) return null;
        animated = true;
      }
      if (chunkType === 'IDAT') seenIdat = true;
      if (chunkType === 'IEND') {
        if (chunkLength !== 0 || !seenIdat) return null;
        seenIend = true;
        chunkOffset = chunkEnd;
        break;
      }
      chunkOffset = chunkEnd;
    }
    if (!seenIhdr || !seenIdat || !seenIend || chunkOffset !== n) return null;
    dimensions = { width: u32be(16), height: u32be(20), format: 'png' };
    if (animated) dimensions.animated = true;
  } else if (n >= 13 && (ascii(0, 6) === 'GIF87a' || ascii(0, 6) === 'GIF89a')) {
    // Walk the GIF block stream rather than counting raw 0x2c bytes in compressed
    // image data. Only a complete, single-frame GIF is accepted.
    let offset = 13;
    const screenPacked = bytes[10];
    if (screenPacked & 0x80) offset += 3 * (1 << ((screenPacked & 0x07) + 1));
    let frames = 0;
    function skipGifSubBlocks() {
      while (offset < n) {
        const length = bytes[offset++];
        if (length === 0) return true;
        if (offset + length > n) return false;
        offset += length;
      }
      return false;
    }
    let trailerFound = false;
    while (offset < n) {
      const marker = bytes[offset++];
      if (marker === 0x3b) { trailerFound = true; break; }
      if (marker === 0x21) {
        if (offset >= n) return null;
        offset++; // extension label
        if (!skipGifSubBlocks()) return null;
        continue;
      }
      if (marker !== 0x2c || offset + 9 > n) return null;
      const imagePacked = bytes[offset + 8];
      offset += 9;
      if (imagePacked & 0x80) offset += 3 * (1 << ((imagePacked & 0x07) + 1));
      if (offset >= n) return null;
      offset++; // LZW minimum code size
      if (!skipGifSubBlocks()) return null;
      frames++;
      if (frames > 1) return { width: u16le(6), height: u16le(8), format: 'gif', animated: true };
    }
    if (!trailerFound || frames !== 1) return null;
    dimensions = { width: u16le(6), height: u16le(8), format: 'gif' };
  } else if (n >= 26 && ascii(0, 2) === 'BM') {
    const dibHeaderSize = u32le(14);
    if (dibHeaderSize === 12) {
      // BITMAPCOREHEADER (OS/2): width and height are unsigned 16-bit values.
      dimensions = { width: u16le(18), height: u16le(20), format: 'bmp' };
    } else if (dibHeaderSize >= 40 && 14 + dibHeaderSize <= n && n >= 54) {
      // INFO/V2/V3/V4/V5 headers use signed 32-bit width/height. Negative
      // height denotes a top-down DIB; its magnitude is the image height.
      const rawHeight = bytes[22] | (bytes[23] << 8) | (bytes[24] << 16) | (bytes[25] << 24);
      dimensions = { width: u32le(18), height: Math.abs(rawHeight), format: 'bmp' };
    } else {
      return null;
    }
  } else if (n >= 30 && ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') {
    const riffEnd = u32le(4) + 8;
    if (riffEnd > n || riffEnd < 12) return null;
    let animated = false;
    let offset = 12;
    while (offset + 8 <= riffEnd) {
      const type = ascii(offset, 4);
      const size = u32le(offset + 4);
      const chunkEnd = offset + 8 + size;
      if (chunkEnd > riffEnd) return null;
      if (type === 'ANIM' || type === 'ANMF') animated = true;
      offset = chunkEnd + (size & 1);
    }
    if (offset !== riffEnd) return null;
    const chunk = ascii(12, 4);
    if (chunk === 'VP8X') {
      if (bytes[20] & 0x02) animated = true;
      dimensions = { width: u24le(24) + 1, height: u24le(27) + 1, format: 'webp' };
      if (animated) dimensions.animated = true;
    } else if (chunk === 'VP8 ' && ascii(23, 3) === String.fromCharCode(0x9d, 0x01, 0x2a)) {
      dimensions = { width: u16le(26) & 0x3fff, height: u16le(28) & 0x3fff, format: 'webp' };
      if (animated) dimensions.animated = true;
    } else if (chunk === 'VP8L' && bytes[20] === 0x2f && n >= 25) {
      const b1 = bytes[21], b2 = bytes[22], b3 = bytes[23], b4 = bytes[24];
      dimensions = { width: 1 + (((b2 & 0x3f) << 8) | b1), height: 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6)), format: 'webp' };
      if (animated) dimensions.animated = true;
    }
  } else if (n >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 8 < n) {
      if (bytes[offset] !== 0xff) { offset++; continue; }
      while (offset < n && bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (marker === 0xd9 || marker === 0xda) break;
      if (offset + 1 >= n) break;
      const segmentLength = (bytes[offset] << 8) | bytes[offset + 1];
      if (segmentLength < 2 || offset + segmentLength > n) break;
      const isSof = [0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker);
      if (isSof && segmentLength >= 7) {
        dimensions = { height: (bytes[offset + 3] << 8) | bytes[offset + 4], width: (bytes[offset + 5] << 8) | bytes[offset + 6], format: 'jpeg' };
        break;
      }
      offset += segmentLength;
    }
  } else if (contentType === 'image/avif') {
    // Walk ISO-BMFF boxes. Reject AVIF sequences and grid-derived images because
    // a tile's ispe dimensions do not bound the final reconstructed canvas.
    let largest = null;
    let malformed = false;
    let animated = false;
    let derivedImage = false;
    function scanAvifBoxes(start, end, parentType, depth) {
      if (depth > 8) { malformed = true; return; }
      let offset = start;
      while (offset + 8 <= end) {
        let boxSize = u32be(offset);
        const type = ascii(offset + 4, 4);
        let headerSize = 8;
        if (boxSize === 1) {
          if (offset + 16 > end || u32be(offset + 8) !== 0) { malformed = true; return; }
          boxSize = u32be(offset + 12);
          headerSize = 16;
        } else if (boxSize === 0) {
          boxSize = end - offset;
        }
        if (boxSize < headerSize || offset + boxSize > end) { malformed = true; return; }
        if (type === 'ftyp') {
          if (boxSize < headerSize + 8 || ((boxSize - headerSize - 8) % 4) !== 0) { malformed = true; return; }
          if (ascii(offset + headerSize, 4) === 'avis') animated = true;
          for (let brandOffset = offset + headerSize + 8; brandOffset + 4 <= offset + boxSize; brandOffset += 4) {
            if (ascii(brandOffset, 4) === 'avis') animated = true;
          }
        } else if (type === 'ispe' && parentType === 'ipco') {
          if (boxSize < headerSize + 12) { malformed = true; return; }
          const candidate = { width: u32be(offset + headerSize + 4), height: u32be(offset + headerSize + 8), format: 'avif' };
          if (!Number.isSafeInteger(candidate.width) || !Number.isSafeInteger(candidate.height) || candidate.width < 1 || candidate.height < 1) { malformed = true; return; }
          if (!largest || candidate.width * candidate.height > largest.width * largest.height) largest = candidate;
        } else if (type === 'meta') {
          if (boxSize < headerSize + 4) { malformed = true; return; }
          scanAvifBoxes(offset + headerSize + 4, offset + boxSize, 'meta', depth + 1);
        } else if (type === 'iprp' || type === 'ipco') {
          scanAvifBoxes(offset + headerSize, offset + boxSize, type, depth + 1);
        } else if (type === 'iinf') {
          if (boxSize < headerSize + 6) { malformed = true; return; }
          const version = bytes[offset + headerSize];
          const countBytes = version === 0 ? 2 : (version === 1 ? 4 : 0);
          if (!countBytes || boxSize < headerSize + 4 + countBytes) { malformed = true; return; }
          scanAvifBoxes(offset + headerSize + 4 + countBytes, offset + boxSize, 'iinf', depth + 1);
        } else if (type === 'infe' && parentType === 'iinf') {
          if (boxSize < headerSize + 8) { malformed = true; return; }
          const version = bytes[offset + headerSize];
          if (version === 2 || version === 3) {
            const itemTypeOffset = offset + headerSize + 4 + (version === 2 ? 2 : 4) + 2;
            if (itemTypeOffset + 4 > offset + boxSize) { malformed = true; return; }
            const itemType = ascii(itemTypeOffset, 4);
            if (itemType === 'grid' || itemType === 'iovl' || itemType === 'iden') {
              derivedImage = true;
            } else if (!['av01', 'Exif', 'mime', 'uri ', 'xml '].includes(itemType)) {
              // Fail closed for unknown AVIF item types: an unrecognized item
              // could describe another derived canvas not bounded by ispe.
              malformed = true;
              return;
            }
          } else if (version > 3) {
            malformed = true;
            return;
          }
        }
        if (malformed) return;
        offset += boxSize;
      }
      if (offset !== end) malformed = true;
    }
    scanAvifBoxes(0, n, 'top', 0);
    if (!malformed && largest) {
      dimensions = Object.assign({}, largest);
      if (animated) dimensions.animated = true;
      if (derivedImage) dimensions.derived = true;
    }
  }
  if (!dimensions || !Number.isSafeInteger(dimensions.width) || !Number.isSafeInteger(dimensions.height) || dimensions.width < 1 || dimensions.height < 1) return null;
  return dimensions;
}

function validateWallpaperDimensions(dimensions) {
  return !!(dimensions && !dimensions.animated && !dimensions.grid && !dimensions.derived && Number.isSafeInteger(dimensions.width) && Number.isSafeInteger(dimensions.height) && dimensions.width >= 1 && dimensions.height >= 1 && dimensions.width <= 8192 && dimensions.height <= 8192 && dimensions.width * dimensions.height <= 16000000);
}

function getWallpaperDimensionError(dimensions) {
  if (!dimensions) return 'Wallpaper format is unsupported or its dimensions could not be verified. Use a valid static PNG, GIF, WebP, BMP, JPEG, or AVIF image.';
  if (dimensions.animated) return 'Animated wallpapers are not supported. Use a static, single-frame image instead.';
  if (dimensions.grid || dimensions.derived) return 'AVIF grid, overlay, and other derived-image wallpapers are not supported.';
  if (!Number.isSafeInteger(dimensions.width) || !Number.isSafeInteger(dimensions.height) || dimensions.width < 1 || dimensions.height < 1) {
    return 'Wallpaper dimensions are malformed or could not be verified.';
  }
  if (dimensions.width > 8192 || dimensions.height > 8192 || dimensions.width * dimensions.height > 16000000) {
    return 'Wallpaper exceeds the image limit of 8,192 pixels per side and 16 megapixels.';
  }
  return '';
}

function createBetterDiscordHttpRequest(httpsModule, options, dnsModule) {
  if (!httpsModule || typeof httpsModule.request !== 'function') {
    throw new Error('BetterDiscord HTTPS support is unavailable; external wallpaper loading is disabled.');
  }
  if (!options || typeof options.url !== 'string' || !options.url) {
    throw new TypeError('A wallpaper request URL is required.');
  }

  if (options.url.length > 2048) throw new Error('Wallpaper URL exceeds the 2048-character limit.');
  const target = new URL(options.url);
  if (target.protocol !== 'https:' || target.username || target.password || (target.port && target.port !== '443') || isBlockedDesktopWallpaperHostname(target.hostname)) {
    throw new Error('The desktop wallpaper adapter only permits public HTTPS DNS hostnames on the standard port.');
  }
  if (options.method && String(options.method).toUpperCase() !== 'GET') {
    throw new Error('The desktop wallpaper adapter only permits GET requests.');
  }

  let settled = false;
  let aborted = false;
  let request = null;
  const clearRequestTimeout = function () {
    try { if (request && typeof request.setTimeout === 'function') request.setTimeout(0); } catch (_) {}
  };
  const finishError = function (error) {
    if (settled) return;
    settled = true;
    clearRequestTimeout();
    if (aborted) {
      if (typeof options.onabort === 'function') options.onabort(error);
    } else if (typeof options.onerror === 'function') {
      options.onerror(error);
    }
  };
  const finishLoad = function (value) {
    if (settled) return;
    settled = true;
    clearRequestTimeout();
    if (typeof options.onload === 'function') options.onload(value);
  };

  const requestOptions = {
    method: 'GET',
    lookup: createPublicDnsLookup(dnsModule),
    // Do not forward arbitrary headers from the caller. In particular, this
    // transport never sends Discord cookies, authorization, or referrer data.
    headers: {
      Accept: 'image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp'
    },
    timeout: Math.max(1, Math.min(10000, Number(options.timeout) || 10000)),
    rejectUnauthorized: true
  };

  request = httpsModule.request(target, requestOptions, function (response) {
    if (settled || aborted) {
      if (response && typeof response.destroy === 'function') response.destroy();
      return;
    }
    const status = Number(response && response.statusCode) || 0;
    const responseHeaders = Object.keys(response && response.headers || {}).map(function (name) {
      const value = response.headers[name];
      return name + ': ' + (Array.isArray(value) ? value.join(', ') : String(value));
    }).join('\r\n');

    // Node HTTPS does not auto-follow redirects. Return the response to the
    // core, which validates every Location header and starts a fresh HTTPS hop.
    if (status >= 300 && status < 400) {
      if (!discardWallpaperResponse(response)) {
        finishError(new Error('Could not safely dispose of the wallpaper redirect response.'));
        return;
      }
      finishLoad({ status: status, responseHeaders: responseHeaders, finalUrl: options.url, response: null });
      return;
    }

    if (status < 200 || status >= 300) {
      if (!discardWallpaperResponse(response)) {
        finishError(new Error('Could not safely dispose of the wallpaper error response.'));
        return;
      }
      finishLoad({ status: status, responseHeaders: responseHeaders, finalUrl: options.url, response: null });
      return;
    }

    const maxBytes = 8 * 1024 * 1024;
    const contentLengthHeader = response && response.headers ? response.headers['content-length'] : null;
    const contentLength = Number(Array.isArray(contentLengthHeader) ? contentLengthHeader[0] : contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      const disposed = discardWallpaperResponse(response);
      finishError(new Error(disposed ? 'Wallpaper exceeds the 8 MB limit.' : 'Wallpaper response could not be safely stopped after exceeding the 8 MB limit.'));
      return;
    }

    const typeHeader = response && response.headers ? response.headers['content-type'] : '';
    const contentType = String(Array.isArray(typeHeader) ? typeHeader[0] : typeHeader || '').split(';')[0].trim();
    const chunks = [];
    let loaded = 0;
    response.on('data', function (chunk) {
      if (settled || aborted) return;
      const bytes = chunk && Number(chunk.length || chunk.byteLength) || 0;
      loaded += bytes;
      if (loaded > maxBytes) {
        const disposed = discardWallpaperResponse(response);
        finishError(new Error(disposed ? 'Wallpaper download exceeded the 8 MB limit.' : 'Wallpaper response could not be safely stopped after exceeding the 8 MB limit.'));
        return;
      }
      chunks.push(chunk);
      if (typeof options.onprogress === 'function') {
        options.onprogress({ loaded: loaded, total: Number.isFinite(contentLength) ? contentLength : 0 });
      }
    });
    response.on('aborted', function () { finishError(new Error('Wallpaper response was interrupted.')); });
    response.on('close', function () {
      if (!settled && response.complete === false) finishError(new Error('Wallpaper response closed before it was complete.'));
    });
    response.on('end', function () {
      if (settled || aborted) return;
      if (!loaded) {
        finishError(new Error('Wallpaper response was empty.'));
        return;
      }
      const bytes = new Uint8Array(loaded);
      let offset = 0;
      chunks.forEach(function (chunk) { bytes.set(chunk, offset); offset += chunk.length || chunk.byteLength || 0; });
      const dimensions = readWallpaperDimensions(bytes, contentType);
      const dimensionError = getWallpaperDimensionError(dimensions);
      if (dimensionError) {
        finishError(new Error(dimensionError));
        return;
      }
      const blob = new Blob([bytes], { type: contentType });
      finishLoad({ status: status, responseHeaders: responseHeaders, finalUrl: options.url, response: blob, width: dimensions.width, height: dimensions.height });
    });
    response.on('error', finishError);
  });

  request.on('error', finishError);
  if (typeof request.setTimeout === 'function') {
    request.setTimeout(requestOptions.timeout, function () {
      const timeoutError = new Error('Desktop wallpaper request timed out.');
      finishError(timeoutError);
      if (typeof request.destroy === 'function') request.destroy(timeoutError);
    });
  }
  try { request.end(); }
  catch (error) { finishError(error); }

  return {
    abort: function () {
      if (settled) return;
      aborted = true;
      if (request && typeof request.destroy === 'function') request.destroy(new Error('Wallpaper request was cancelled.'));
      finishError(new Error('Wallpaper request was cancelled.'));
    }
  };
}

function createDesktopHttpRequest(options, nodeRequire) {
  let httpsModule = null;
  let dnsModule = null;
  if (typeof nodeRequire === 'function') {
    try {
      httpsModule = nodeRequire('https');
    } catch (error) {
      throw new Error('BetterDiscord HTTPS support failed to load: ' + String(error && error.message || error));
    }
  }
  if (httpsModule && typeof httpsModule.request === 'function') {
    if (typeof nodeRequire === 'function') {
      try {
        dnsModule = nodeRequire('dns');
      } catch (error) {
        if (!httpsModule || typeof httpsModule.get !== 'function') {
          throw new Error('BetterDiscord DNS verification support failed to load: ' + String(error && error.message || error));
        }
        dnsModule = null;
      }
    }
    if (dnsModule) return createBetterDiscordHttpRequest(httpsModule, options, dnsModule);
  }
  // BetterDiscord's Electron renderer exposes an HTTPS transport with get(),
  // but not Node's request()/dns modules. Adapt that transport without
  // weakening the verified-DNS and redirect checks performed above.
  if (httpsModule && typeof httpsModule.get === 'function') {
    return createBetterDiscordHttpRequest(createRendererHttpsRequestModule(httpsModule), options, createRendererDnsModule(resolveWallpaperAddressesOverHttps));
  }
  return createBetterDiscordHttpRequest(httpsModule, options, dnsModule);
}

const WALLPAPER_DOH_TIMEOUT_MS = 2500;
const WALLPAPER_DOH_ENDPOINTS = [
  'https://dns.google/resolve',
  'https://cloudflare-dns.com/dns-query'
];

async function queryWallpaperDnsOverHttps(hostname, type) {
  const fetchFunction = typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null;
  if (!fetchFunction) throw new Error('DNS-over-HTTPS verification is unavailable; external wallpaper loading is disabled.');
  let lastError = null;
  for (let i = 0; i < WALLPAPER_DOH_ENDPOINTS.length; i++) {
    const endpoint = WALLPAPER_DOH_ENDPOINTS[i];
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer = 0;
    try {
      const query = endpoint + '?name=' + encodeURIComponent(hostname) + '&type=' + type;
      const requestOptions = {
        method: 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
        headers: { Accept: 'application/dns-json' }
      };
      if (controller) requestOptions.signal = controller.signal;
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(function () {
          if (controller) { try { controller.abort(); } catch (_) {} }
          reject(new Error('DNS-over-HTTPS lookup timed out.'));
        }, WALLPAPER_DOH_TIMEOUT_MS);
      });
      const response = await Promise.race([fetchFunction(query, requestOptions), timeout]);
      if (!response || !response.ok) throw new Error('DNS-over-HTTPS lookup returned HTTP ' + Number(response && response.status || 0) + '.');
      const contentType = String(response.headers && response.headers.get && response.headers.get('content-type') || '').toLowerCase();
      if (contentType && contentType.indexOf('json') === -1) throw new Error('DNS-over-HTTPS lookup returned an unexpected content type.');
      const payload = await response.json();
      if (!payload || Number(payload.Status) !== 0) throw new Error('DNS-over-HTTPS lookup did not return a successful DNS answer.');
      const answers = Array.isArray(payload.Answer) ? payload.Answer : [];
      const addresses = [];
      answers.forEach(function (answer) {
        const answerType = Number(answer && answer.type);
        if (answerType !== 1 && answerType !== 28) return;
        const address = String(answer && answer.data || '');
        const family = answerType === 1 ? 4 : 6;
        if (!isPublicWallpaperAddress(address, family)) throw new Error('Wallpaper hostname resolved to a non-public or unverifiable IP address.');
        addresses.push({ address: address, family: family });
      });
      return addresses;
    } catch (error) {
      lastError = error;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  throw lastError || new Error('DNS-over-HTTPS lookup failed.');
}

async function resolveWallpaperAddressesOverHttps(hostname) {
  const normalizedHostname = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (isBlockedDesktopWallpaperHostname(normalizedHostname)) {
    throw new Error('Wallpaper hostname is not eligible for public DNS verification.');
  }
  const results = await Promise.all([queryWallpaperDnsOverHttps(normalizedHostname, 1), queryWallpaperDnsOverHttps(normalizedHostname, 28)]);
  const addresses = [];
  const seen = Object.create(null);
  results.forEach(function (list) {
    list.forEach(function (item) {
      const key = String(item.family) + ':' + String(item.address);
      if (!seen[key]) { seen[key] = true; addresses.push({ address: item.address, family: item.family }); }
    });
  });
  if (!addresses.length) throw new Error('Wallpaper hostname did not resolve to a public IPv4 or IPv6 address.');
  addresses.sort(function (a, b) { return a.family - b.family; });
  return addresses;
}

function createRendererDnsModule(resolveAddresses) {
  return {
    lookup: function (hostname, options, callback) {
      if (typeof options === 'function') {
        callback = options;
        options = {};
      }
      let settled = false;
      const finish = function (error, addresses, address, family) {
        if (settled) return;
        settled = true;
        if (error) callback(error);
        else if (addresses) callback(null, addresses);
        else callback(null, address, family);
      };
      Promise.resolve().then(function () { return resolveAddresses(hostname); }).then(function (addresses) {
        if (!Array.isArray(addresses) || !addresses.length) throw new Error('Wallpaper hostname did not resolve to a public IP address.');
        const first = addresses[0];
        if (options && options.all) finish(null, addresses);
        else finish(null, null, first.address, first.family);
      }, function (error) {
        finish(error || new Error('Wallpaper DNS verification failed.'));
      });
    }
  };
}

function createRendererHttpsRequestModule(httpsGetModule) {
  return {
    request: function (target, requestOptions, callback) {
      let transport = null;
      let destroyed = false;
      let ended = false;
      let timeoutId = 0;
      let timeoutMs = 0;
      let timeoutHandler = null;
      let errorHandler = null;
      const chunks = [];
      let loaded = 0;
      const maxBytes = 8 * 1024 * 1024;
      const expectedHostname = String(target && target.hostname || '').toLowerCase().replace(/\.$/, '');
      const originalLookup = requestOptions && requestOptions.lookup;
      let lookupCount = 0;

      const clearTimeoutTimer = function () {
        if (timeoutId) clearTimeout(timeoutId);
        timeoutId = 0;
      };
      const removeTransportListeners = function () {
        if (!transport) return;
        try {
          if (typeof transport.off === 'function') {
            transport.off('data', onTransportData);
            transport.off('end', onTransportEnd);
            transport.off('error', onTransportError);
          } else if (typeof transport.removeListener === 'function') {
            transport.removeListener('data', onTransportData);
            transport.removeListener('end', onTransportEnd);
            transport.removeListener('error', onTransportError);
          }
        } catch (_) {}
      };

      const guardedOptions = Object.assign({}, requestOptions || {});
      guardedOptions.headers = Object.assign({}, requestOptions && requestOptions.headers || {}, { Connection: 'close' });
      // Disable pooled sockets so every redirect hop must perform a fresh,
      // connection-time DNS lookup. The lookup guard below then rejects any
      // automatic redirect that BetterDiscord tries to conceal from us.
      guardedOptions.agent = false;
      guardedOptions.lookup = function (hostname, lookupOptions, lookupCallback) {
        if (typeof lookupOptions === 'function') {
          lookupCallback = lookupOptions;
          lookupOptions = {};
        }
        const normalizedHostname = String(hostname || '').toLowerCase().replace(/\.$/, '');
        if (!expectedHostname || normalizedHostname !== expectedHostname) {
          lookupCallback(new Error('Wallpaper redirect hostname could not be verified; refusing the automatic redirect.'));
          return;
        }
        lookupCount++;
        if (lookupCount > 1) {
          lookupCallback(new Error('Wallpaper redirect was not exposed by the desktop transport and cannot be verified; refusing the automatic redirect.'));
          return;
        }
        if (typeof originalLookup !== 'function') {
          lookupCallback(new Error('Wallpaper DNS verification is unavailable; external wallpaper loading is disabled.'));
          return;
        }
        originalLookup(hostname, lookupOptions, lookupCallback);
      };

      const onTransportData = function (chunk) {
        if (destroyed || ended) return;
        let bytes = null;
        if (chunk instanceof Uint8Array) bytes = chunk;
        else if (chunk instanceof ArrayBuffer) bytes = new Uint8Array(chunk);
        else if (ArrayBuffer.isView(chunk)) bytes = new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
        else if (typeof chunk === 'string') bytes = new TextEncoder().encode(chunk);
        if (!bytes || !bytes.length || loaded >= maxBytes + 1) return;
        const remaining = maxBytes + 1 - loaded;
        const exact = bytes.length > remaining ? bytes.subarray(0, remaining) : bytes;
        chunks.push(exact);
        loaded += exact.length;
      };

      const onTransportEnd = function (status) {
        if (destroyed || ended) return;
        ended = true;
        clearTimeoutTimer();
        if (!status || !Number.isFinite(Number(status.statusCode))) {
          if (errorHandler) errorHandler(new Error('The BetterDiscord HTTPS transport did not expose a response status.'));
          return;
        }
        const listeners = Object.create(null);
        const response = {
          statusCode: Number(status.statusCode),
          statusMessage: String(status.statusMessage || ''),
          headers: status.headers || {},
          complete: true,
          destroyed: false,
          on: function (event, handler) { (listeners[event] || (listeners[event] = [])).push(handler); return response; },
          emit: function (event) {
            const args = Array.prototype.slice.call(arguments, 1);
            (listeners[event] || []).forEach(function (handler) { handler.apply(response, args); });
          },
          destroy: function () { response.destroyed = true; response.complete = false; }
        };
        try { callback(response); }
        catch (error) { if (errorHandler) errorHandler(error); return; }
        if (response.destroyed) return;
        chunks.forEach(function (chunk) { if (!response.destroyed) response.emit('data', chunk); });
        if (!response.destroyed) response.emit('end');
      };

      const onTransportError = function (error) {
        if (destroyed || ended) return;
        ended = true;
        clearTimeoutTimer();
        if (errorHandler) errorHandler(error || new Error('The BetterDiscord HTTPS request failed.'));
      };

      const request = {
        on: function (event, handler) { if (event === 'error') errorHandler = handler; return request; },
        setTimeout: function (milliseconds, handler) {
          clearTimeoutTimer();
          timeoutMs = Math.max(0, Number(milliseconds) || 0);
          timeoutHandler = typeof handler === 'function' ? handler : null;
          if (timeoutMs > 0 && timeoutHandler) {
            timeoutId = setTimeout(function () {
              timeoutId = 0;
              if (timeoutHandler) timeoutHandler();
            }, timeoutMs);
          }
          return request;
        },
        end: function () {
          try {
            const url = target && target.href ? target.href : String(target || '');
            transport = httpsGetModule.get(url, guardedOptions, function () {});
            if (!transport || typeof transport.on !== 'function') throw new Error('The BetterDiscord HTTPS transport is unavailable.');
            transport.on('data', onTransportData);
            transport.on('end', onTransportEnd);
            transport.on('error', onTransportError);
          } catch (error) {
            ended = true;
            clearTimeoutTimer();
            if (errorHandler) errorHandler(error);
          }
        },
        destroy: function () {
          destroyed = true;
          clearTimeoutTimer();
          removeTransportListeners();
          chunks.length = 0;
        }
      };
      return request;
    }
  };
}

// Wallpaper URLs are user-selected. The desktop adapter uses HTTPS-only requests
// and preserves the core hostname, redirect, MIME, size, and timeout checks.
function createDatThemeRuntime(Host) {
  'use strict';
  if (!Host || !Host.storage) throw new Error('Batman Theme host adapter is missing storage.');
  const localStorage = Host.storage;
  const SAFE_MODE_KEY = 'dat-theme-safe-mode';
  let safeModeAtStartup = false;
  try { safeModeAtStartup = localStorage.getItem(SAFE_MODE_KEY) === '1'; } catch (_) {}
  if (safeModeAtStartup) {
    if (Host.logger && typeof Host.logger.info === 'function') Host.logger.info('[Batman Theme] Safe mode is active. Press Ctrl+Shift+F12 to exit.');
    return {
      isSafeMode: true,
      start: function () { return false; },
      stop: function () {},
      onSwitch: function () {},
      enterSafeMode: function () {}
    };
  }
  // IMPORTANT: disable/remove any older enabled copy before updating. Builds
  // predating DOM ownership arbitration can reinsert their own styles after
  // this version's one-time legacy sweep.
  // The ownership marker is a DOM attribute/element so it is shared across
  // Plugin runtimes share this DOM marker. The current version is parsed once; owner state is
  // cached and invalidated only by marker/root ownership mutations. Ownership
  // is claimed before this runtime mutates managed Discord DOM.
  const VERSION = '4.2.1-beta.17.batman.4';
  const OWNER_ID = 'dat-theme-runtime-owner';
  const ROOT_OWNER_ATTR = 'data-dat-theme-owner-version';
  const ROOT_OWNER_INSTANCE_ATTR = 'data-dat-theme-owner-instance';
  const RUNTIME_INSTANCE_ID = (function () {
    try { if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID(); } catch (_) {}
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  })();
  function parseVersion(value) {
    const match = String(value || '').trim().match(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?/);
    if (!match) return null;
    return {
      numbers: [Number(match[1]), Number(match[2] || 0), Number(match[3] || 0)],
      prerelease: match[4] ? match[4].split('.') : null
    };
  }
  const VERSION_PARSED = parseVersion(VERSION);
  function compareParsedVersions(a, b) {
    if (!a && !b) return 0;
    if (!a) return -1;
    if (!b) return 1;
    for (let i = 0; i < 3; i++) {
      if (a.numbers[i] !== b.numbers[i]) return a.numbers[i] - b.numbers[i];
    }
    if (!a.prerelease && !b.prerelease) return 0;
    if (!a.prerelease) return 1; // a release is newer than its prereleases
    if (!b.prerelease) return -1;
    const length = Math.max(a.prerelease.length, b.prerelease.length);
    for (let i = 0; i < length; i++) {
      if (a.prerelease[i] === undefined) return -1;
      if (b.prerelease[i] === undefined) return 1;
      const an = /^\d+$/.test(a.prerelease[i]);
      const bn = /^\d+$/.test(b.prerelease[i]);
      if (an && bn) {
        const delta = Number(a.prerelease[i]) - Number(b.prerelease[i]);
        if (delta) return delta;
      } else if (an !== bn) {
        return an ? -1 : 1;
      } else if (a.prerelease[i] !== b.prerelease[i]) {
        return a.prerelease[i] < b.prerelease[i] ? -1 : 1;
      }
    }
    return 0;
  }
  // Ownership is read from the shared DOM only when an observed owner marker
  // mutation invalidates this cache. VERSION_PARSED is never reparsed.
  let ownerVersionCacheValid = false;
  let ownerVersionCache = '';
  let ownerVersionParsedCache = null;
  function invalidateOwnerVersionCache() {
    ownerVersionCacheValid = false;
  }
  function readOwnerVersion() {
    // Without MutationObserver there is no reliable invalidation signal, so
    // prefer live reads over a cache that could become stale.
    if (ownerVersionCacheValid && typeof MutationObserver === 'function') {
      return { value: ownerVersionCache, parsed: ownerVersionParsedCache };
    }
    const rootVersion = document.documentElement && document.documentElement.getAttribute(ROOT_OWNER_ATTR);
    const marker = document.getElementById(OWNER_ID);
    const markerVersion = marker && marker.getAttribute('data-version');
    const rootParsed = parseVersion(rootVersion);
    const markerParsed = parseVersion(markerVersion);
    if (compareParsedVersions(rootParsed, markerParsed) >= 0) {
      ownerVersionCache = rootVersion || markerVersion || '';
      ownerVersionParsedCache = rootParsed || markerParsed;
    } else {
      ownerVersionCache = markerVersion || rootVersion || '';
      ownerVersionParsedCache = markerParsed || rootParsed;
    }
    ownerVersionCacheValid = typeof MutationObserver === 'function';
    return { value: ownerVersionCache, parsed: ownerVersionParsedCache };
  }
  // A copy that starts after this release is already active must not install.
  if (document.documentElement) {
    const initialOwner = readOwnerVersion();
    if (initialOwner.value && compareParsedVersions(initialOwner.parsed, VERSION_PARSED) >= 0) {
      if (Host.logger && typeof Host.logger.warn === 'function') Host.logger.warn('A newer or equal Batman Theme runtime already owns this Discord view; this instance will not install a duplicate theme.');
      return { blockedByOwner: true, start: function () { return false; }, stop: function () {}, onSwitch: function () {}, enterSafeMode: function () { const message = 'Batman Theme cannot enter safe mode from this copy because another Batman Theme runtime owns Discord. Disable the other copy first.'; if (Host && typeof Host.notify === 'function') Host.notify(message, 'warning', 10000); else if (Host.logger && typeof Host.logger.warn === 'function') Host.logger.warn(message); }, isBlockedByOwner: function () { return true; }, isInitialized: function () { return false; }, isPending: function () { return false; } };
    }
  }

  /* ------------------------------------------------------------------
   * CONFIG
   * ------------------------------------------------------------------ */
  const CONFIG = {
    radius: 14,
    lite: false,
    wallpaperDrift: false, // Set true only if the user explicitly enables slow background drift.
    fontBody: '"Zen Maru Gothic"',
    fontCode: '"DM Mono"',
    // The theme engine owns all palettes; these are typography-only defaults.
    fontAccent: '"Fraunces"'
  };

  const C = CONFIG;
  // The requested text outline is always gold, independent of the preset accent.
  const TEXT_OUTLINE_COLOR = '#C9A400';
  const TEXT_OUTLINE_WIDTH = '0.2px';
  // Batman Edition wallpaper, hosted as a separate static image asset (discord-bg,
  // batman-moon.webp, Git blob 1c4d6d2b86a42c2b9975e2a9af963643321b58ea). Pinned to
  // a full commit SHA so the displayed image cannot change without a plugin update.
  // This is the ONLY constant that names the Batman asset; the plugin carries no image bytes.
  const BATMAN_WALLPAPER_URL = 'https://raw.githubusercontent.com/vk56de2019tt-create/discord-bg/d4d028b5f04e0ca1b3c7f6ef30c8772ee18e6ffc/batman-moon.webp';
  // Pre-Batman hosted default for the existing LIGHT profiles (unchanged location).
  const LEGACY_LIGHT_WALLPAPER_URL = 'https://raw.githubusercontent.com/vk56de2019tt-create/discord-bg/main/desktop.jpeg';
  // Extra Batman Theme assets, hosted as separate static files (no image bytes in the plugin).
  // Bat-signal flash used for the time-locked mode transition (16:9 SVG).
  const BAT_SIGNAL_URL = 'https://raw.githubusercontent.com/vk56de2019tt-create/discord-bg/main/bat-signal-flash-16x9.svg';
  // Time-locked mode wallpapers and the Alfred portrait live in the Batman Theme repository
  // itself (assets/ folder), so dropping the files there is enough - no plugin update needed.
  // If a file is missing the wallpaper loader keeps the previous image and the portrait hides
  // itself, instead of breaking the theme. Catwoman is palette-only (no artwork), so it has no
  // wallpaper URL and uses the built-in dark background.
  const JOKER_WALLPAPER_URL = 'https://raw.githubusercontent.com/vk56de2019tt-create/batman-theme/main/assets/joker-gotham-cinematic.webp';
  const ALFRED_PORTRAIT_URL = 'https://raw.githubusercontent.com/vk56de2019tt-create/batman-theme/main/assets/alfred-pennyworth-comic-portrait.webp';
  const BATMAN_PRESET_ID = 'builtin:batman';
  const FONTS_URL =
    'https://fonts.googleapis.com/css2' +
    '?family=Zen+Maru+Gothic:wght@400;500;700' +
    '&family=DM+Mono:wght@400' +
    '&family=Fraunces:wght@500;600&display=swap';

  /* Built-in wallpaper: soft blue swirls, self-contained. */
  const SWIRL_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">' +
    '<defs>' +
    '<linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
    '<stop offset="0" stop-color="#eef5fd"/><stop offset="1" stop-color="#d8e6f7"/></linearGradient>' +
    '<filter id="b" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="60"/></filter>' +
    '<filter id="b2" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="26"/></filter>' +
    '</defs>' +
    '<rect width="1600" height="900" fill="url(#g)"/>' +
    '<g filter="url(#b)" fill="none" stroke-linecap="round">' +
    '<path d="M-100 220 C 300 60, 700 380, 1100 180 S 1700 260, 1900 120" stroke="#5b84d6" stroke-width="120" opacity=".26"/>' +
    '<path d="M-120 620 C 260 460, 640 760, 1040 560 S 1560 640, 1760 520" stroke="#2f5fb3" stroke-width="90" opacity=".20"/>' +
    '<path d="M120 900 C 380 700, 760 880, 1120 700 S 1500 760, 1680 660" stroke="#8fb3e8" stroke-width="70" opacity=".28"/>' +
    '<circle cx="1280" cy="240" r="180" fill="#a9c7f0" stroke="none" opacity=".22"/>' +
    '<circle cx="300" cy="760" r="140" fill="#5b84d6" stroke="none" opacity=".14"/>' +
    '</g>' +
    '<g filter="url(#b2)" fill="none" stroke-linecap="round">' +
    '<path d="M-60 340 C 320 200, 620 460, 980 300 S 1500 380, 1720 240" stroke="#ffffff" stroke-width="26" opacity=".5"/>' +
    '<path d="M-60 700 C 300 560, 700 820, 1080 640 S 1520 720, 1720 600" stroke="#cfe0f7" stroke-width="20" opacity=".55"/>' +
    '</g></svg>';
  const SWIRL_DATA_URL = 'data:image/svg+xml,' + encodeURIComponent(SWIRL_SVG);
  const SWIRL_URL = 'url("' + SWIRL_DATA_URL + '")';
  const DARK_SWIRL_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900" viewBox="0 0 1600 900">' +
    '<defs><linearGradient id="dg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#111c2b"/><stop offset="1" stop-color="#202c3c"/></linearGradient>' +
    '<filter id="db"><feGaussianBlur stdDeviation="70"/></filter></defs><rect width="1600" height="900" fill="url(#dg)"/>' +
    '<g filter="url(#db)" fill="none" stroke-linecap="round"><path d="M-100 220 C300 60 700 380 1100 180 S1700 260 1900 120" stroke="#526b8c" stroke-width="150" opacity=".24"/>' +
    '<path d="M-120 650 C260 460 640 760 1040 560 S1560 640 1760 520" stroke="#DDBB00" stroke-width="75" opacity=".10"/>' +
    '<circle cx="1280" cy="240" r="180" fill="#6f88a8" opacity=".16"/></g></svg>';
  const DARK_SWIRL_DATA_URL = 'data:image/svg+xml,' + encodeURIComponent(DARK_SWIRL_SVG);
  const DARK_SWIRL_URL = 'url("' + DARK_SWIRL_DATA_URL + '")';

  // The fixed background layer owns the only wallpaper image. Panels are
  // translucent veils, avoiding duplicate fixed image layers and edge seams.
  // Applied to wallpaper-backed view roots and their wrappers. This excludes
  // floating surfaces themselves and anything nested inside them.
  const FLOATING_GUARD =
    ':not(:where([class*="popout_" i], [class*="layerContainer" i], [class*="floating" i], [role="dialog"]))' +
    ':not(:where([class*="popout_" i], [class*="layerContainer" i], [class*="floating" i], [role="dialog"]) *)';
  // Prefix tokens reject unselected_/unfocused_ false positives. Explicit
  // compound forms cover the autocomplete/menu token patterns raised in review;
  // ARIA/data states below remain the semantic fallback when Discord renames them.
  const SELECTED_TOKEN = ':is([class^="selected_" i], [class*=" selected_" i], [class*="autocompleteRowSelected_" i])';
  const FOCUSED_TOKEN = ':is([class^="focused_" i], [class*=" focused_" i], [class*="autocompleteRowFocused_" i], [class*="menuItemFocused_" i])';
  const MENU_ITEM = '[role^="menuitem" i]';
  const MENU_FOCUSED_STATE = ':is(' + [MENU_ITEM + FOCUSED_TOKEN, MENU_ITEM + '[aria-selected="true"]', MENU_ITEM + '[data-focused="true"]', MENU_ITEM + '[data-highlighted="true"]', MENU_ITEM + ':focus'].join(', ') + ')';
  const AUTOCOMPLETE_ROWS = ':is([class*="autocompleteRow__"], [class*="autocompleteOption__"], [class*="suggestion__"], [role="option"])';
  const COMPOSER_LISTBOX_ROWS = '[class*="channelTextArea_"] [role="listbox"] [role="option"]';
  const AUTOCOMPLETE_ACTIVE = ':is(' + SELECTED_TOKEN + ', ' + FOCUSED_TOKEN + ', [aria-selected="true"], [data-selected="true"], [data-highlighted="true"], [aria-current="true"], :focus, :focus-visible)';
  const WALLPAPER_MOTION_CSS = C.wallpaperDrift ? `
@keyframes md-wallpaper-drift {
  from { transform: scale(1.01) translate3d(.15%, -.1%, 0); }
  to   { transform: scale(1.045) translate3d(-.35%, .2%, 0); }
}
@media (prefers-reduced-motion: reduce) {
  #dat-theme-wallpaper-bg { animation: none !important; transform: none !important; filter: none !important; }
}
` : '';

  /* ================= PHASE 1: instant ================= */
  const CSS = `
html {
  --md-ink: var(--dt-text); --md-wave: var(--dt-accent);
  --md-duck: var(--dt-highlight); --md-r: ${C.radius}px;
  --md-gold: var(--dt-highlight);
  --md-font-accent: ${C.fontAccent}, Georgia, serif;
  --md-wallpaper: ${SWIRL_URL};
  --font-primary: ${C.fontBody}, "Hiragino Maru Gothic ProN", "Nunito", system-ui, sans-serif !important;
  --font-display: ${C.fontBody}, "Hiragino Maru Gothic ProN", "Nunito", system-ui, sans-serif !important;
  --font-headline: ${C.fontBody}, "Hiragino Maru Gothic ProN", "Nunito", system-ui, sans-serif !important;
  --font-code: ${C.fontCode}, ui-monospace, "SF Mono", Menlo, monospace !important;
}

/* Native Discord color variables are owned exclusively by THEME_ENGINE_CSS.
   This avoids a second hardcoded light palette fighting the active profile. */
/* ---- wallpaper layer: same body-level stacking that was confirmed visible in 2.5.1 ---- */
/* The wallpaper lives on the document/canvas background. Chromium paints the
   canvas background once and keeps it cached; typing or switching views does
   not invalidate it, so the image cannot be skipped mid-repaint. The opaque
   canvas color sits underneath as a permanent fallback. */
html:root {
  /* Literal fallbacks are deliberate. If ever a --dt-* token is missing for a
     frame, the background must resolve to an opaque color, never transparent;
     a transparent root on a transparent Electron window shows the desktop. */
  background-color: var(--dt-canvas, #e9f2fc) !important;
  background-image: var(--md-wallpaper, none), linear-gradient(135deg, var(--dt-canvas, #e9f2fc), var(--dt-surface, #fbfdff)) !important;
  background-position: var(--dt-wallpaper-x, 50%) var(--dt-wallpaper-y, 50%) !important;
  background-size: var(--dt-wallpaper-scale, cover) !important;
  background-repeat: no-repeat !important;
  /* Deliberately no background-attachment: fixed. A viewport-fixed canvas
     background is repainted on large invalidations, which is what dropped it. */
}
html body {
  /* A second opaque wallpaper layer. Both the color and every image layer have
     literal fallbacks, so the body itself can never become transparent. */
  background-color: var(--dt-canvas, #e9f2fc) !important;
  background-image: var(--dt-wallpaper-overlay, none), var(--md-wallpaper, none), linear-gradient(135deg, var(--dt-canvas, #e9f2fc), var(--dt-surface, #fbfdff)) !important;
  background-position: var(--dt-wallpaper-x, 50%) var(--dt-wallpaper-y, 50%) !important;
  background-size: var(--dt-wallpaper-scale, cover) !important;
  background-repeat: no-repeat !important;
  color: var(--dt-text, #232a36) !important;
  font-family: var(--font-primary) !important;
  -webkit-font-smoothing: antialiased;
}
html #app-mount {
  /* Fully transparent: the canvas (html) paints the wallpaper and every app
     panel is a translucent veil over it. No extra wallpaper texture here. */
  background-color: transparent !important;
  background-image: none !important;
}
#app-mount > div${FLOATING_GUARD},
#app-mount [class*="appMount_"]${FLOATING_GUARD},
/* The base_ family also appears on badge typography. Never clear a badge or
   an element Discord explicitly paints inline. Case-insensitive matching
   protects against future class-name casing changes. */
#app-mount [class*="base_"]:not(:where([class*="badge" i])):not(:where([style*="background" i]))${FLOATING_GUARD} {
  background: transparent !important;
}
/* Structural app wrappers must never paint an opaque sheet over the app-mount
   wallpaper during a route transition. Menus, popouts, and dialogs keep their
   own surfaces because this only targets the top-level frame/layers chain. */
#app-mount > div:not(:where([role="dialog"], [class*="popout_" i], [class*="layerContainer" i])),
#app-mount > div > div[class*="appFrame" i],
#app-mount > div > div[class*="layers_" i],
#app-mount [class*="appFrame" i] > div[class*="layers_" i] {
  background-color: transparent !important;
  background-image: none !important;
}
#dat-theme-wallpaper-bg {
  position: fixed !important;
  inset: 0 !important;
  z-index: 0 !important;
  pointer-events: none !important;
  overflow: hidden !important;
  /* Transparent helper: it must not repaint an opaque surface over the canvas
     wallpaper. Its only remaining job is the optional dim overlay below. */
  background-color: transparent !important;
  background-image: none !important;
}
#dat-theme-wallpaper-bg::after {
  content: "" !important;
  position: absolute !important;
  inset: 0 !important;
  background: rgba(0, 0, 0, var(--dt-wallpaper-dim, 0)) !important;
  pointer-events: none !important;
}
/* Legacy full-width settings entry: current releases are keyboard-only. */
#dat-theme-settings-entry { display: none !important; }
${WALLPAPER_MOTION_CSS}
@supports selector(div:has(> *)) {
/* Wallpaper-backed view recovery. Only the immediate, non-floating layout
   wrapper is cleared. A descendant :has() would also match popout/dialog
   ancestors that merely contain a nested thread or mini-chat. */
#app-mount div${FLOATING_GUARD}:has(> [class*="peopleColumn"]),
#app-mount div${FLOATING_GUARD}:has(> [class*="nowPlayingColumn"]),
#app-mount div${FLOATING_GUARD}:has(> [class*="tabBody"]),
#app-mount div${FLOATING_GUARD}:has(> [class*="chatContent"]),
#app-mount div${FLOATING_GUARD}:has(> [class*="pageWrapper"]) {
  background-color: transparent !important;
  background-image: none !important;
}
/* Deeper wrapper recovery is intentionally omitted to keep :has() invalidation bounded. */
}
/* Clear only children that remain in the normal wallpaper-backed view tree.
   A popout/thread nested inside a view keeps its own opaque surface. */
#app-mount [class*="peopleColumn"]${FLOATING_GUARD} > *${FLOATING_GUARD},
#app-mount [class*="peopleColumn"]${FLOATING_GUARD} [class*="scroller"]${FLOATING_GUARD},
#app-mount [class*="peopleList"]${FLOATING_GUARD} > *${FLOATING_GUARD},
#app-mount [class*="tabBody"]${FLOATING_GUARD} > *${FLOATING_GUARD},
#app-mount [class*="nowPlayingColumn"]${FLOATING_GUARD} > *${FLOATING_GUARD},
#app-mount [class*="chatContent"]${FLOATING_GUARD} > *${FLOATING_GUARD},
#app-mount [class*="chatContent"]${FLOATING_GUARD} [class*="scroller"]${FLOATING_GUARD},
#app-mount [class*="pageWrapper"]${FLOATING_GUARD} > *${FLOATING_GUARD} {
  background-color: transparent !important;
  background-image: none !important;
}
/* The Friends tab owns the single backdrop blur; nested columns stay clear. */
#app-mount [class*="nowPlayingColumn"]${FLOATING_GUARD} {
  background: transparent !important;
  background-image: none !important;
  border-left: 1px solid rgba(var(--dt-border-rgb), .13) !important;
  -webkit-backdrop-filter: none !important;
  backdrop-filter: none !important;
}
/* ---- universal gold text outline ---- */
/* -webkit-text-stroke is inherited. Setting it once on the app roots avoids
   an expensive descendant-wide selector matching every Discord node and
   pseudo-element. Text, inputs, menus, badges, and settings inherit it. */
body,
#app-mount,
#dat-theme-settings-overlay {
  -webkit-text-stroke: var(--dt-text-outline-width, 0.2px) var(--dt-text-outline-color, #C9A400) !important;
}
body::before, body::after, body::marker,
#app-mount::before, #app-mount::after, #app-mount::marker,
#dat-theme-settings-overlay::before, #dat-theme-settings-overlay::after {
  -webkit-text-stroke: inherit !important;
}
body, button, input, textarea, select {
  font-family: var(--font-primary) !important;
  -webkit-font-smoothing: antialiased;
}
body :where(input, textarea)::placeholder {
  -webkit-text-stroke: var(--dt-text-outline-width, 0.2px) var(--dt-text-outline-color, #C9A400) !important;
}
body ::selection,
#app-mount ::selection,
#dat-theme-settings-overlay ::selection {
  -webkit-text-stroke: var(--dt-text-outline-width, 0.2px) var(--dt-text-outline-color, #C9A400) !important;
}
/* Raster emoji use one small gold edge because image pixels cannot receive text-stroke. */
#app-mount img.emoji,
#app-mount img[class*="emoji" i],
#app-mount [class*="emoji" i] img,
#app-mount [data-type="emoji"] img {
  filter: drop-shadow(0 0 0.2px var(--dt-text-outline-color, #C9A400)) !important;
}
code, pre, .hljs { font-family: var(--font-code) !important; }

/* ---- panels: translucent veils over one shared fixed wallpaper ---- */
nav[class*="guilds_"] {
  background: var(--dt-panel-sidebar) !important;
  background-image: none !important;
  border-right: 1px solid rgba(var(--dt-border-rgb), .15) !important;
}
nav[class*="guilds_"] [class*="wrapper_"] { transition: opacity 120ms ease; }
nav[class*="guilds_"] [class*="wrapper_"]:hover { opacity: .92; }
[class*="sidebar_"] {
  background: var(--dt-panel-sidebar) !important;
  border-right: 1px solid rgba(var(--dt-border-rgb), .14) !important;
}
[class*="privateChannels_"] { background: transparent !important; }
/* Inner list surfaces must not stack opaque Discord backgrounds over the veil. */
#app-mount [class*="sidebar_"]${FLOATING_GUARD} [class*="scroller_"]${FLOATING_GUARD},
#app-mount [class*="membersWrap_"]${FLOATING_GUARD} [class*="scroller_"]${FLOATING_GUARD},
#app-mount [class*="membersWrap_"]${FLOATING_GUARD} [class*="members_"]${FLOATING_GUARD} {
  background: transparent !important;
  background-image: none !important;
}
[class*="chatContent_"] {
  background: var(--dt-panel-chat) !important;
}
[class*="membersWrap_"] {
  background: var(--dt-panel-members) !important;
  border-left: 1px solid rgba(var(--dt-border-rgb), .13) !important;
}
section[class*="title_"] {
  background: var(--dt-panel-header) !important;
  border-bottom: 1px solid rgba(var(--dt-highlight-rgb), .40) !important;
  box-shadow: 0 4px 18px -12px rgba(var(--dt-accent-rgb), .30);
}
[class*="panels_"] {
  background: var(--dt-panel-user) !important;
  border: 1px solid rgba(var(--dt-highlight-rgb), .38) !important;
  border-radius: calc(var(--md-r) + 4px);
  box-shadow: 0 4px 16px -8px rgba(var(--dt-accent-rgb), .25), inset 0 1px 0 rgba(var(--dt-highlight-rgb), .16);
}
`;

  /* ================= PHASE 2 ================= */
  const CORE_EXTRA_CSS = `
/* Mentions and count badges: gold accents with deliberate contrast.
   Badge fills are restored at app-root specificity so the layout transparency
   wildcard cannot turn them into transparent pills. No aria-label/localization
   assumptions and no guessed mentionBadge/mentionDot class names. */
#app-mount [class*="mentioned_"] {
  background-color: var(--dt-map-mentioned) !important;
  background-image: none !important;
  border-left: 0 !important; /* the ::before marker below is the single left indicator */
  box-shadow: inset 0 0 0 1px var(--dt-map-border-soft) !important;
}
#app-mount [class*="mentioned_"]::before {
  background: var(--dt-highlight) !important;
  opacity: 1 !important;
}
#app-mount :is(.mention, [class~="mention"], [class*="mention_"]) {
  background: var(--dt-map-mention-background) !important;
  /* Preserve Discord's native mention/role foreground color. The universal
     accent-derived text outline remains applied independently. */
  border: 1px solid var(--dt-map-border-soft) !important;
  border-radius: 7px !important;
  font-weight: 700 !important;
  text-decoration: none !important;
  box-shadow: 0 0 0 1px var(--dt-map-highlight-halo) !important;
}
#app-mount :is(.mention, [class~="mention"], [class*="mention_"]):hover {
  background: var(--dt-map-mention-background-hover) !important;
  border-color: var(--dt-map-border-soft) !important;
}
#app-mount :is(.mention, [class~="mention"], [class*="mention_"]):focus-visible {
  outline: 2px solid var(--dt-highlight) !important;
  outline-offset: 2px !important;
}

/* Icon/notification dots intentionally keep their previous pale-gold appearance
   because that treatment looked acceptable in the user's screenshots. Do not
   force opacity: Discord retains control of its native hide/fade states. */
#app-mount [class*="iconBadge_"],
#app-mount [class*="iconBadge_"] * {
  background-color: var(--dt-map-mention-background) !important;
  background-image: none !important;
  color: var(--dt-map-mention-foreground) !important;
}
#app-mount [class*="iconBadge_"] {
  box-shadow: 0 0 0 1.5px rgba(var(--dt-elevated-rgb), .96),
              0 0 0 2.5px var(--dt-map-border-soft) !important;
}

/* Count badges (including ping/mention counts): deep gold fill, white numerals,
   a white keyline and a soft gold halo. Do not force opacity: Discord owns the
   badge's mount/unmount and fade states. Keep the child background transparent
   so the pill is a single solid shape rather than nested painted rectangles. */
#app-mount [class*="numberBadge_"] {
  background-color: var(--dt-map-badge-fill) !important;
  background-image: none !important;
  color: var(--dt-map-badge-foreground) !important;
  font-weight: 700 !important;
  font-size: 12px !important;
  font-variant-numeric: tabular-nums !important;
  text-shadow: 0 1px 1px rgba(var(--dt-text-rgb), .22) !important;
  min-width: 18px !important;
  min-height: 18px !important;
  box-sizing: border-box !important;
  white-space: nowrap !important;
  line-height: 18px !important;
  padding: 0 5px !important;
  border-radius: 999px !important;
  box-shadow: 0 0 0 2px rgba(var(--dt-elevated-rgb), .96),
              0 0 0 4px var(--dt-map-highlight-halo),
              0 1px 8px rgba(var(--dt-text-rgb), .22) !important;
}
#app-mount [class*="numberBadge_"] * {
  background-color: transparent !important;
  background-image: none !important;
  color: var(--dt-map-badge-foreground) !important;
  font-weight: 700 !important;
  font-size: 12px !important;
  font-variant-numeric: tabular-nums !important;
  text-shadow: 0 1px 1px rgba(var(--dt-text-rgb), .22) !important;
}
/* Leave generic text labels (LIVE, NEW, event tags, etc.) to Discord so a
   notification fix cannot flatten unrelated semantic badge colors. */
/* Ordinary unread side-pills remain duck-orange; count/mention badges are gold. */
[class*="isUnread_"] { border-color: var(--md-duck) !important; }
#app-mount [class*="isUnread_"] [class*="unreadPill_" i] {
  background: var(--md-duck) !important;
  color: var(--dt-map-badge-foreground) !important;
}

/* Composer autocomplete: shared row/state selectors avoid repeated selector lists.
   Token-prefix matching is anchored at class-token boundaries, preventing
   unselected_/unfocused_ false positives. */
#app-mount [class*="autocomplete__"] ${AUTOCOMPLETE_ROWS},
#app-mount ${COMPOSER_LISTBOX_ROWS} {
  color: var(--md-ink) !important;
  border-radius: 9px !important;
  transition: background-color 130ms ease, box-shadow 130ms ease !important;
}
#app-mount ${COMPOSER_LISTBOX_ROWS}:hover {
  color: var(--dt-text) !important;
  background-color: rgba(var(--dt-accent-rgb), .19) !important;
  box-shadow: inset 3px 0 0 var(--dt-accent), inset 0 0 0 1px rgba(var(--dt-accent-rgb), .58),
              0 1px 5px rgba(var(--dt-accent-rgb), .10) !important;
}
#app-mount ${COMPOSER_LISTBOX_ROWS}${AUTOCOMPLETE_ACTIVE} {
  color: var(--dt-map-autocomplete-foreground) !important;
  background-color: rgba(var(--dt-highlight-rgb), .27) !important;
  box-shadow: inset 4px 0 0 var(--dt-highlight), inset 0 0 0 1px rgba(var(--dt-elevated-rgb), .58),
              0 1px 7px rgba(var(--dt-text-rgb), .13) !important;
}
#app-mount ${COMPOSER_LISTBOX_ROWS}${AUTOCOMPLETE_ACTIVE} :is(span, p, strong, em, b, i, a, div, button) {
  color: var(--dt-map-autocomplete-foreground) !important;
}
#app-mount ${COMPOSER_LISTBOX_ROWS}:focus-visible {
  outline: 2px solid var(--dt-highlight) !important;
  outline-offset: -2px !important;
}
@media (prefers-reduced-motion: reduce) {
  #app-mount [class*="autocomplete__"] ${AUTOCOMPLETE_ROWS},
  #app-mount ${COMPOSER_LISTBOX_ROWS} {
    transition: none !important;
  }
}

`;

  const EXTRA_CSS = `

/* Friends/chat view veils use app-root specificity so they win over the
   generic shell transparency rules, while floating descendants are excluded. */
#app-mount [class*="tabBody_"]${FLOATING_GUARD} {
  background: var(--dt-panel-friends) !important;
}
#app-mount [class*="peopleColumn_"]${FLOATING_GUARD},
#app-mount [class*="peopleList_"]${FLOATING_GUARD} {
  background: transparent !important;
  background-image: none !important;
  -webkit-backdrop-filter: none !important;
  backdrop-filter: none !important;
}
#app-mount [class*="chatContent_"]${FLOATING_GUARD},
#app-mount [class*="pageWrapper_"]${FLOATING_GUARD} {
  background: var(--dt-panel-chat) !important;
}
#app-mount [class*="peopleColumn_"]${FLOATING_GUARD} > *${FLOATING_GUARD},
#app-mount [class*="peopleList_"]${FLOATING_GUARD} > *${FLOATING_GUARD},
#app-mount [class*="tabBody_"]${FLOATING_GUARD} > *${FLOATING_GUARD} {
  background-color: transparent !important;
}
#app-mount [class*="activeNow_"] { background: transparent !important; }
[class*="searchBar_"] { background: var(--dt-elevated) !important; border: 1px solid rgba(var(--dt-accent-rgb), .18) !important; border-radius: calc(var(--md-r) - 2px) !important; }
[class*="searchBar_"] [class*="searchBar_"] input { background: transparent !important; }
[class*="peopleList_"] [class*="row_"] { border-bottom: 1px solid rgba(var(--dt-accent-rgb), .10) !important; }
[class*="peopleList_"] [class*="row_"]:last-child { border-bottom: none !important; }

[class*="userProfileInner"], [class*="userPopoutInner"], [class*="profilePanel"], [class*="userPanelInner"] {
  background-color: rgba(var(--dt-elevated-rgb), .72) !important;
  -webkit-backdrop-filter: blur(2px) !important;
  backdrop-filter: blur(2px) !important;
}
[class*="interactiveSelected_"] {
  background: rgba(var(--dt-accent-rgb), .18) !important;
  border-radius: calc(var(--md-r) - 2px) !important;
  box-shadow: inset 0 0 0 1px rgba(var(--dt-accent-rgb), .25);
}

/* servers */
[class*="pill_"] [class*="item_"] { background: var(--md-wave) !important; }

/* channel and DM list */
[class*="modeDefault_"]:hover, [class*="modeMuted_"]:hover {
  background: rgba(var(--dt-accent-rgb), .12) !important;
  border-radius: calc(var(--md-r) - 2px);
}
[class*="modeSelected_"] {
  background: rgba(var(--dt-accent-rgb), .18) !important;
  border-radius: calc(var(--md-r) - 2px) !important;
}
[class*="modeSelected_"] { color: var(--md-ink) !important; }
[class*="modeSelected_"] [class*="name_"] { color: var(--md-ink) !important; }
[class*="modeUnread_"] { color: var(--dt-text) !important; font-weight: 700; }
/* Count and label badges are restored below with app-root specificity. */

/* messages */
/* Remove the long pale strips behind author names/timestamps. Discord's
   message header should be an unpainted row over the wallpaper, not a card. */
[class*="messageListItem_"] [class*="header_"],
[class*="messageListItem_"] [class*="headerText_"],
[class*="messageListItem_"] [class*="messageHeader_"],
[class*="messageListItem_"] [class*="headerCozy_"],
[class*="messageListItem_"] [class*="username_"],
[class*="messageListItem_"] [class*="timestamp_"] {
  background: transparent !important;
  background-color: transparent !important;
  background-image: none !important;
  box-shadow: none !important;
  border-color: transparent !important;
}
[class*="messageListItem_"] [class*="header_"]::before,
[class*="messageListItem_"] [class*="header_"]::after,
[class*="messageListItem_"] [class*="headerText_"]::before,
[class*="messageListItem_"] [class*="headerText_"]::after {
  background: transparent !important;
  box-shadow: none !important;
}
[class*="messageListItem_"] > [class*="message_"]:hover { box-shadow: inset 3px 0 0 rgba(var(--dt-accent-rgb), .45); }
[class*="reaction_"] {
  background: var(--dt-elevated) !important;
  border: 1px solid rgba(var(--dt-accent-rgb), .22) !important;
  border-radius: 999px !important;
}
[class*="reactionMe_"] {
  background: rgba(var(--dt-accent-rgb), .16) !important;
  border: 1px solid var(--dt-accent) !important;
}
[class*="embedFull_"] {
  background: var(--dt-elevated) !important;
  border: 1px solid rgba(var(--dt-accent-rgb), .18) !important;
  border-left: 4px solid var(--dt-accent) !important;
  border-radius: var(--md-r) !important;
}
code.inline, .hljs, pre code {
  background: var(--dt-surface) !important;
  color: var(--dt-text) !important;
  border: 1px solid rgba(var(--dt-accent-rgb), .18) !important;
  border-radius: calc(var(--md-r) - 4px) !important;
}

/* message box */
[class*="channelTextArea_"] {
  background: rgba(var(--dt-elevated-rgb), .96) !important;
  border: 1px solid rgba(var(--dt-accent-rgb), .20) !important;
  border-radius: calc(var(--md-r) + 6px) !important;
  box-shadow: 0 6px 22px -10px rgba(var(--dt-accent-rgb), .30);
}
/* menus, popouts, dialogs, tooltips */
[class*="menu_"][role="menu"], [class*="popout_"] {
  background: var(--dt-elevated) !important;
  border: 1px solid rgba(var(--dt-accent-rgb), .22) !important;
  border-radius: calc(var(--md-r) + 2px) !important;
  box-shadow: 0 14px 44px rgba(var(--dt-accent-rgb), .20) !important;
}
[class*="menu_"] ${MENU_FOCUSED_STATE}:not([class*="colorDanger" i]) {
  background: var(--dt-accent) !important;
  color: var(--dt-accent-foreground) !important;
}
[class*="menu_"] ${MENU_FOCUSED_STATE}:not([class*="colorDanger" i]) * { color: var(--dt-accent-foreground) !important; }

[class*="modal_"][role="dialog"], [class*="root_"][role="dialog"] {
  background: var(--dt-elevated) !important;
  border: 1px solid rgba(var(--dt-accent-rgb), .22);
  border-radius: calc(var(--md-r) + 8px) !important;
  box-shadow: 0 24px 70px rgba(var(--dt-accent-rgb), .26) !important;
}
[class*="tooltip_"] {
  background: var(--dt-text) !important;
  color: var(--dt-accent-foreground) !important;
  border-radius: 10px !important;
  box-shadow: 0 6px 20px rgba(var(--dt-text-rgb), .30) !important;
}
[class*="tooltip_"] * { color: var(--dt-accent-foreground) !important; }
[class*="tooltipPointer_"] { display: none !important; }

/* profile cards: unified light surfaces, tamed banner, consistent bio */
[class*="userPopoutOuter"], [class*="userProfileOuterThemed"], [class*="userProfileOuter_"] {
  border-radius: 24px !important;
  border: 1px solid rgba(var(--dt-highlight-rgb), .72) !important;
  box-shadow: 0 0 0 2px rgba(var(--dt-highlight-rgb), .13), 0 18px 56px rgba(var(--dt-accent-rgb), .20) !important;
  overflow: hidden;
}
[class*="userPopoutOuter"] [class*="banner_"],
[class*="userProfileOuterThemed"] [class*="banner_"],
[class*="userProfileOuter_"] [class*="banner_"] {
  position: relative;
  border-bottom: 3px solid var(--md-gold) !important;
  box-shadow: inset 0 -2px 0 rgba(var(--dt-elevated-rgb), .42), 0 2px 8px rgba(var(--dt-highlight-rgb), .18);
}
[class*="userPopoutOuter"] [class*="banner_"] img,
[class*="userProfileOuterThemed"] [class*="banner_"] img,
[class*="userProfileOuter_"] [class*="banner_"] img { opacity: .72 !important; }
[class*="userPopoutOuter"] [class*="banner_"]::after,
[class*="userProfileOuterThemed"] [class*="banner_"]::after,
[class*="userProfileOuter_"] [class*="banner_"]::after {
  content: ""; position: absolute; inset: 0;
  background: linear-gradient(120deg, color-mix(in srgb, var(--dt-surface) 16%, transparent), color-mix(in srgb, var(--dt-canvas) 8%, transparent));
  box-shadow: inset 0 -3px 0 rgba(var(--dt-highlight-rgb), .92);
  pointer-events: none;
}
/* Warm outline on profile banners, not on server icons or avatars. */
[class*="userPopoutOuter"] [class*="banner_"],
[class*="userProfileOuter"] [class*="banner_"] {
  outline: 1px solid rgba(var(--dt-highlight-rgb), .58) !important;
  outline-offset: -1px;
}
[class*="note_"], [class*="note_"] textarea {
  background: var(--dt-elevated) !important;
  color: var(--dt-text) !important;
  font-family: var(--font-primary) !important;
  border: 1px solid rgba(var(--dt-accent-rgb), .18) !important;
  border-radius: 12px !important;
}
[class*="activity_"] {
  background: var(--dt-surface) !important;
  border: 1px solid rgba(var(--dt-accent-rgb), .16) !important;
  border-radius: 12px !important;
}
/* A little gold in the typography: reserved for profile identity and section labels. */
[class*="userPopoutOuter"] [class*="headerName_"],
[class*="userProfileInner"] [class*="headerName_"],
[class*="userPopoutOuter"] [class*="nameTag_"] [class*="username_"],
[class*="userProfileInner"] [class*="nameTag_"] [class*="username_"],
[class*="categoryHeader"], [class*="membersGroup_"] {
  color: var(--dt-highlight-text) !important;
  font-family: var(--md-font-accent) !important;
  font-weight: 600 !important;
}
[class*="categoryHeader"], [class*="membersGroup_"] {
  text-shadow: 0 1px 0 rgba(var(--dt-elevated-rgb), .45);
}
#app-mount [class*="peopleColumn_"] [role="heading"],
#app-mount [class*="activeNow_"] [role="heading"],
#app-mount section[class*="title_"] [class*="name_"] {
  color: var(--dt-highlight-text) !important;
  font-family: var(--md-font-accent) !important;
  font-weight: 600 !important;
}

/* buttons and inputs */
[class*="colorBrand_"][class*="lookFilled_"] {
  background: var(--dt-accent) !important;
  color: var(--dt-accent-foreground) !important;
  border: 1.5px solid rgba(var(--dt-highlight-rgb), .92) !important;
  border-radius: calc(var(--md-r) - 4px) !important;
  box-shadow: inset 0 1px 0 rgba(var(--dt-elevated-rgb), .30), 0 2px 9px rgba(var(--dt-highlight-rgb), .22);
  transition: background-color .18s ease, border-color .18s ease, box-shadow .18s ease, transform .18s ease;
}
[class*="colorBrand_"][class*="lookFilled_"]:hover {
  background: var(--dt-map-accent-hover) !important;
  border-color: var(--dt-highlight) !important;
  box-shadow: inset 0 1px 0 rgba(var(--dt-elevated-rgb), .32), 0 3px 13px rgba(var(--dt-highlight-rgb), .32);
  transform: translateY(-1px);
}
[class*="lookOutlined_"] {
  border: 1px solid rgba(var(--dt-highlight-rgb), .68) !important;
}
[class*="channelTextArea_"]:focus-within {
  border-color: rgba(var(--dt-highlight-rgb), .90) !important;
  box-shadow: 0 0 0 1px rgba(var(--dt-highlight-rgb), .18), 0 6px 26px -8px rgba(var(--dt-accent-rgb), .42) !important;
}
[class*="inputDefault_"], [class*="input_"][type="text"] {
  background: var(--dt-surface);
  border: 1px solid rgba(var(--dt-accent-rgb), .18);
  border-radius: calc(var(--md-r) - 4px) !important;
}

/* Champagne details: readable, consistent, and deliberately absent from the server rail. */
#app-mount [role="tab"][aria-selected="true"] {
  box-shadow: inset 0 -2px 0 rgba(var(--dt-highlight-rgb), .82) !important;
}
#app-mount [class*="modeSelected_"] {
  box-shadow: inset 2px 0 0 rgba(var(--dt-highlight-rgb), .78) !important;
}
#app-mount [class*="searchBar_"]:focus-within,
#app-mount [class*="inputDefault_"]:focus,
#app-mount [class*="input_"]:focus {
  border-color: rgba(var(--dt-highlight-rgb), .78) !important;
  box-shadow: 0 0 0 2px rgba(var(--dt-highlight-rgb), .12) !important;
}

/* finishing */
::selection { background: rgba(var(--dt-selection-rgb), .55); color: var(--dt-text); }
:focus-visible { outline: 2px solid var(--dt-accent); outline-offset: 2px; }
::-webkit-scrollbar { width: 10px; height: 10px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb {
  background: rgba(var(--dt-accent-rgb), .40);
  border-radius: 999px;
  border: 2px solid transparent;
  background-clip: padding-box;
}
`;

  /* ==================================================================
   * DAT THEME 4.1 — SEMANTIC THEME ENGINE
   * The legacy visual CSS remains declarative. This final mapping layer
   * translates editable semantic tokens into Discord's native variables.
   * Editing a profile changes inline custom properties, not this stylesheet.
   * ================================================================== */
  const THEME_ENGINE_ID = 'dat-theme-theme-engine';
  const SETTINGS_STYLE_ID = 'dat-theme-settings-css';
  // Keep the storage key stable; schemaVersion inside the payload controls migration.
  // Promote configurations from the initial 4.0.0 key on first load.
  const CONFIG_KEY = 'dat-theme-config';
  const LEGACY_CONFIG_KEY = 'dat-theme-config-v1';
  const CONFIG_BACKUP_KEY = 'dat-theme-config-preimport';
  const CONFIG_MIGRATION_BACKUP_KEY = 'dat-theme-config-pre-migration';
  const LEGACY_CONFIG_BACKUP_KEY = 'dat-theme-config-v1-preimport';
  const CONFIG_LOAD_RECOVERY_KEY = 'dat-theme-config-pre-load-repair';
  const CONFIG_QUARANTINE_KEY = 'dat-theme-config-quarantine';
  const FONTS_NOTICE_SEEN_KEY = 'dat-theme-fonts-notice-415-seen';

  const BUILTIN_PROFILES = {
    'builtin:porcelain-gold': {
      id: 'builtin:porcelain-gold', kind: 'builtin', revision: '4.1.7', name: 'Porcelain Gold', mode: 'light',
      colors: {
        canvas: '#e9f2fc', surface: '#fbfdff', elevated: '#ffffff', text: '#232a36',
        textSecondary: '#46556f', textSubtle: '#4d5c74', accent: '#4a73c6',
        accentForeground: '#ffffff', selection: '#c5d6f1', border: '#c6d6ec',
        status: '#ed4245', highlight: '#DDBB00'
      },
      veil: { header: 0.46, sidebar: 0.48, chat: 0.26, members: 0.40, friends: 0.28, user: 0.54 },
      wallpaper: { url: '' }
    },
    'builtin:midnight': {
      id: 'builtin:midnight', kind: 'builtin', revision: '4.1.7', name: 'Midnight', mode: 'dark',
      colors: {
        canvas: '#101722', surface: '#1a2433', elevated: '#243145', text: '#eef3fb',
        textSecondary: '#c0cbdb', textSubtle: '#9eacc0', accent: '#DDBB00',
        accentForeground: '#151a23', selection: '#2e3f56', border: '#46566e',
        status: '#ff7378', highlight: '#DDBB00'
      },
      veil: { header: 0.58, sidebar: 0.58, chat: 0.55, members: 0.56, friends: 0.46, user: 0.66 },
      wallpaper: { url: '' }
    },
    'builtin:minimal': {
      id: 'builtin:minimal', kind: 'builtin', revision: '4.1.7', name: 'Minimal', mode: 'light',
      colors: {
        canvas: '#f6f7f9', surface: '#ffffff', elevated: '#fbfcfd', text: '#242831',
        textSecondary: '#5f6672', textSubtle: '#5a6270', accent: '#586a83',
        accentForeground: '#ffffff', selection: '#dbe4f0', border: '#e0e4ea',
        status: '#c7464a', highlight: '#DDBB00'
      },
      veil: { header: 0.48, sidebar: 0.50, chat: 0.28, members: 0.42, friends: 0.32, user: 0.56 },
      wallpaper: { url: '' }
    },
    'builtin:clarity': {
      id: 'builtin:clarity', kind: 'builtin', revision: '4.1.7', name: 'Clarity', mode: 'light',
      colors: {
        canvas: '#f1f7fe', surface: '#fafdff', elevated: '#ffffff', text: '#1c2c45',
        textSecondary: '#3c587c', textSubtle: '#4a6182', accent: '#4269a8',
        accentForeground: '#ffffff', selection: '#cddcef', border: '#cddcef',
        status: '#d64a55', highlight: '#6d8fc2'
      },
      veil: { header: 0.48, sidebar: 0.50, chat: 0.28, members: 0.42, friends: 0.32, user: 0.56 },
      wallpaper: { url: '' }
    },
    // Batman Edition preset. Dark-only by design: charcoal/near-black surfaces, cool
    // neutral text, moon-silver accent. Empty URL = hosted Batman default wallpaper
    // (see getDefaultWallpaperSource). Conservative adjustments: light dim,
    // no blur, no saturation shift. If switched to light mode a clone keeps its own
    // light palette (derived from Porcelain Gold) over the same wallpaper.
    'builtin:batman': {
      id: 'builtin:batman', kind: 'builtin', revision: '4.2.1-batman.1', name: 'Batman', mode: 'dark',
      colors: {
        canvas: '#0b0d11', surface: '#14171d', elevated: '#1c2027', text: '#eceff4',
        textSecondary: '#c3c9d3', textSubtle: '#9ba3b0', accent: '#c8cdd6',
        accentForeground: '#0b0d11', selection: '#323945', border: '#454d5a',
        status: '#ff7378', highlight: '#DDBB00'
      },
      veil: { header: 0.62, sidebar: 0.64, chat: 0.66, members: 0.64, friends: 0.50, user: 0.72 },
      wallpaper: { url: '', brightness: 1, saturation: 1, blur: 0, dim: 0.10, positionX: 50, positionY: 50, scale: 'cover' }
    },
    // Time-locked Catwoman preset (auto 00:00-01:00 local time). Purple-free sleeker black/copper palette.
    // timeLocked presets are excluded from manual pickers; the appearance controller applies them.
    // Palette-only: there is no Catwoman artwork, so this preset uses no wallpaper URL and falls
    // back to the built-in dark background, exactly like Midnight.
    'builtin:catwoman': {
      id: 'builtin:catwoman', kind: 'builtin', timeLocked: true, revision: '4.2.1-batman.3', name: 'Catwoman', mode: 'dark',
      colors: {
        canvas: '#07090a', surface: '#101416', elevated: '#171d20', text: '#f2f5f6',
        textSecondary: '#c3cccf', textSubtle: '#94a0a3', accent: '#d4a256',
        accentForeground: '#0a0c0d', selection: '#2b3639', border: '#3c474b',
        status: '#ff6b6b', highlight: '#7fe3b0'
      },
      veil: { header: 0.60, sidebar: 0.62, chat: 0.64, members: 0.62, friends: 0.48, user: 0.70 },
      wallpaper: { url: '', brightness: 1, saturation: 1, blur: 0, dim: 0.16, positionX: 50, positionY: 45, scale: 'cover' }
    },
    // Time-locked Joker preset (auto 02:00-03:00 local time). Acid green + purple highlights on near-black.
    'builtin:joker': {
      id: 'builtin:joker', kind: 'builtin', timeLocked: true, revision: '4.2.1-batman.3', name: 'Joker', mode: 'dark',
      colors: {
        canvas: '#0d0710', surface: '#160d1b', elevated: '#1f1226', text: '#f5eefb',
        textSecondary: '#c9b8d6', textSubtle: '#ab98b7', accent: '#7dff4d',
        accentForeground: '#071006', selection: '#3d2a4f', border: '#4a3559',
        status: '#ff5c5c', highlight: '#a855f7'
      },
      veil: { header: 0.62, sidebar: 0.64, chat: 0.66, members: 0.64, friends: 0.50, user: 0.72 },
      wallpaper: { url: JOKER_WALLPAPER_URL, brightness: 1, saturation: 1.05, blur: 0, dim: 0.18, positionX: 50, positionY: 45, scale: 'cover' }
    }
  };

  const COLOR_FIELDS = [
    ['canvas', 'Canvas'], ['surface', 'Panels'], ['elevated', 'Elevated surfaces'],
    ['text', 'Primary text'], ['textSecondary', 'Secondary text'], ['textSubtle', 'Subtle text'],
    ['accent', 'Accent'], ['accentForeground', 'Accent foreground'], ['selection', 'Selection'],
    ['border', 'Borders'], ['status', 'Status / danger'], ['highlight', 'Highlight / gold']
  ];
  const VEIL_FIELDS = [
    ['header', 'Header'], ['sidebar', 'Sidebar'], ['chat', 'Chat'],
    ['members', 'Members'], ['friends', 'Friends'], ['user', 'User panel']
  ];
  const THEME_ROOT_SELECTORS = [
    'html', 'html.theme-dark', 'html.theme-light', 'html.theme-darker', 'html.theme-midnight',
    'body', 'body.theme-dark', 'body.theme-light', 'body.theme-darker', 'body.theme-midnight',
    '#app-mount', '#app-mount.theme-dark', '#app-mount.theme-light', '#app-mount.theme-darker',
    '#app-mount.theme-midnight', '#app-mount .theme-dark', '#app-mount .theme-light',
    '#app-mount .theme-darker', '#app-mount .theme-midnight', '.visual-refresh'
  ].join(',\n');

  const DISCORD_THEME_VARIABLES = {
    '--background-base-lowest': '--dt-map-base-lowest',
    '--background-base-lower': '--dt-map-base-lower',
    '--background-base-low': '--dt-map-base-low',
    '--chat-background-default': '--dt-map-chat-background',
    '--background-surface-high': '--dt-map-surface-high',
    '--background-surface-higher': '--dt-map-surface-higher',
    '--background-surface-highest': '--dt-map-surface-highest',
    '--background-mod-subtle': '--dt-map-mod-subtle',
    '--background-mod-normal': '--dt-map-mod-normal',
    '--background-mod-strong': '--dt-map-mod-strong',
    '--background-primary': '--dt-map-primary',
    '--background-secondary': '--dt-map-secondary',
    '--background-secondary-alt': '--dt-map-secondary-alt',
    '--background-tertiary': '--dt-map-tertiary',
    '--background-floating': '--dt-map-floating',
    '--background-nested-floating': '--dt-map-floating',
    '--background-accent': '--dt-map-selection',
    '--background-mobile-primary': '--dt-map-primary',
    '--background-mobile-secondary': '--dt-map-secondary',
    '--deprecated-card-bg': '--dt-map-surface-higher',
    '--deprecated-card-editable-bg': '--dt-map-surface-higher',
    '--deprecated-store-bg': '--dt-map-floating',
    '--background-modifier-hover': '--dt-map-hover',
    '--background-modifier-active': '--dt-map-active',
    '--background-modifier-selected': '--dt-map-selected',
    '--background-modifier-accent': '--dt-map-border-soft',
    '--background-message-hover': '--dt-map-message-hover',
    '--background-mentioned': '--dt-map-mentioned',
    '--background-mentioned-hover': '--dt-map-mentioned-hover',
    '--background-message-highlight': '--dt-map-mentioned',
    '--background-message-highlight-hover': '--dt-map-mentioned-hover',
    '--mention-background': '--dt-map-mention-background',
    '--status-danger': '--dt-status-text',
    '--status-danger-background': '--dt-map-status-soft',
    '--channeltextarea-background': '--dt-map-elevated',
    '--input-background': '--dt-map-input',
    '--modal-background': '--dt-map-floating',
    '--modal-footer-background': '--dt-map-secondary',
    '--menu-item-default-hover-background': '--dt-map-menu-hover',
    '--bg-overlay-1': '--dt-map-overlay-1',
    '--bg-overlay-2': '--dt-map-overlay-2',
    '--bg-overlay-3': '--dt-map-overlay-3',
    '--bg-overlay-4': '--dt-map-overlay-4',
    '--bg-overlay-5': '--dt-map-chat-background',
    '--bg-overlay-6': '--dt-map-overlay-6',
    '--bg-overlay-hover': '--dt-map-hover',
    '--bg-overlay-active': '--dt-map-active',
    '--bg-overlay-selected': '--dt-map-selected',
    '--bg-overlay-floating': '--dt-map-floating',
    '--bg-overlay-app-frame': '--dt-map-chat-background',
    '--bg-overlay-chat': '--dt-map-chat-background',
    '--bg-base-primary': '--dt-map-primary',
    '--bg-base-secondary': '--dt-map-secondary',
    '--bg-base-tertiary': '--dt-map-tertiary',
    '--bg-surface-overlay': '--dt-map-floating',
    '--bg-surface-raised': '--dt-map-surface-higher',
    '--bg-mod-faint': '--dt-map-mod-faint',
    '--bg-mod-subtle': '--dt-map-mod-subtle',
    '--bg-mod-strong': '--dt-map-mod-strong',
    '--text-primary': '--dt-text',
    '--text-tertiary': '--dt-text-subtle',
    '--interactive-icon-default': '--dt-text-secondary',
    '--text-default': '--dt-text',
    '--text-normal': '--dt-text',
    '--text-strong': '--dt-map-text-strong',
    '--text-muted': '--dt-text-secondary',
    '--text-subtle': '--dt-text-subtle',
    '--text-secondary': '--dt-text-secondary',
    '--text-link': '--dt-link-text',
    '--text-brand': '--dt-accent',
    '--header-primary': '--dt-text',
    '--header-secondary': '--dt-text-secondary',
    '--channels-default': '--dt-text-secondary',
    '--channel-icon': '--dt-text-secondary',
    '--interactive-normal': '--dt-text-secondary',
    '--interactive-hover': '--dt-text',
    '--interactive-active': '--dt-text',
    '--interactive-muted': '--dt-text-subtle',
    '--icon-default': '--dt-text-secondary',
    '--icon-muted': '--dt-text-subtle',
    '--brand-360': '--dt-accent',
    '--brand-500': '--dt-accent',
    '--brand-560': '--dt-accent',
    '--brand-600': '--dt-accent',
    '--brand-experiment': '--dt-accent',
    '--brand-experiment-500': '--dt-accent',
    '--brand-experiment-560': '--dt-accent',
    '--bg-brand': '--dt-accent',
    '--control-brand-foreground': '--dt-accent',
    '--control-brand-foreground-new': '--dt-accent',
    '--focus-primary': '--dt-accent',
    '--button-filled-brand-background': '--dt-accent',
    '--button-filled-brand-background-hover': '--dt-map-accent-hover',
    '--button-filled-brand-background-active': '--dt-map-accent-active',
    '--button-filled-brand-text': '--dt-accent-foreground',
    '--border-faint': '--dt-map-border-soft',
    '--border-subtle': '--dt-map-border',
    '--border-normal': '--dt-border',
    '--border-strong': '--dt-map-border-strong',
    '--elevation-stroke': '--dt-map-elevation-stroke',
    '--elevation-low': '--dt-map-elevation-low',
    '--elevation-medium': '--dt-map-elevation-medium',
    '--elevation-high': '--dt-map-elevation-high',
    '--scrollbar-thin-thumb': '--dt-map-scroll-thumb',
    '--scrollbar-thin-track': '--dt-map-scroll-track',
    '--scrollbar-auto-thumb': '--dt-map-scroll-thumb',
    '--scrollbar-auto-track': '--dt-map-scroll-track',
    '--scrollbar-auto-scrollbar-color-thumb': '--dt-map-scroll-thumb',
    '--scrollbar-auto-scrollbar-color-track': '--dt-map-scroll-track',
    '--profile-gradient-primary-color': '--dt-map-surface-higher',
    '--profile-gradient-secondary-color': '--dt-map-selection',
    '--profile-gradient-overlay-color': '--dt-map-surface-higher',
    '--profile-gradient-card-background-color': '--dt-map-floating',
    '--profile-gradient-note-background-color': '--dt-map-floating',
    '--profile-gradient-button-color': '--dt-map-selected',
    '--profile-body-background-color': '--dt-map-floating',
    '--profile-body-background-hover': '--dt-map-secondary',
    '--profile-body-divider-color': '--dt-map-border',
    '--profile-body-border-color': '--dt-map-border',
    '--profile-body-text-color': '--dt-text',
    '--profile-body-header-text-color': '--dt-text'
  };

  const SETTINGS_CSS = `
#dat-theme-settings-overlay {
  position: fixed !important; inset: 0 !important; z-index: 2147483000 !important;
  display: flex !important; align-items: center !important; justify-content: center !important;
  padding: 24px !important; background: rgba(8, 12, 20, .62) !important;
  -webkit-text-stroke: var(--dt-text-outline-width, 0.2px) var(--dt-text-outline-color, #C9A400) !important;
  color: var(--dt-text) !important; font: 14px/1.45 system-ui, sans-serif !important;
}
#dat-theme-settings-overlay[hidden] { display: none !important; }
#dat-theme-settings-dialog {
  width: min(900px, 96vw) !important; max-height: min(850px, 92vh) !important;
  overflow: auto !important;
  background: var(--dt-settings-panel, var(--dt-elevated, #ffffff)) !important;
  background-color: var(--dt-settings-panel, var(--dt-elevated, #ffffff)) !important;
  background-image: none !important; opacity: 1 !important; isolation: isolate !important;
  color: var(--dt-text) !important;
  border: 1px solid var(--dt-border) !important; border-radius: 16px !important;
  box-shadow: 0 24px 80px rgba(0,0,0,.38) !important; padding: 22px !important;
}
#dat-theme-settings-dialog * { box-sizing: border-box !important; }
#dat-theme-settings-dialog h2, #dat-theme-settings-dialog h3 { margin: 0 0 10px !important; color: var(--dt-text) !important; }
#dat-theme-settings-dialog h2 { font-size: 22px !important; }
#dat-theme-settings-dialog h3 { font-size: 15px !important; }
#dat-theme-settings-dialog p { margin: 4px 0 10px !important; color: var(--dt-text-secondary) !important; }
#dat-theme-settings-dialog button, #dat-theme-settings-dialog select,
#dat-theme-settings-dialog input[type="text"], #dat-theme-settings-dialog input[type="url"] {
  font: inherit !important; border: 1px solid var(--dt-border) !important; border-radius: 8px !important;
  padding: 8px 10px !important; background: var(--dt-surface) !important; color: var(--dt-text) !important;
}
#dat-theme-settings-dialog textarea { font: 12px/1.45 var(--font-code) !important; border: 1px solid var(--dt-border) !important; border-radius: 8px !important; padding: 8px 10px !important; background: var(--dt-surface) !important; color: var(--dt-text) !important; width: 100% !important; resize: vertical !important; }
#dat-theme-settings-dialog textarea:focus-visible { outline: 2px solid var(--dt-accent) !important; outline-offset: 2px !important; }
#dat-theme-settings-dialog button { cursor: pointer !important; }
#dat-theme-settings-dialog button:disabled, #dat-theme-settings-dialog input:disabled,
#dat-theme-settings-dialog select:disabled { opacity: .48 !important; cursor: not-allowed !important; }
#dat-theme-settings-dialog button:focus-visible, #dat-theme-settings-dialog input:focus-visible,
#dat-theme-settings-dialog select:focus-visible { outline: 2px solid var(--dt-accent) !important; outline-offset: 2px !important; }
#dat-theme-settings-dialog .dt-top { display:flex !important; justify-content:space-between !important; align-items:center !important; gap:12px !important; margin-bottom:18px !important; }
#dat-theme-settings-dialog .dt-actions { display:flex !important; flex-wrap:wrap !important; gap:8px !important; }
#dat-theme-settings-dialog .dt-section { border-top:1px solid var(--dt-border) !important; padding:16px 0 !important; }
#dat-theme-settings-dialog .dt-grid { display:grid !important; grid-template-columns:repeat(2,minmax(0,1fr)) !important; gap:10px 14px !important; }
#dat-theme-settings-dialog .dt-field { display:flex !important; flex-direction:column !important; gap:5px !important; min-width:0 !important; }
#dat-theme-settings-dialog .dt-color-field { display:grid !important; grid-template-columns:1fr 48px 104px !important; gap:8px !important; align-items:center !important; }
#dat-theme-settings-dialog input[type="color"] { width:48px !important; height:36px !important; padding:2px !important; border:1px solid var(--dt-border) !important; border-radius:7px !important; background:var(--dt-surface) !important; }
#dat-theme-settings-dialog input[type="range"] { width:100% !important; }
#dat-theme-settings-dialog .dt-small { font-size:12px !important; color:var(--dt-text-subtle) !important; }
#dat-theme-settings-dialog .dt-status { min-height:20px !important; color:var(--dt-status) !important; }
#dat-theme-settings-dialog .dt-warning { color:var(--dt-status) !important; }
#dt-action-dialog { position:fixed !important; inset:0 !important; z-index:5 !important; display:flex !important; align-items:center !important; justify-content:center !important; background:rgba(8,12,20,.58) !important; padding:16px !important; }
#dt-action-dialog[hidden] { display:none !important; }
#dt-action-dialog .dt-action-card { width:min(420px,94vw) !important; background:var(--dt-elevated) !important; color:var(--dt-text) !important; border:1px solid var(--dt-border) !important; border-radius:12px !important; padding:18px !important; box-shadow:0 16px 48px rgba(0,0,0,.36) !important; }
#dt-action-dialog .dt-action-card h3 { color:var(--dt-text) !important; margin:0 0 8px !important; }
#dt-action-dialog .dt-action-card p { color:var(--dt-text-secondary) !important; }
#dt-action-dialog .dt-action-card input { width:100% !important; margin:10px 0 !important; border:1px solid var(--dt-border) !important; border-radius:8px !important; background:var(--dt-surface) !important; color:var(--dt-text) !important; padding:10px !important; }
#dt-action-dialog .dt-action-buttons { display:flex !important; flex-wrap:wrap !important; justify-content:flex-end !important; gap:8px !important; margin-top:14px !important; }
@media (max-width: 640px) {
  #dat-theme-settings-overlay { padding:8px !important; }
  #dat-theme-settings-dialog { width:100% !important; max-height:96vh !important; padding:14px !important; }
  #dat-theme-settings-dialog .dt-grid { grid-template-columns:1fr !important; }
  #dat-theme-settings-dialog .dt-color-field { grid-template-columns:1fr 44px 96px !important; }
}
`;

  function deepClone(value) { return JSON.parse(JSON.stringify(value)); }
  function makeDefaultConfig() {
    return {
      schemaVersion: 4,
      preferences: {
        enabled: true,
        settingsShortcut: 'Alt+Shift+T',
        performanceMode: false,
        setupComplete: false,
        loadGoogleFonts: false,
        presetPaletteEnabled: true,
        presetPaletteShortcut: 'Ctrl+Shift+P',
        appearanceMode: 'manual',
        manualProfileId: 'builtin:batman',
        lightProfileId: 'builtin:porcelain-gold',
        darkProfileId: 'builtin:batman',
        schedule: { lightAt: '07:00', darkAt: '19:00' },
        effectsEnabled: true,
        audioMuted: false,
        audioVolume: 0.4,
        audioMuteShortcut: 'Ctrl+Shift+M',
        alfredNotifications: true
      },
      // Kept as a compatibility mirror of the last manually selected profile.
      activeProfileId: 'builtin:batman',
      profiles: {},
      assignments: { servers: {}, dms: {} }
    };
  }
  function sanitizeHex(value, fallback) {
    return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
  }
  function normalizePaletteRecord(rawPalette, fallbackProfile) {
    const palette = rawPalette && typeof rawPalette === 'object' ? rawPalette : {};
    const colors = {};
    const veil = {};
    COLOR_FIELDS.forEach(function (field) {
      colors[field[0]] = sanitizeHex(palette.colors && palette.colors[field[0]], fallbackProfile.colors[field[0]]);
    });
    VEIL_FIELDS.forEach(function (field) {
      const raw = Number(palette.veil && palette.veil[field[0]]);
      veil[field[0]] = Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : fallbackProfile.veil[field[0]];
    });
    return { colors: colors, veil: veil };
  }
  function normalizeUserProfile(profile, id) {
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return null;
    const mode = profile.mode === 'dark' ? 'dark' : 'light';
    const lightBase = BUILTIN_PROFILES['builtin:porcelain-gold'];
    const darkBase = BUILTIN_PROFILES['builtin:midnight'];
    const incomingPalettes = profile.modePalettes && typeof profile.modePalettes === 'object' ? profile.modePalettes : null;
    const legacyCurrent = { colors: profile.colors || {}, veil: profile.veil || {} };
    const lightPalette = normalizePaletteRecord(incomingPalettes && incomingPalettes.light ? incomingPalettes.light : (mode === 'light' ? legacyCurrent : null), lightBase);
    const darkPalette = normalizePaletteRecord(incomingPalettes && incomingPalettes.dark ? incomingPalettes.dark : (mode === 'dark' ? legacyCurrent : null), darkBase);
    const modePalettes = { light: lightPalette, dark: darkPalette };
    const selectedPalette = modePalettes[mode];
    const clean = {
      id: id,
      kind: 'user',
      name: typeof profile.name === 'string' ? profile.name.slice(0, 48) : 'Custom profile',
      mode: mode,
      sourcePresetId: BUILTIN_PROFILES[profile.sourcePresetId] ? profile.sourcePresetId : 'builtin:porcelain-gold',
      colors: deepClone(selectedPalette.colors),
      veil: deepClone(selectedPalette.veil),
      modePalettes: modePalettes,
      wallpaper: { url: '', brightness: 1, saturation: 1, blur: 0, dim: 0, positionX: 50, positionY: 50, scale: 'cover' }
    };
    // Preserve stored URL text even when today's host policy blocks it. Loading
    // must never silently erase a user's setting; application checks policy.
    const url = profile.wallpaper && typeof profile.wallpaper.url === 'string' ? profile.wallpaper.url : '';
    clean.wallpaper.url = url;
    const wallpaperNumber = function (key, fallback, min, max) { const n = Number(profile.wallpaper && profile.wallpaper[key]); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback; };
    clean.wallpaper.brightness = wallpaperNumber('brightness', 1, 0.35, 1.5);
    clean.wallpaper.saturation = wallpaperNumber('saturation', 1, 0, 2);
    clean.wallpaper.blur = wallpaperNumber('blur', 0, 0, 12);
    clean.wallpaper.dim = wallpaperNumber('dim', 0, 0, 0.7);
    clean.wallpaper.positionX = wallpaperNumber('positionX', 50, 0, 100);
    clean.wallpaper.positionY = wallpaperNumber('positionY', 50, 0, 100);
    clean.wallpaper.scale = profile.wallpaper && profile.wallpaper.scale === 'contain' ? 'contain' : 'cover';
    return clean;
  }
  function isPlainRecord(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  }
  function parseScheduleTime(value) {
    if (typeof value !== 'string') return null;
    const match = value.match(/^(?:([01]\d|2[0-3]):([0-5]\d))$/);
    return match ? { hours: Number(match[1]), minutes: Number(match[2]), minutesOfDay: Number(match[1]) * 60 + Number(match[2]) } : null;
  }
  function validateScheduleRecord(schedule) {
    if (!isPlainRecord(schedule)) throw new Error('The appearance schedule must be a plain object.');
    Object.keys(schedule).forEach(function (key) {
      if (key !== 'lightAt' && key !== 'darkAt') throw new Error('Unsupported schedule field: ' + key);
    });
    const light = parseScheduleTime(schedule.lightAt);
    const dark = parseScheduleTime(schedule.darkAt);
    if (!light || !dark) throw new Error('Schedule times must use 24-hour HH:MM format.');
    if (light.minutesOfDay === dark.minutesOfDay) throw new Error('Light and dark schedule times must be different.');
    return true;
  }
  function validateProfilePreference(value, name) {
    if (typeof value !== 'string' || (!BUILTIN_PROFILES[value] && !/^user:[0-9a-f-]{16,64}$/i.test(value))) {
      throw new Error(name + ' must reference a built-in or custom profile.');
    }
    if (BUILTIN_PROFILES[value] && BUILTIN_PROFILES[value].timeLocked) {
      throw new Error(name + ' cannot reference a time-locked mode. Those windows are automatic.');
    }
  }
  function validatePreferencesRecord(preferences) {
    if (!isPlainRecord(preferences)) throw new Error('Preferences must be a plain object.');
    const booleanKeys = ['enabled', 'performanceMode', 'setupComplete', 'loadGoogleFonts', 'presetPaletteEnabled', 'effectsEnabled', 'audioMuted', 'alfredNotifications'];
    booleanKeys.forEach(function (key) {
      if (preferences[key] !== undefined && typeof preferences[key] !== 'boolean') throw new Error('Preference ' + key + ' must be true or false.');
    });
    if (preferences.settingsShortcut !== undefined &&
        (typeof preferences.settingsShortcut !== 'string' || !parseSettingsShortcut(preferences.settingsShortcut))) {
      throw new Error('The settings shortcut is invalid.');
    }
    if (preferences.presetPaletteShortcut !== undefined &&
        (typeof preferences.presetPaletteShortcut !== 'string' || !parseSettingsShortcut(preferences.presetPaletteShortcut))) {
      throw new Error('The preset palette shortcut is invalid.');
    }
    if (preferences.audioMuteShortcut !== undefined &&
        (typeof preferences.audioMuteShortcut !== 'string' || !parseSettingsShortcut(preferences.audioMuteShortcut))) {
      throw new Error('The theme mute shortcut is invalid.');
    }
    if (preferences.appearanceMode !== undefined && ['manual', 'system', 'scheduled'].indexOf(preferences.appearanceMode) === -1) {
      throw new Error('Appearance mode must be manual, system, or scheduled.');
    }
    ['manualProfileId', 'lightProfileId', 'darkProfileId'].forEach(function (key) {
      if (preferences[key] !== undefined) validateProfilePreference(preferences[key], key);
    });
    if (preferences.schedule !== undefined) validateScheduleRecord(preferences.schedule);
    if (preferences.audioVolume !== undefined) {
      if (typeof preferences.audioVolume !== 'number' || !Number.isFinite(preferences.audioVolume) ||
          preferences.audioVolume < 0 || preferences.audioVolume > 1) {
        throw new Error('The theme volume must be a number between 0 and 1.');
      }
    }
    const allowed = new Set(booleanKeys.concat(['settingsShortcut', 'presetPaletteShortcut', 'audioMuteShortcut', 'appearanceMode', 'manualProfileId', 'lightProfileId', 'darkProfileId', 'schedule', 'audioVolume']));
    Object.keys(preferences).forEach(function (key) {
      if (!allowed.has(key) || key === '__proto__' || key === 'constructor' || key === 'prototype') throw new Error('Unsupported preference: ' + key);
    });
    return true;
  }
  function normalizeAssignmentOverrides(rawOverrides) {
    if (rawOverrides === undefined) return { colors: {}, veil: {}, wallpaper: {} };
    if (!isPlainRecord(rawOverrides)) throw new Error('Assignment overrides must be a plain object.');
    const allowedSections = new Set(['colors', 'veil', 'wallpaper']);
    Object.keys(rawOverrides).forEach(function (section) {
      if (!allowedSections.has(section) || section === '__proto__' || section === 'constructor' || section === 'prototype') {
        throw new Error('Unsupported assignment override section: ' + section);
      }
    });
    const clean = { colors: {}, veil: {}, wallpaper: {} };
    if (rawOverrides.colors !== undefined) {
      if (!isPlainRecord(rawOverrides.colors)) throw new Error('Assignment color overrides must be a plain object.');
      Object.keys(rawOverrides.colors).forEach(function (key) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype' ||
            !COLOR_FIELDS.some(function (field) { return field[0] === key; }) ||
            typeof rawOverrides.colors[key] !== 'string' || !/^#[0-9a-f]{6}$/i.test(rawOverrides.colors[key])) {
          throw new Error('Invalid assignment color override: ' + key);
        }
        clean.colors[key] = rawOverrides.colors[key].toLowerCase();
      });
    }
    if (rawOverrides.veil !== undefined) {
      if (!isPlainRecord(rawOverrides.veil)) throw new Error('Assignment veil overrides must be a plain object.');
      Object.keys(rawOverrides.veil).forEach(function (key) {
        const value = rawOverrides.veil[key];
        if (key === '__proto__' || key === 'constructor' || key === 'prototype' ||
            !VEIL_FIELDS.some(function (field) { return field[0] === key; }) ||
            typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
          throw new Error('Invalid assignment veil override: ' + key);
        }
        clean.veil[key] = value;
      });
    }
    if (rawOverrides.wallpaper !== undefined) {
      if (!isPlainRecord(rawOverrides.wallpaper)) throw new Error('Assignment wallpaper overrides must be a plain object.');
      const bounds = { brightness: [0.35, 1.5], saturation: [0, 2], blur: [0, 12], dim: [0, 0.7], positionX: [0, 100], positionY: [0, 100] };
      Object.keys(rawOverrides.wallpaper).forEach(function (key) {
        const value = rawOverrides.wallpaper[key];
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') throw new Error('Invalid wallpaper override key.');
        if (key === 'url') {
          if (typeof value !== 'string' || value.length > 2048) throw new Error('Invalid assignment wallpaper URL.');
          clean.wallpaper.url = value;
        } else if (key === 'scale') {
          if (value !== 'cover' && value !== 'contain') throw new Error('Invalid assignment wallpaper scale.');
          clean.wallpaper.scale = value;
        } else if (bounds[key]) {
          if (typeof value !== 'number' || !Number.isFinite(value) || value < bounds[key][0] || value > bounds[key][1]) throw new Error('Invalid assignment wallpaper setting: ' + key);
          clean.wallpaper[key] = value;
        } else throw new Error('Unsupported assignment wallpaper setting: ' + key);
      });
    }
    return clean;
  }

  function migrateConfigData(raw, options) {
    const config = makeDefaultConfig();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return config;
    const sourceVersion = Number(raw.schemaVersion || 1);
    if (!Number.isInteger(sourceVersion) || sourceVersion < 1 || sourceVersion > 4) {
      throw new Error('This configuration was created by a newer or unsupported Batman Theme version. It has not been overwritten.');
    }
    if (raw.preferences !== undefined) validatePreferencesRecord(raw.preferences);
    const preferences = raw.preferences && typeof raw.preferences === 'object' && !Array.isArray(raw.preferences) ? raw.preferences : {};
    config.preferences.enabled = preferences.enabled !== false;
    config.preferences.settingsShortcut = typeof preferences.settingsShortcut === 'string' ? preferences.settingsShortcut : 'Alt+Shift+T';
    config.preferences.performanceMode = preferences.performanceMode === true;
    config.preferences.setupComplete = preferences.setupComplete === undefined ? true : preferences.setupComplete !== false;
    config.preferences.loadGoogleFonts = preferences.loadGoogleFonts === true;
    config.preferences.presetPaletteEnabled = preferences.presetPaletteEnabled !== false;
    config.preferences.presetPaletteShortcut = typeof preferences.presetPaletteShortcut === 'string' ? preferences.presetPaletteShortcut : 'Ctrl+Shift+P';
    config.preferences.audioMuteShortcut = typeof preferences.audioMuteShortcut === 'string' ? preferences.audioMuteShortcut : 'Ctrl+Shift+M';
    config.preferences.appearanceMode = ['manual', 'system', 'scheduled'].indexOf(preferences.appearanceMode) !== -1 ? preferences.appearanceMode : 'manual';
    if (typeof raw.activeProfileId === 'string') config.activeProfileId = raw.activeProfileId;
    config.preferences.manualProfileId = preferences.manualProfileId || config.activeProfileId;
    config.preferences.lightProfileId = preferences.lightProfileId || 'builtin:porcelain-gold';
    config.preferences.darkProfileId = preferences.darkProfileId || 'builtin:midnight';
    if (preferences.schedule) config.preferences.schedule = { lightAt: preferences.schedule.lightAt, darkAt: preferences.schedule.darkAt };
    config.preferences.effectsEnabled = preferences.effectsEnabled !== false;
    config.preferences.audioMuted = preferences.audioMuted === true;
    config.preferences.alfredNotifications = preferences.alfredNotifications !== false;
    config.preferences.audioVolume = Number.isFinite(Number(preferences.audioVolume)) ? Math.min(1, Math.max(0, Number(preferences.audioVolume))) : 0.4;
    if (raw.profiles && typeof raw.profiles === 'object' && !Array.isArray(raw.profiles)) {
      Object.keys(raw.profiles).slice(0, 100).forEach(function (id) {
        if (!/^user:[0-9a-f-]{16,64}$/i.test(id)) return;
        const normalized = normalizeUserProfile(raw.profiles[id], id);
        if (normalized) config.profiles[id] = normalized;
      });
    }
    if (raw.assignments !== undefined) {
      if (!isPlainRecord(raw.assignments)) throw new Error('Assignments must be a plain object.');
      Object.keys(raw.assignments).forEach(function (kind) {
        if (kind !== 'servers' && kind !== 'dms') throw new Error('Unsupported assignment collection: ' + kind);
      });
      ['servers', 'dms'].forEach(function (kind) {
        const incoming = raw.assignments[kind];
        if (incoming === undefined) return;
        if (!isPlainRecord(incoming) || Object.keys(incoming).length > 1000) throw new Error('Invalid ' + kind + ' assignment list.');
        Object.keys(incoming).forEach(function (id) {
          const item = incoming[id];
          if (!/^\d{5,30}$/.test(id) || !isPlainRecord(item) || typeof item.profileId !== 'string' ||
              (!BUILTIN_PROFILES[item.profileId] && !/^user:[0-9a-f-]{16,64}$/i.test(item.profileId))) {
            throw new Error('Invalid ' + kind + ' assignment entry: ' + id);
          }
          Object.keys(item).forEach(function (key) { if (key !== 'profileId' && key !== 'overrides') throw new Error('Unsupported assignment field: ' + key); });
          const overrides = normalizeAssignmentOverrides(item.overrides);
          config.assignments[kind][id] = { profileId: item.profileId, overrides: overrides };
        });
      });
    }
    if (!(options && options.skipAssignmentReferenceValidation)) validateAssignmentReferences(config);
    ['activeProfileId'].forEach(function (key) {
      if (!BUILTIN_PROFILES[config[key]] && !config.profiles[config[key]]) config[key] = 'builtin:porcelain-gold';
    });
    ['manualProfileId', 'lightProfileId', 'darkProfileId'].forEach(function (key) {
      const fallback = key === 'darkProfileId' ? 'builtin:midnight' : 'builtin:porcelain-gold';
      const candidateId = config.preferences[key];
      const candidateProfile = BUILTIN_PROFILES[candidateId] || config.profiles[candidateId];
      if (!candidateProfile || candidateProfile.timeLocked) config.preferences[key] = key === 'manualProfileId' ? config.activeProfileId : fallback;
    });
    config.activeProfileId = config.preferences.manualProfileId;
    config.schemaVersion = 4;
    return config;
  }
  function createProfileId() {
    try { if (window.crypto && typeof window.crypto.randomUUID === 'function') return 'user:' + window.crypto.randomUUID(); } catch (_) {}
    return 'user:' + Date.now().toString(16) + '-' + Math.random().toString(16).slice(2) + '-' + Math.random().toString(16).slice(2);
  }
  let configLoadError = '';
  let configLoadWarnings = [];
  let configLoadQuarantine = [];
  let configFoundOnDisk = false;

  // Existing stored data is user-owned and may have been written by older
  // releases or interrupted edits. Repair it record-by-record; do not apply the
  // strict all-or-nothing import rules to data already on disk.
  function loadAndRepairConfig(raw) {
    if (!isPlainRecord(raw)) throw new Error('Saved configuration is not a JSON object.');
    const sourceVersion = Number(raw.schemaVersion || 1);
    if (!Number.isInteger(sourceVersion) || sourceVersion < 1 || sourceVersion > 4) {
      throw new Error('This configuration was created by a newer or unsupported Batman Theme version. It has not been overwritten.');
    }
    const warnings = [];
    const quarantine = [];
    let repaired = false;
    function warn(path, reason) {
      warnings.push(path + ': ' + reason);
      quarantine.push({ path: path, reason: reason });
      repaired = true;
    }
    const candidate = Object.assign(Object.create(null), { schemaVersion: sourceVersion, activeProfileId: raw.activeProfileId, profiles: Object.create(null), assignments: Object.assign(Object.create(null), { servers: Object.create(null), dms: Object.create(null) }) });
    Object.keys(raw).forEach(function (key) { if (['schemaVersion', 'preferences', 'activeProfileId', 'profiles', 'assignments'].indexOf(key) === -1) warn(key, 'Unknown top-level configuration field was ignored.'); });

    const allowedPrefs = ['enabled', 'settingsShortcut', 'performanceMode', 'setupComplete', 'floatingSettingsButton', 'loadGoogleFonts', 'presetPaletteEnabled', 'presetPaletteShortcut', 'audioMuteShortcut', 'appearanceMode', 'manualProfileId', 'lightProfileId', 'darkProfileId', 'schedule', 'effectsEnabled', 'audioMuted', 'audioVolume', 'alfredNotifications']; // floatingSettingsButton is accepted as a deprecated legacy field and ignored
    if (raw.preferences !== undefined) {
      if (!isPlainRecord(raw.preferences)) {
        warn('preferences', 'The preferences record was invalid and defaults were used.');
      } else {
        candidate.preferences = Object.create(null);
        Object.keys(raw.preferences).forEach(function (key) {
          if (key === 'floatingSettingsButton') return;
          if (allowedPrefs.indexOf(key) === -1) { warn('preferences.' + key, 'Unknown preference was ignored.'); return; }
          const value = raw.preferences[key];
          if (key === 'settingsShortcut' || key === 'presetPaletteShortcut' || key === 'audioMuteShortcut') {
            if (typeof value !== 'string' || !parseSettingsShortcut(value)) { warn('preferences.' + key, 'Invalid shortcut was ignored.'); return; }
          } else if (key === 'appearanceMode') {
            if (['manual', 'system', 'scheduled'].indexOf(value) === -1) { warn('preferences.' + key, 'Invalid appearance mode was ignored.'); return; }
          } else if (key === 'manualProfileId' || key === 'lightProfileId' || key === 'darkProfileId') {
            try { validateProfilePreference(value, key); } catch (_) { warn('preferences.' + key, 'Invalid profile reference was ignored.'); return; }
          } else if (key === 'schedule') {
            try { validateScheduleRecord(value); } catch (_) { warn('preferences.' + key, 'Invalid schedule was ignored.'); return; }
            candidate.preferences.schedule = { lightAt: value.lightAt, darkAt: value.darkAt };
            return;
          } else if (key === 'audioVolume') {
            if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) { warn('preferences.' + key, 'Invalid theme volume was ignored.'); return; }
          } else if (typeof value !== 'boolean') {
            warn('preferences.' + key, 'Expected a boolean; default was used.'); return;
          }
          candidate.preferences[key] = value;
        });
      }
    }

    if (raw.profiles !== undefined) {
      if (!isPlainRecord(raw.profiles)) {
        warn('profiles', 'The profile catalog was invalid; valid defaults were retained.');
      } else {
        const profileIds = Object.keys(raw.profiles);
        if (profileIds.length > 100) warn('profiles', 'Only the first 100 profile records were considered.');
        profileIds.slice(0, 100).forEach(function (id) {
          if (!/^user:[0-9a-f-]{16,64}$/i.test(id)) { warn('profiles.' + id, 'Invalid profile identifier was ignored.'); return; }
          try {
            const sourceProfile = raw.profiles[id];
            if (!isPlainRecord(sourceProfile)) { warn('profiles.' + id, 'Profile record was not a plain object.'); return; }
            const profilePath = 'profiles.' + id;
            const allowedProfileKeys = ['id', 'kind', 'name', 'mode', 'sourcePresetId', 'colors', 'veil', 'modePalettes', 'wallpaper'];
            Object.keys(sourceProfile).forEach(function (key) { if (allowedProfileKeys.indexOf(key) === -1) warn(profilePath + '.' + key, 'Unknown profile field was ignored.'); });
            if (sourceProfile.name !== undefined && (typeof sourceProfile.name !== 'string' || sourceProfile.name.length > 48)) warn(profilePath + '.name', 'Invalid or overlong profile name was normalized.');
            if (sourceProfile.mode !== undefined && sourceProfile.mode !== 'light' && sourceProfile.mode !== 'dark') warn(profilePath + '.mode', 'Invalid mode was replaced with the light default.');
            if (sourceProfile.sourcePresetId !== undefined && !BUILTIN_PROFILES[sourceProfile.sourcePresetId]) warn(profilePath + '.sourcePresetId', 'Unknown source preset was replaced with Porcelain Gold.');
            function inspectColorRecord(path, record) {
              if (record === undefined) return;
              if (!isPlainRecord(record)) { warn(path, 'Color record was invalid and defaults were used.'); return; }
              Object.keys(record).forEach(function (key) {
                if (!COLOR_FIELDS.some(function (field) { return field[0] === key; }) || typeof record[key] !== 'string' || !/^#[0-9a-f]{6}$/i.test(record[key])) warn(path + '.' + key, 'Unknown or invalid color was replaced with its profile default.');
              });
            }
            function inspectVeilRecord(path, record) {
              if (record === undefined) return;
              if (!isPlainRecord(record)) { warn(path, 'Veil record was invalid and defaults were used.'); return; }
              Object.keys(record).forEach(function (key) {
                const value = record[key];
                if (!VEIL_FIELDS.some(function (field) { return field[0] === key; }) || typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) warn(path + '.' + key, 'Unknown or invalid veil was replaced with its profile default.');
              });
            }
            function inspectPalette(path, palette) {
              if (!isPlainRecord(palette)) { warn(path, 'Mode palette was invalid and defaults were used.'); return; }
              Object.keys(palette).forEach(function (key) { if (key !== 'colors' && key !== 'veil') warn(path + '.' + key, 'Unknown palette field was ignored.'); });
              inspectColorRecord(path + '.colors', palette.colors);
              inspectVeilRecord(path + '.veil', palette.veil);
            }
            inspectColorRecord(profilePath + '.colors', sourceProfile.colors);
            inspectVeilRecord(profilePath + '.veil', sourceProfile.veil);
            if (sourceProfile.modePalettes !== undefined) {
              if (!isPlainRecord(sourceProfile.modePalettes)) warn(profilePath + '.modePalettes', 'Mode palettes record was invalid.');
              else Object.keys(sourceProfile.modePalettes).forEach(function (mode) {
                if (mode !== 'light' && mode !== 'dark') warn(profilePath + '.modePalettes.' + mode, 'Unknown mode palette was ignored.');
                else inspectPalette(profilePath + '.modePalettes.' + mode, sourceProfile.modePalettes[mode]);
              });
            }
            if (sourceProfile.wallpaper !== undefined) {
              if (!isPlainRecord(sourceProfile.wallpaper)) warn(profilePath + '.wallpaper', 'Wallpaper settings record was invalid; defaults were used.');
              else {
                const wallpaperKeys = ['url', 'brightness', 'saturation', 'blur', 'dim', 'positionX', 'positionY', 'scale'];
                Object.keys(sourceProfile.wallpaper).forEach(function (key) { if (wallpaperKeys.indexOf(key) === -1) warn(profilePath + '.wallpaper.' + key, 'Unknown wallpaper setting was ignored.'); });
                const wallpaperUrl = sourceProfile.wallpaper.url;
                if (wallpaperUrl !== undefined && typeof wallpaperUrl !== 'string') warn(profilePath + '.wallpaper.url', 'Non-text wallpaper URL was discarded.');
                else if (wallpaperUrl && !validateWallpaperUrl(wallpaperUrl)) warnings.push(profilePath + '.wallpaper.url: Saved URL is preserved but blocked by the current wallpaper policy.');
                const numericLimits = { brightness: [0.35, 1.5], saturation: [0, 2], blur: [0, 12], dim: [0, 0.7], positionX: [0, 100], positionY: [0, 100] };
                Object.keys(numericLimits).forEach(function (key) {
                  if (sourceProfile.wallpaper[key] === undefined) return;
                  const value = sourceProfile.wallpaper[key], bounds = numericLimits[key];
                  if (typeof value !== 'number' || !Number.isFinite(value) || value < bounds[0] || value > bounds[1]) warn(profilePath + '.wallpaper.' + key, 'Invalid value was clamped or replaced with its default.');
                });
                if (sourceProfile.wallpaper.scale !== undefined && sourceProfile.wallpaper.scale !== 'cover' && sourceProfile.wallpaper.scale !== 'contain') warn(profilePath + '.wallpaper.scale', 'Unknown scaling mode was replaced with cover.');
              }
            }
            const normalized = normalizeUserProfile(sourceProfile, id);
            if (!normalized) { warn(profilePath, 'Profile could not be normalized.'); return; }
            candidate.profiles[id] = normalized;
          } catch (error) {
            warn('profiles.' + id, 'Profile was quarantined: ' + String(error && error.message || error));
          }
        });
      }
    }

    if (raw.assignments !== undefined) {
      if (!isPlainRecord(raw.assignments)) {
        warn('assignments', 'Assignment catalog was invalid and was ignored.');
      } else {
        Object.keys(raw.assignments).forEach(function (kind) {
          if (kind !== 'servers' && kind !== 'dms') warn('assignments.' + kind, 'Unknown assignment collection was ignored.');
        });
        ['servers', 'dms'].forEach(function (kind) {
          const incoming = raw.assignments[kind];
          if (incoming === undefined) return;
          if (!isPlainRecord(incoming)) { warn('assignments.' + kind, 'Assignment collection was invalid and was ignored.'); return; }
          const ids = Object.keys(incoming);
          if (ids.length > 1000) { warn('assignments.' + kind, 'Only the first 1000 assignments were considered.'); }
          ids.slice(0, 1000).forEach(function (id) {
            const item = incoming[id];
            try {
              if (!/^\d{5,30}$/.test(id) || !isPlainRecord(item) || typeof item.profileId !== 'string' ||
                  (!BUILTIN_PROFILES[item.profileId] && !/^user:[0-9a-f-]{16,64}$/i.test(item.profileId))) {
                throw new Error('Invalid assignment identifier or profile reference.');
              }
              Object.keys(item).forEach(function (key) {
                if (key !== 'profileId' && key !== 'overrides') throw new Error('Unknown assignment field: ' + key);
              });
              const normalizedOverrides = normalizeAssignmentOverrides(item.overrides);
              const safeOverrides = Object.assign(Object.create(null), { colors: Object.assign(Object.create(null), normalizedOverrides.colors), veil: Object.assign(Object.create(null), normalizedOverrides.veil), wallpaper: Object.assign(Object.create(null), normalizedOverrides.wallpaper) });
              candidate.assignments[kind][id] = Object.assign(Object.create(null), { profileId: item.profileId, overrides: safeOverrides });
            } catch (error) {
              warn('assignments.' + kind + '.' + id, String(error && error.message || error));
            }
          });
        });
      }
    }

    // Preserve orphaned assignments for repair/recovery. Runtime resolution falls
    // back to the global profile while retaining valid independent overrides.
    ['servers', 'dms'].forEach(function (kind) {
      Object.keys(candidate.assignments[kind]).forEach(function (id) {
        const assignment = candidate.assignments[kind][id];
        if (!BUILTIN_PROFILES[assignment.profileId] && !candidate.profiles[assignment.profileId]) {
          warn('assignments.' + kind + '.' + id, 'Assignment references a missing profile; it was preserved and marked for attention.');
        }
      });
    });

    if (raw.activeProfileId !== undefined && typeof raw.activeProfileId !== 'string') {
      warn('activeProfileId', 'Invalid active profile reference; Porcelain Gold was selected.');
      candidate.activeProfileId = 'builtin:porcelain-gold';
    }
    if (candidate.activeProfileId && !BUILTIN_PROFILES[candidate.activeProfileId] && !candidate.profiles[candidate.activeProfileId]) {
      warn('activeProfileId', 'The selected profile was missing; Porcelain Gold was selected.');
      candidate.activeProfileId = 'builtin:porcelain-gold';
    }

    const config = migrateConfigData(candidate, { skipAssignmentReferenceValidation: true });
    if (sourceVersion < 4) repaired = true;
    return { config: config, warnings: warnings, quarantine: quarantine, repaired: repaired };
  }

  function loadConfig() {
    let saved = '';
    try {
      const current = localStorage.getItem(CONFIG_KEY);
      const legacy = current ? null : localStorage.getItem(LEGACY_CONFIG_KEY);
      saved = current || legacy || '';
      if (saved) {
        configFoundOnDisk = true;
        const parsed = JSON.parse(saved);
        const sourceVersion = Number(parsed && parsed.schemaVersion || 1);
        const result = loadAndRepairConfig(parsed);
        configLoadWarnings = result.warnings;
        configLoadQuarantine = result.quarantine;
        const needsCanonicalWrite = !current || sourceVersion < 4 || result.repaired;
        if (needsCanonicalWrite) {
          // Back up exact original bytes before committing any repaired data.
          // Preserve the legacy key and recovery copy for downgrade/manual restore.
          const priorRecovery = localStorage.getItem(CONFIG_LOAD_RECOVERY_KEY);
          if (priorRecovery && priorRecovery !== saved) localStorage.setItem('dat-theme-config-pre-load-repair-previous', priorRecovery);
          localStorage.setItem(CONFIG_LOAD_RECOVERY_KEY, saved);
          localStorage.setItem(CONFIG_QUARANTINE_KEY, JSON.stringify(configLoadQuarantine));
          if (sourceVersion < 4 || !current) {
            const backupKey = current ? CONFIG_MIGRATION_BACKUP_KEY : LEGACY_CONFIG_BACKUP_KEY;
            localStorage.setItem(backupKey, saved);
            localStorage.setItem(CONFIG_MIGRATION_BACKUP_KEY, saved);
          }
          localStorage.setItem(CONFIG_KEY, JSON.stringify(result.config));
        }
        return result.config;
      }
    } catch (error) {
      configLoadError = String(error && error.message || error || 'Configuration could not be read or safely migrated.');
      if (saved) { try { localStorage.setItem(CONFIG_LOAD_RECOVERY_KEY, saved); } catch (_) {} }
      if (window.console && console.warn) console.warn('[Batman Theme] Saved configuration was not changed; using temporary defaults. Open settings to export the recovery copy or explicitly start fresh.', error);
    }
    return makeDefaultConfig();
  }
  let appConfig = loadConfig();
  let appearanceResolvedProfileId = '';
  let contextResolvedProfile = null;
  let configSaveTimer = 0;
  function persistConfigNow() {
    if (configLoadError) {
      setSettingsStatus('Saved configuration was not loaded: ' + configLoadError + ' Import a replacement explicitly to overwrite it.', true);
      return false;
    }
    try {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(appConfig));
      return true;
    } catch (error) {
      setSettingsStatus('Could not save settings. BetterDiscord plugin storage may be unavailable or full.', true);
      if (window.console && console.warn) console.warn('[Batman Theme] Configuration save failed.', error);
      return false;
    }
  }
  function rollbackStorageValue(key, previousValue, operation) {
    try {
      if (previousValue === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previousValue);
      return true;
    } catch (rollbackError) {
      const message = 'Rollback of ' + key + ' failed during ' + operation + '.';
      recordDiagnosticError('storage-rollback', new Error(message + ' ' + String(rollbackError && rollbackError.message || rollbackError)));
      if (window.console && typeof window.console.warn === 'function') {
        window.console.warn('[Batman Theme] ' + message, rollbackError);
      }
      return false;
    }
  }
  function flushConfigSave() {
    if (configSaveTimer) window.clearTimeout(configSaveTimer);
    configSaveTimer = 0;
    return persistConfigNow();
  }
  function saveConfig() {
    return flushConfigSave();
  }
  function scheduleConfigSave() {
    if (configSaveTimer) window.clearTimeout(configSaveTimer);
    configSaveTimer = window.setTimeout(function () {
      configSaveTimer = 0;
      persistConfigNow();
    }, 250);
  }
  function getProfile(id) {
    return BUILTIN_PROFILES[id] || appConfig.profiles[id] || null;
  }
  function getActiveProfile() {
    if (appearanceResolvedProfile) return appearanceResolvedProfile;
    const preferences = appConfig.preferences || {};
    const selectedId = appearanceResolvedProfileId || preferences.manualProfileId || appConfig.activeProfileId;
    return getProfile(selectedId) || BUILTIN_PROFILES['builtin:porcelain-gold'];
  }
  function getEffectiveProfile() {
    return contextResolvedProfile || getActiveProfile();
  }
  function getEditableProfile() {
    const profile = getActiveProfile();
    return profile.kind === 'user' ? profile : null;
  }
  function hexToRgb(hex) {
    const safe = sanitizeHex(hex, '#000000').slice(1);
    return { r: parseInt(safe.slice(0, 2), 16), g: parseInt(safe.slice(2, 4), 16), b: parseInt(safe.slice(4, 6), 16) };
  }
  function rgba(hex, alpha) {
    const rgb = hexToRgb(hex);
    return 'rgba(' + rgb.r + ', ' + rgb.g + ', ' + rgb.b + ', ' + Math.max(0, Math.min(1, alpha)) + ')';
  }
  function rgbChannels(hex) {
    const rgb = hexToRgb(hex);
    return [rgb.r, rgb.g, rgb.b].join(', ');
  }
  function mixHex(a, b, amount) {
    const x = hexToRgb(a), y = hexToRgb(b);
    const t = Math.max(0, Math.min(1, amount));
    const channel = function (left, right) { return Math.round(left + (right - left) * t).toString(16).padStart(2, '0'); };
    return '#' + channel(x.r, y.r) + channel(x.g, y.g) + channel(x.b, y.b);
  }
  function mixHexChannels(a, b, weights) {
    const x = hexToRgb(a), y = hexToRgb(b);
    const channel = function (left, right, amount) {
      const t = Math.max(0, Math.min(1, amount));
      return Math.round(left + (right - left) * t).toString(16).padStart(2, '0');
    };
    return '#' + channel(x.r, y.r, weights[0]) + channel(x.g, y.g, weights[1]) + channel(x.b, y.b, weights[2]);
  }
  function contrastForeground(background) {
    const dark = '#20242b';
    const light = '#ffffff';
    return contrastRatio(dark, background) >= contrastRatio(light, background) ? dark : light;
  }
  function compositeHex(background, foreground, alpha) {
    return mixHex(background, foreground, Math.max(0, Math.min(1, alpha)));
  }
  function profileContrastSurfaces(profile) {
    const c = profile.colors, v = profile.veil;
    // Only include actual text-bearing surfaces: the base surface/elevated
    // surface and the real header/sidebar/chat/member panels at configured veils.
    // The selection color is included too: Discord paints selected rows with it,
    // so text that only clears 4.5:1 on the panels can still fail on a selection.
    const surfaces = [c.surface, c.elevated, c.selection];
    ['header', 'sidebar', 'chat', 'members'].forEach(function (key) {
      surfaces.push(compositeHex(c.canvas, c.elevated, v[key]));
    });
    return Array.from(new Set(surfaces.map(function (value) { return value.toLowerCase(); })));
  }
  function minimumContrast(foreground, backgrounds) {
    return Math.min.apply(null, backgrounds.map(function (background) { return contrastRatio(foreground, background); }));
  }
  function deriveAccessibleTextColor(preferred, backgrounds, threshold) {
    const targetRatio = threshold || 4.5;
    if (minimumContrast(preferred, backgrounds) >= targetRatio) return preferred;
    const candidates = ['#20242b', '#ffffff'];
    const target = candidates.sort(function (a, b) {
      return minimumContrast(b, backgrounds) - minimumContrast(a, backgrounds);
    })[0];
    if (minimumContrast(target, backgrounds) < targetRatio) return target;
    let low = 0, high = 1, answer = target;
    for (let i = 0; i < 28; i++) {
      const amount = (low + high) / 2;
      const candidate = mixHex(preferred, target, amount);
      if (minimumContrast(candidate, backgrounds) >= targetRatio) { answer = candidate; high = amount; }
      else low = amount;
    }
    return answer;
  }
  function hexToHsl(hex) {
    const rgb = hexToRgb(hex);
    const r = rgb.r / 255, g = rgb.g / 255, b = rgb.b / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = (g - b) / d + (g < b ? 6 : 0); break;
        case g: h = (b - r) / d + 2; break;
        default: h = (r - g) / d + 4; break;
      }
      h /= 6;
    }
    return { h: h, s: s, l: l };
  }
  function hslToHex(h, s, l) {
    let r, g, b;
    if (s === 0) { r = g = b = l; }
    else {
      const hue2rgb = function (p, q, t) {
        if (t < 0) t += 1; if (t > 1) t -= 1;
        if (t < 1/6) return p + (q-p) * 6 * t;
        if (t < 1/2) return q;
        if (t < 2/3) return p + (q-p) * (2/3-t) * 6;
        return p;
      };
      const q = l < 0.5 ? l * (1+s) : l + s - l*s;
      const p = 2*l-q;
      r = hue2rgb(p,q,h+1/3); g = hue2rgb(p,q,h); b = hue2rgb(p,q,h-1/3);
    }
    return '#' + [r,g,b].map(function (value) { return Math.round(value*255).toString(16).padStart(2,'0'); }).join('');
  }
  function deriveAccessibleHighlight(preferred, backgrounds, threshold) {
    const target = threshold || 4.5;
    if (minimumContrast(preferred, backgrounds) >= target) return preferred;
    const hsl = hexToHsl(preferred);
    function searchToward(endpoint) {
      const endColor = hslToHex(hsl.h, hsl.s, endpoint);
      if (minimumContrast(endColor, backgrounds) < target) return null;
      let failing = hsl.l;
      let passing = endpoint;
      for (let i = 0; i < 12; i++) {
        const midpoint = (failing + passing) / 2;
        const candidate = hslToHex(hsl.h, hsl.s, midpoint);
        if (minimumContrast(candidate, backgrounds) >= target) passing = midpoint;
        else failing = midpoint;
      }
      return hslToHex(hsl.h, hsl.s, passing);
    }
    const darker = searchToward(0);
    const lighter = searchToward(1);
    if (darker && lighter) {
      return Math.abs(hexToHsl(darker).l - hsl.l) <= Math.abs(hexToHsl(lighter).l - hsl.l) ? darker : lighter;
    }
    if (darker) return darker;
    if (lighter) return lighter;
    return deriveAccessibleTextColor(preferred, backgrounds, target);
  }
  function deepFreeze(value, seen) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
    const visited = seen || new Set();
    if (visited.has(value)) return value;
    visited.add(value);
    Object.keys(value).forEach(function (key) { deepFreeze(value[key], visited); });
    return Object.freeze(value);
  }

  function deriveAccessibleBadgeFill(fill) {
    const foreground = contrastForeground(fill);
    if (contrastRatio(foreground, fill) >= 4.5) return fill;
    const target = foreground === '#ffffff' ? '#151a23' : '#ffffff';
    let low = 0, high = 1, answer = target;
    for (let i = 0; i < 28; i++) {
      const amount = (low + high) / 2;
      const candidate = mixHex(fill, target, amount);
      if (contrastRatio(foreground, candidate) >= 4.5) { answer = candidate; high = amount; }
      else low = amount;
    }
    return answer;
  }
  function buildContrastAuditUncached(profile) {
    const c = profile.colors;
    const surfaces = profileContrastSurfaces(profile);
    const panelSurfaces = profileContrastSurfaces(profile);
    const badgeFill = deriveAccessibleBadgeFill(c.highlight);
    const badgeForeground = contrastForeground(badgeFill);
    const mentionAlpha = profile.mode === 'dark' ? 0.27 : 0.24;
    const mentionBackgrounds = surfaces.map(function (surface) { return compositeHex(surface, c.highlight, mentionAlpha); });
    const autocompleteBackgrounds = surfaces.map(function (surface) { return compositeHex(surface, c.highlight, 0.27); });
    const selectedBackgrounds = surfaces.map(function (surface) { return compositeHex(surface, c.selection, 0.23); });
    const rows = [];
    function check(label, foreground, backgrounds, preferred, autoAdjusted) {
      const ratio = minimumContrast(foreground, backgrounds);
      rows.push({ label: label, ratio: ratio, pass: ratio >= 4.5, foreground: foreground,
        preferred: preferred || foreground, autoAdjusted: !!autoAdjusted && String(preferred).toLowerCase() !== String(foreground).toLowerCase() });
    }
    check('Primary text / text-bearing panels', c.text, surfaces);
    check('Secondary text / text-bearing panels', c.textSecondary, surfaces);
    check('Subtle text / text-bearing panels', c.textSubtle, surfaces);
    const surfaceHighlight = deriveAccessibleHighlight(c.highlight, [c.surface, c.elevated]);
    const panelHighlight = deriveAccessibleHighlight(c.highlight, panelSurfaces);
    const linkText = deriveAccessibleTextColor(c.accent, surfaces);
    const statusText = deriveAccessibleTextColor(c.status, surfaces);
    check('Links / text-bearing panels', linkText, surfaces, c.accent, true);
    check('Gold headings / surface and elevated', surfaceHighlight, [c.surface, c.elevated], c.highlight, true);
    check('Gold headings / translucent panels', panelHighlight, panelSurfaces, c.highlight, true);
    check('Status text / text-bearing panels', statusText, surfaces, c.status, true);
    check('Accent button foreground / accent fill', c.accentForeground, [c.accent]);
    check('Number badge / derived badge fill', badgeForeground, [badgeFill], c.highlight, true);
    check('Unread pill / derived badge fill', badgeForeground, [badgeFill], c.highlight, true);
    // Discord can assign mention text colors per role/user (including inline
    // styles). Batman Theme deliberately preserves that native color, so it cannot
    // honestly certify one foreground against the mention wash here.
    rows.push({ label: 'Inline mention / native Discord role color', status: 'unverified', pass: null,
      reason: 'Foreground is supplied by Discord per user/role; inspect the live conversation.' });
    check('Autocomplete / composited gold wash', deriveAccessibleTextColor(c.text, autocompleteBackgrounds), autocompleteBackgrounds, c.text, true);
    check('Selected row / composited selection', deriveAccessibleTextColor(c.text, selectedBackgrounds), selectedBackgrounds, c.text, true);
    check('Tooltip / tooltip fill', c.elevated, [c.text]);
    check('Input placeholder / elevated surface', c.textSubtle, [c.elevated]);
    return rows;
  }
  const contrastAuditCache = new Map();
  function profileCacheKey(profile) { return JSON.stringify(profile) + '|performance:' + (appConfig && appConfig.preferences && appConfig.preferences.performanceMode ? '1' : '0'); }
  // A full text-on-surface matrix for the active profile. The audit above checks
  // semantic combinations; this shows every foreground against every surface, so a
  // weak pair (for example subtle text on the selection color) cannot hide.
  function buildContrastMatrixUncached(profile) {
    const c = profile.colors;
    const surfaces = profileContrastSurfaces(profile);
    const foregrounds = [
      { label: 'Primary text', color: c.text },
      { label: 'Secondary text', color: c.textSecondary },
      { label: 'Subtle text', color: c.textSubtle },
      { label: 'Links', color: deriveAccessibleTextColor(c.accent, surfaces) },
      { label: 'Status text', color: deriveAccessibleTextColor(c.status, surfaces) },
      { label: 'Gold headings', color: deriveAccessibleHighlight(c.highlight, [c.surface, c.elevated, c.selection]) }
    ];
    const backgrounds = [
      { label: 'Canvas', color: c.canvas },
      { label: 'Panels', color: c.surface },
      { label: 'Elevated', color: c.elevated },
      { label: 'Selection', color: c.selection }
    ];
    const cells = [];
    foregrounds.forEach(function (fg) {
      backgrounds.forEach(function (bg) {
        const ratio = contrastRatio(fg.color, bg.color);
        cells.push({
          foreground: fg.label, foregroundColor: fg.color,
          background: bg.label, backgroundColor: bg.color,
          ratio: ratio, pass: ratio >= 4.5
        });
      });
    });
    return cells;
  }
  const contrastMatrixCache = new Map();
  function buildContrastMatrix(profile) {
    const key = profileCacheKey(profile);
    if (contrastMatrixCache.has(key)) return contrastMatrixCache.get(key);
    const result = deepFreeze(buildContrastMatrixUncached(profile));
    contrastMatrixCache.set(key, result);
    if (contrastMatrixCache.size > 24) contrastMatrixCache.delete(contrastMatrixCache.keys().next().value);
    return result;
  }
  function buildContrastAudit(profile) {
    const key = profileCacheKey(profile);
    if (contrastAuditCache.has(key)) return contrastAuditCache.get(key);
    const result = deepFreeze(buildContrastAuditUncached(profile));
    contrastAuditCache.set(key, result);
    if (contrastAuditCache.size > 24) contrastAuditCache.delete(contrastAuditCache.keys().next().value);
    return result;
  }

  const lastAppliedRootTokens = Object.create(null);
  const lastAppliedBodyTokens = Object.create(null);
  const lastAppliedRootAttributes = Object.create(null);
  function setRootToken(name, value) {
    const root = document.documentElement;
    if (!root) return;
    const text = String(value);
    lastAppliedRootTokens[name] = text;
    if (root.style.getPropertyValue(name) !== text) root.style.setProperty(name, text);
    // Mirror critical tokens onto the body. Discord occasionally rewrites the
    // root inline style while updating its own theme variables; when that wipes
    // our custom properties, var()-based backgrounds all resolve to transparent
    // and the transparent Electron window shows the desktop. The body copy (and
    // the literal fallbacks in the base rules) keeps the app painted.
    const body = document.body;
    if (body) {
      lastAppliedBodyTokens[name] = text;
      if (body.style.getPropertyValue(name) !== text) body.style.setProperty(name, text);
    }
  }
  function createDiscordThemeValuesUncached(profile) {
    const p = profile;
    const c = p.colors;
    const v = p.veil;
    const dark = p.mode === 'dark';
    const surfaceAlpha = dark ? 0.76 : 0.70;
    const secondaryAlpha = dark ? 0.80 : 0.74;
    const tertiaryAlpha = dark ? 0.84 : 0.78;
    const knownSurfaces = profileContrastSurfaces(p);
    const highlightText = deriveAccessibleHighlight(c.highlight, [c.surface, c.elevated]);
    const highlightPanelText = deriveAccessibleHighlight(c.highlight, knownSurfaces);
    const linkText = deriveAccessibleTextColor(c.accent, knownSurfaces);
    const statusText = deriveAccessibleTextColor(c.status, knownSurfaces);
    const badgeFill = deriveAccessibleBadgeFill(c.highlight);
    const highlightForeground = contrastForeground(badgeFill);
    // Per-channel blends preserve the original 3.5.1 Porcelain base tones
    // while still responding naturally when users edit Canvas/Elevated.
    const paleCanvas = mixHexChannels(c.canvas, c.elevated, [0.143, 0.217, 0.429]); // #e1edfb on Porcelain
    const midCanvas = mixHexChannels(c.canvas, c.elevated, [0.543, 0.609, 1.000]); // #eff6ff
    const highCanvas = mixHexChannels(c.canvas, c.elevated, [0.857, 0.870, 1.000]); // #fafcff
    const tertiaryCanvas = mixHexChannels(c.canvas, c.elevated, [0.314, 0.304, 0.286]); // #e7effa
    const secondaryAlt = mixHexChannels(c.canvas, c.elevated, [0.543, 0.565, 0.714]); // #eff5fd
    const inputSurface = mixHex(c.canvas, c.surface, 0.50);
    const mod = function (alpha) { return rgba(c.selection, alpha); };
    const goldWash = rgba(c.highlight, dark ? 0.20 : 0.18);
    const mentionAlpha = dark ? 0.27 : 0.24;
    // Inline mentions are translucent over a panel, so choose their text
    // against the composited wash rather than the opaque highlight swatch.
    const mentionWashColors = knownSurfaces.map(function (surface) { return mixHex(surface, c.highlight, mentionAlpha); });
    const mentionForeground = deriveAccessibleTextColor(c.text, mentionWashColors);
    const autocompleteWashColors = knownSurfaces.map(function (surface) { return mixHex(surface, c.highlight, 0.27); });
    const autocompleteForeground = deriveAccessibleTextColor(c.text, autocompleteWashColors);
    const selectedWashColors = knownSurfaces.map(function (surface) { return mixHex(surface, c.selection, 0.23); });
    const selectedForeground = deriveAccessibleTextColor(c.text, selectedWashColors);
    const borderSoft = rgba(c.border, dark ? 0.48 : 0.52);
    const wallpaperFilterParts = [];
    const wallpaperBrightness = Number(p.wallpaper && p.wallpaper.brightness !== undefined ? p.wallpaper.brightness : 1);
    const wallpaperSaturation = Number(p.wallpaper && p.wallpaper.saturation !== undefined ? p.wallpaper.saturation : 1);
    const wallpaperBlur = Number(p.wallpaper && p.wallpaper.blur || 0);
    if (Number.isFinite(wallpaperBrightness) && Math.abs(wallpaperBrightness - 1) > 0.001) wallpaperFilterParts.push('brightness(' + wallpaperBrightness + ')');
    if (Number.isFinite(wallpaperSaturation) && Math.abs(wallpaperSaturation - 1) > 0.001) wallpaperFilterParts.push('saturate(' + wallpaperSaturation + ')');
    if (!appConfig.preferences.performanceMode && Number.isFinite(wallpaperBlur) && wallpaperBlur > 0.05) wallpaperFilterParts.push('blur(' + wallpaperBlur + 'px)');
    if (C.wallpaperDrift) wallpaperFilterParts.push('contrast(1.06)');
    const map = {
      '--dt-color-scheme': p.mode,
      '--dt-wallpaper-brightness': String(Number(p.wallpaper && p.wallpaper.brightness !== undefined ? p.wallpaper.brightness : 1)),
      '--dt-wallpaper-saturation': String(Number(p.wallpaper && p.wallpaper.saturation !== undefined ? p.wallpaper.saturation : 1)),
      '--dt-wallpaper-blur': String(Number(p.wallpaper && p.wallpaper.blur !== undefined ? p.wallpaper.blur : 0)) + 'px',
      '--dt-wallpaper-dim': String(Number(p.wallpaper && p.wallpaper.dim !== undefined ? p.wallpaper.dim : 0)),
      '--dt-wallpaper-overlay': Number(p.wallpaper && p.wallpaper.dim || 0) > 0.001 ? 'linear-gradient(rgba(0,0,0,' + Number(p.wallpaper.dim) + '), rgba(0,0,0,' + Number(p.wallpaper.dim) + '))' : 'none',
      '--dt-wallpaper-x': String(Number(p.wallpaper && p.wallpaper.positionX !== undefined ? p.wallpaper.positionX : 50)) + '%',
      '--dt-wallpaper-y': String(Number(p.wallpaper && p.wallpaper.positionY !== undefined ? p.wallpaper.positionY : 50)) + '%',
      '--dt-wallpaper-scale': (p.wallpaper && p.wallpaper.scale === 'contain' ? 'contain' : 'cover'),
      '--dt-wallpaper-filter': wallpaperFilterParts.length ? wallpaperFilterParts.join(' ') : 'none',
      '--dt-canvas': c.canvas, '--dt-surface': c.surface, '--dt-elevated': c.elevated,
      '--dt-text': c.text, '--dt-text-secondary': c.textSecondary, '--dt-text-subtle': c.textSubtle,
      '--dt-accent': c.accent, '--dt-accent-foreground': c.accentForeground,
      '--dt-text-outline-color': TEXT_OUTLINE_COLOR, '--dt-text-outline-width': TEXT_OUTLINE_WIDTH,
      '--dt-settings-panel': c.elevated,
      '--dt-selection': c.selection, '--dt-border': c.border, '--dt-status': c.status, '--dt-highlight': c.highlight,
      '--dt-highlight-foreground': highlightForeground,
      '--dt-highlight-text': highlightText, '--dt-highlight-panel-text': highlightPanelText,
      '--dt-link-text': linkText,
      '--dt-status-text': statusText,
      '--dt-accent-rgb': rgbChannels(c.accent),
      '--dt-highlight-rgb': rgbChannels(c.highlight),
      '--dt-border-rgb': rgbChannels(c.border),
      '--dt-elevated-rgb': rgbChannels(c.elevated),
      '--dt-surface-rgb': rgbChannels(c.surface),
      '--dt-text-rgb': rgbChannels(c.text),
      '--dt-canvas-rgb': rgbChannels(c.canvas),
      '--dt-selection-rgb': rgbChannels(c.selection),
      '--dt-status-rgb': rgbChannels(c.status),
      '--dt-panel-sidebar': rgba(c.elevated, v.sidebar),
      '--dt-panel-chat': rgba(c.elevated, v.chat),
      '--dt-panel-header': rgba(c.elevated, v.header),
      '--dt-panel-members': rgba(c.elevated, v.members),
      '--dt-panel-user': rgba(c.elevated, v.user),
      '--dt-panel-friends': rgba(c.elevated, v.friends),
      '--dt-map-canvas': c.canvas, '--dt-map-elevated': c.elevated,
      '--dt-map-base-lowest': rgba(paleCanvas, dark ? 0.94 : 0.38),
      '--dt-map-base-lower': rgba(midCanvas, dark ? 0.96 : 0.60),
      '--dt-map-base-low': rgba(highCanvas, dark ? 0.98 : 0.72),
      '--dt-map-chat-background': rgba(c.elevated, 0.20),
      '--dt-map-surface-high': c.elevated,
      '--dt-map-surface-higher': rgba(c.surface, surfaceAlpha),
      '--dt-map-surface-highest': rgba(tertiaryCanvas, tertiaryAlpha),
      '--dt-map-mod-subtle': mod(0.07), '--dt-map-mod-normal': mod(0.12), '--dt-map-mod-strong': mod(0.20),
      '--dt-map-primary': rgba(c.elevated, dark ? 0.78 : 0.68), '--dt-map-secondary': rgba(c.surface, secondaryAlpha),
      '--dt-map-secondary-alt': rgba(secondaryAlt, surfaceAlpha), '--dt-map-tertiary': rgba(tertiaryCanvas, tertiaryAlpha),
      '--dt-map-floating': c.elevated, '--dt-map-selection': mod(0.20),
      '--dt-map-hover': mod(0.12), '--dt-map-active': mod(0.18), '--dt-map-selected': mod(0.23),
      '--dt-map-border-soft': borderSoft, '--dt-map-border': rgba(c.border, 0.66),
      '--dt-map-border-strong': rgba(c.border, 0.90), '--dt-map-message-hover': mod(0.08),
      '--dt-map-mentioned': goldWash, '--dt-map-mentioned-hover': rgba(c.highlight, dark ? 0.30 : 0.28),
      '--dt-map-mention-background': rgba(c.highlight, dark ? 0.27 : 0.24),
      '--dt-map-mention-background-hover': rgba(c.highlight, dark ? 0.38 : 0.34),
      '--dt-map-mention-foreground': mentionForeground,
      '--dt-map-autocomplete-foreground': autocompleteForeground,
      '--dt-map-selected-foreground': selectedForeground,
      '--dt-map-highlight-halo': rgba(c.highlight, 0.38),
      '--dt-map-badge-fill': badgeFill,
      '--dt-map-badge-foreground': highlightForeground,
      '--dt-map-status-soft': rgba(c.status, 0.14), '--dt-map-input': rgba(inputSurface, dark ? 0.96 : 0.94),
      '--dt-map-menu-hover': mod(0.19),
      '--dt-map-overlay-1': rgba(c.surface, dark ? 0.76 : 0.76),
      '--dt-map-overlay-2': rgba(c.surface, dark ? 0.82 : 0.82),
      '--dt-map-overlay-3': rgba(c.surface, dark ? 0.88 : 0.88),
      '--dt-map-overlay-4': rgba(c.surface, dark ? 0.92 : 0.92),
      '--dt-map-overlay-5': c.canvas, '--dt-map-overlay-6': c.surface,
      '--dt-map-mod-faint': mod(0.045), '--dt-map-text-strong': c.text,
      '--dt-map-accent-hover': rgba(c.accent, 0.88), '--dt-map-accent-active': rgba(c.accent, 0.76),
      '--dt-map-elevation-stroke': '0 0 0 1px ' + rgba(c.border, 0.48),
      '--dt-map-elevation-low': '0 2px 10px ' + rgba(c.canvas, dark ? 0.55 : 0.10),
      '--dt-map-elevation-medium': '0 6px 22px ' + rgba(c.canvas, dark ? 0.60 : 0.14),
      '--dt-map-elevation-high': '0 14px 44px ' + rgba(c.canvas, dark ? 0.68 : 0.20),
      '--dt-map-scroll-thumb': rgba(c.accent, 0.42), '--dt-map-scroll-track': 'transparent',
      '--dt-gold': c.highlight, '--md-ink': c.text, '--md-wave': c.accent,
      '--md-duck': badgeFill
    };
    return map;
  }
  const themeValuesCache = new Map();
  function createDiscordThemeValues(profile) {
    const key = profileCacheKey(profile);
    if (themeValuesCache.has(key)) return themeValuesCache.get(key);
    const result = deepFreeze(createDiscordThemeValuesUncached(profile));
    themeValuesCache.set(key, result);
    if (themeValuesCache.size > 24) themeValuesCache.delete(themeValuesCache.keys().next().value);
    return result;
  }
  function buildThemeCSS() {
    const declarations = Object.keys(DISCORD_THEME_VARIABLES).map(function (name) {
      return name + ': var(' + DISCORD_THEME_VARIABLES[name] + ') !important;';
    }).join('\n  ');
    return `${THEME_ROOT_SELECTORS} {\n  color-scheme: var(--dt-color-scheme) !important;\n  ${declarations}\n}\n` +
      // The canvas (html) paints the single wallpaper; app containers stay see-through.
      'html { background-color: var(--dt-canvas, #e9f2fc) !important; background-image: var(--md-wallpaper, none), linear-gradient(135deg, var(--dt-canvas, #e9f2fc), var(--dt-surface, #fbfdff)) !important; background-position: var(--dt-wallpaper-x, 50%) var(--dt-wallpaper-y, 50%) !important; background-size: var(--dt-wallpaper-scale, cover) !important; background-repeat: no-repeat !important; }\n' +
      'body { color: var(--dt-text) !important; }\n' +
      'nav[class*="guilds_"] { background: var(--dt-panel-sidebar) !important; border-right-color: var(--dt-border) !important; }\n' +
      '[class*="sidebar_"] { background: var(--dt-panel-sidebar) !important; border-right-color: var(--dt-border) !important; }\n' +
      '[class*="standardSidebarView"] [class*="sidebar_"] { background: var(--dt-map-secondary) !important; border-right-color: var(--dt-border) !important; }\n' +
      '[class*="chatContent_"] { background: var(--dt-panel-chat) !important; }\n' +
      '[class*="pageWrapper_"] { background: var(--dt-panel-chat) !important; }\n' +
      '[class*="nowPlayingColumn_"] { background: var(--dt-panel-friends) !important; border-left-color: var(--dt-border) !important; }\n' +
      '[class*="membersWrap_"] { background: var(--dt-panel-members) !important; border-left-color: var(--dt-border) !important; }\n' +
      'section[class*="title_"] { background: var(--dt-panel-header) !important; border-bottom-color: var(--dt-border) !important; }\n' +
      '[class*="panels_"] { background: var(--dt-panel-user) !important; border-color: var(--dt-highlight) !important; }\n' +
      '#app-mount [class*="tabBody_"] { background: var(--dt-panel-friends) !important; }\n' +
      '#app-mount [class*="searchBar_"] { background: var(--dt-elevated) !important; border-color: var(--dt-border) !important; color: var(--dt-text) !important; }\n' +
      '#app-mount [class*="searchBar_"] input, #app-mount [class*="channelTextArea_"] { color: var(--dt-text) !important; }\n' +
      '#app-mount [class*="userProfileInner"], #app-mount [class*="userPopoutInner"], #app-mount [class*="profilePanel"], #app-mount [class*="userPanelInner"] { background-color: var(--dt-elevated) !important; color: var(--dt-text) !important; }\n' +
      '#app-mount [class*="interactiveSelected_"] { background: var(--dt-map-selected) !important; color: var(--dt-map-selected-foreground) !important; border-color: var(--dt-border) !important; }\n' +
      '#app-mount [class*="modeDefault_"]:hover, #app-mount [class*="modeMuted_"]:hover { background: var(--dt-map-hover) !important; }\n' +
      '#app-mount [class*="modeSelected_"] { background: var(--dt-map-selected) !important; color: var(--dt-map-selected-foreground) !important; }\n' +
      '#app-mount [class*="modeSelected_"] [class*="name_"], #app-mount [class*="modeUnread_"] { color: var(--dt-map-selected-foreground) !important; }\n' +
      '#app-mount [class*="modeMuted_"] { opacity: 1 !important; }\n' +
      '#app-mount [class*="modeMuted_"] [class*="name_"], #app-mount [class*="modeMuted_"] [class*="channelName_"] { color: var(--dt-text-secondary) !important; opacity: 1 !important; filter: none !important; }\n' +
      '#app-mount [class*="modeUnread_"] [class*="name_"], #app-mount [class*="modeUnread_"] [class*="channelName_"] { color: var(--dt-text) !important; opacity: 1 !important; }\n' +
      '#app-mount [class*="containerDefault_"] [class*="name_"], #app-mount [class*="containerDefault_"] [class*="channelName_"], #app-mount [class*="modeMuted_"] [class*="name_"], #app-mount [class*="modeMuted_"] [class*="channelName_"], #app-mount [class*="modeDefault_"] [class*="name_"], #app-mount [class*="modeDefault_"] [class*="channelName_"] { color: var(--dt-text-secondary) !important; opacity: 1 !important; filter: none !important; font-weight: 500 !important; }\n' +
      '#app-mount [class*="modeSelected_"] [class*="name_"], #app-mount [class*="modeSelected_"] [class*="channelName_"] { color: var(--dt-map-selected-foreground) !important; opacity: 1 !important; font-weight: 600 !important; }\n' +
      '#app-mount [class*="modeUnread_"] [class*="name_"], #app-mount [class*="modeUnread_"] [class*="channelName_"] { color: var(--dt-text) !important; opacity: 1 !important; font-weight: 700 !important; }\n' +
      '#app-mount [class*="sidebar_"] a[href*="/channels/"] { color: var(--dt-text-secondary) !important; opacity: 1 !important; filter: none !important; }\n' +
      '#app-mount [class*="sidebar_"] a[href*="/channels/"] :is(span, [class*="name"], [class*="channelName"]) { color: var(--dt-text-secondary) !important; opacity: 1 !important; filter: none !important; }\n' +
      '#app-mount [class*="sidebar_"] a[href*="/channels/"][aria-current="page"], #app-mount [class*="sidebar_"] [aria-current="page"] a[href*="/channels/"] { color: var(--dt-map-selected-foreground) !important; font-weight: 600 !important; }\n' +
      '#app-mount [class*="sidebar_"] [aria-current="page"] a[href*="/channels/"] :is(span, [class*="name"], [class*="channelName"]) { color: var(--dt-map-selected-foreground) !important; }\n' +
      '#app-mount [class*="reaction_"], #app-mount [class*="embedFull_"], #app-mount [class*="channelTextArea_"], #app-mount [class*="inputDefault_"], #app-mount [class*="input_"][type="text"] { background-color: var(--dt-elevated) !important; border-color: var(--dt-border) !important; color: var(--dt-text) !important; }\n' +
      '#app-mount [class*="reactionMe_"] { background: var(--dt-map-selected) !important; border-color: var(--dt-accent) !important; }\n' +
      '#app-mount [class*="mentioned_"] { background-color: var(--dt-map-mentioned) !important; border-left-color: var(--dt-highlight) !important; }\n' +
      '#app-mount :is(.mention, [class~="mention"], [class*="mention_"]) { background: var(--dt-map-mention-background) !important; border-color: var(--dt-highlight) !important; box-shadow: none !important; }\n' +
      '#app-mount :is(.mention, [class~="mention"], [class*="mention_"]):hover { background: var(--dt-map-mention-background-hover) !important; }\n' +
      '#app-mount [class*="isUnread_"] [class*="unreadPill_"] { background: var(--dt-map-badge-fill) !important; color: var(--dt-map-badge-foreground) !important; }\n' +
      '#app-mount [role="tab"][aria-selected="true"] { box-shadow: inset 0 -2px 0 var(--dt-highlight) !important; }\n' +
      '#app-mount [class*="userPopoutOuter"], #app-mount [class*="userProfileOuter"], #app-mount [class*="userProfileOuterThemed"] { border-color: var(--dt-border) !important; box-shadow: 0 0 0 1px var(--dt-map-border-soft) !important; }\n' +
      '#app-mount [class*="banner_"] { border-bottom-color: var(--dt-highlight) !important; outline-color: var(--dt-highlight) !important; }\n' +
      '#app-mount [class*="lookOutlined_"] { border-color: var(--dt-border) !important; }\n' +
      '#app-mount [class*="channelTextArea_"]:focus-within { border-color: var(--dt-accent) !important; box-shadow: 0 0 0 1px var(--dt-map-hover) !important; }\n' +
      'code.inline, .hljs, pre code { background: var(--dt-map-surface-higher) !important; color: var(--dt-text) !important; border-color: var(--dt-border) !important; }\n' +
      '#app-mount [class*="menu_"][role="menu"], #app-mount [class*="popout_"] { background: var(--dt-elevated) !important; border-color: var(--dt-border) !important; color: var(--dt-text) !important; }\n' +
      '#app-mount [class*="menu_"] ' + MENU_FOCUSED_STATE + ':not([class*="colorDanger" i]) { background: var(--dt-accent) !important; color: var(--dt-accent-foreground) !important; }\n' +
      '#app-mount [class*="menu_"] ' + MENU_FOCUSED_STATE + ':not([class*="colorDanger" i]) * { color: var(--dt-accent-foreground) !important; }\n' +
      '#app-mount [class*="modal_"][role="dialog"], #app-mount [class*="root_"][role="dialog"] { background: var(--dt-elevated) !important; border-color: var(--dt-border) !important; color: var(--dt-text) !important; }\n' +
      '#app-mount [class*="tooltip_"] { background: var(--dt-text) !important; color: var(--dt-elevated) !important; }\n' +
      '#app-mount [class*="tooltip_"] * { color: var(--dt-elevated) !important; }\n' +
      '#app-mount [class*="note_"], #app-mount [class*="note_"] textarea, #app-mount [class*="activity_"] { background: var(--dt-map-surface-higher) !important; color: var(--dt-text) !important; border-color: var(--dt-border) !important; }\n' +
      '#app-mount [class*="categoryHeader"], #app-mount [class*="membersGroup_"], #app-mount [class*="headerName_"] { color: var(--dt-highlight-panel-text) !important; }\n' +
      '#app-mount [class*="nameTag_"] [class*="username_"] { color: var(--dt-highlight-text) !important; }\n' +
      '#app-mount [class*="colorBrand_"][class*="lookFilled_"] { background: var(--dt-accent) !important; color: var(--dt-accent-foreground) !important; border-color: var(--dt-highlight) !important; }\n' +
      '#app-mount [class*="colorBrand_"][class*="lookFilled_"]:hover { background: var(--dt-map-accent-hover) !important; }\n' +
      '::selection { background: var(--dt-map-selected) !important; color: var(--dt-map-selected-foreground) !important; }\n' +
      ':focus-visible { outline-color: var(--dt-accent) !important; }\n' +
      '#dat-theme-wallpaper-bg { background-color: transparent !important; background-image: none !important; }\n' +
      'html[data-dt-performance="true"] #app-mount nav[class*="guilds_"], html[data-dt-performance="true"] #app-mount [class*="sidebar_"], html[data-dt-performance="true"] #app-mount [class*="membersWrap_"], html[data-dt-performance="true"] #app-mount section[class*="title_"], html[data-dt-performance="true"] #app-mount [class*="tabBody_"] { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }\n' +
      '';
  }
  const THEME_ENGINE_CSS_BUILT = buildThemeCSS();

  function shortThemeHash(text) {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    return 'dt-' + (hash >>> 0).toString(36);
  }
  function themeTokensMatchRoot(root, values) {
    if (!root || !root.style) return false;
    const names = Object.keys(values);
    for (let i = 0; i < names.length; i++) {
      if (root.style.getPropertyValue(names[i]).trim() !== String(values[names[i]]).trim()) return false;
    }
    return true;
  }
  function applyProfileTheme(profile) {
    if (!document.documentElement) return;
    const selected = profile || getEffectiveProfile();
    const root = document.documentElement;
    const values = createDiscordThemeValues(selected);
    const signature = shortThemeHash(profileCacheKey(selected));
    const performanceMode = !!(appConfig.preferences && appConfig.preferences.performanceMode);
    lastAppliedRootAttributes['data-dt-performance'] = performanceMode ? 'true' : 'false';
    root.setAttribute('data-dt-performance', performanceMode ? 'true' : 'false');
    const domSignature = root.getAttribute('data-dt-theme-signature');
    if (domSignature === signature && themeTokensMatchRoot(root, values)) {
      // Even on the fast path, re-assert the body mirror. The root may have been
      // rewritten by Discord, and setRootToken is a no-op when values match.
      Object.keys(values).forEach(function (name) { setRootToken(name, values[name]); });
      return;
    }
    Object.keys(values).forEach(function (name) { setRootToken(name, values[name]); });
    if (root.style.getPropertyValue('--md-wallpaper') === '') setRootToken('--md-wallpaper', selected.mode === 'dark' ? DARK_SWIRL_URL : SWIRL_URL);
    lastAppliedRootAttributes['data-dt-theme-signature'] = signature;
    root.setAttribute('data-dt-theme-signature', signature);
  }

  let themeApplyFrame = 0;
  let contrastRefreshTimer = 0;
  function scheduleProfileThemeApply(profile) {
    pendingThemeProfile = profile;
    if (themeApplyFrame) return;
    const run = function () {
      themeApplyFrame = 0;
      if (runtimeSurrendered) { pendingThemeProfile = null; return; }
      if (pendingThemeProfile) applyProfileTheme(pendingThemeProfile);
      pendingThemeProfile = null;
    };
    if (typeof requestAnimationFrame === 'function') themeApplyFrame = requestAnimationFrame(run);
    else themeApplyFrame = window.setTimeout(run, 16);
  }
  let pendingThemeProfile = null;
  function scheduleContrastRefresh() {
    if (contrastRefreshTimer) window.clearTimeout(contrastRefreshTimer);
    contrastRefreshTimer = window.setTimeout(function () {
      contrastRefreshTimer = 0;
      if (!runtimeSurrendered) updateContrastSummary();
    }, 180);
  }
  function updateSettingsPreview(profile) {
    if (!settingsOverlay) return;
    const preview = settingsOverlay.querySelector('#dt-preview');
    if (!preview) return;
    preview.style.background = profile.colors.surface;
    preview.style.color = profile.colors.text;
    preview.style.borderColor = profile.colors.border;
    const text = preview.querySelector('p');
    if (text) text.style.setProperty('color', profile.colors.textSecondary, 'important');
    const button = preview.querySelector('button');
    if (button) {
      button.style.setProperty('background', profile.colors.accent, 'important');
      button.style.setProperty('color', profile.colors.accentForeground, 'important');
      button.style.setProperty('border-color', profile.colors.accent, 'important');
    }
  }
  function formatContrastSummary(profile) {
    const rows = buildContrastAudit(profile);
    return rows.map(function (item) {
      if (item.status === 'unverified') return item.label + ': unverified (Discord-controlled foreground)';
      if (item.autoAdjusted) return item.label + ': adjusted ' + item.preferred + ' → ' + item.foreground + ' (' + item.ratio.toFixed(2) + ':1)';
      return item.label + ': ' + item.ratio.toFixed(2) + ':1 ' + (item.pass ? '✓' : '⚠');
    }).join(' · ');
  }
  function updateContrastSummary() {
    if (!settingsOverlay) return;
    const node = settingsOverlay.querySelector('#dt-contrast');
    if (!node) return;
    const profile = getActiveProfile();
    const rows = buildContrastAudit(profile);
    const measured = rows.filter(function (item) { return item.status !== 'unverified'; });
    const unverified = rows.filter(function (item) { return item.status === 'unverified'; });
    const failures = measured.filter(function (item) { return !item.pass; });
    node.textContent = 'Known-pair contrast (' + measured.length + ' measured; ' + unverified.length + ' unverified): ' +
      (failures.length ? failures.length + ' fixed combinations need attention · ' : 'measured combinations pass; derived colors shown as adjusted · ') + formatContrastSummary(profile);
    renderContrastMatrix(profile);
  }
  function renderContrastMatrix(profile) {
    if (!settingsOverlay) return;
    const host = settingsOverlay.querySelector('#dt-contrast-matrix');
    if (!host) return;
    const cells = buildContrastMatrix(profile);
    const backgrounds = [];
    cells.forEach(function (cell) { if (backgrounds.indexOf(cell.background) === -1) backgrounds.push(cell.background); });
    const foregrounds = [];
    cells.forEach(function (cell) { if (foregrounds.indexOf(cell.foreground) === -1) foregrounds.push(cell.foreground); });
    const failing = cells.filter(function (cell) { return !cell.pass; });
    const table = document.createElement('table');
    table.className = 'dt-contrast-table';
    const head = document.createElement('tr');
    const corner = document.createElement('th');
    corner.textContent = 'Text \\ background';
    head.appendChild(corner);
    backgrounds.forEach(function (label) {
      const th = document.createElement('th');
      th.textContent = label;
      head.appendChild(th);
    });
    table.appendChild(head);
    foregrounds.forEach(function (label) {
      const row = document.createElement('tr');
      const th = document.createElement('th');
      th.textContent = label;
      row.appendChild(th);
      backgrounds.forEach(function (background) {
        const cell = cells.filter(function (item) { return item.foreground === label && item.background === background; })[0];
        const td = document.createElement('td');
        if (cell) {
          td.textContent = cell.ratio.toFixed(2) + ':1 ' + (cell.pass ? '\u2713' : '\u26A0');
          td.setAttribute('data-foreground', cell.foreground);
          td.setAttribute('data-background', cell.background);
          td.setAttribute('data-ratio', cell.ratio.toFixed(2));
          td.setAttribute('data-pass', cell.pass ? 'true' : 'false');
          td.title = cell.foregroundColor + ' on ' + cell.backgroundColor;
        }
        row.appendChild(td);
      });
      table.appendChild(row);
    });
    const caption = document.createElement('p');
    caption.className = 'dt-small';
    caption.textContent = 'Contrast matrix: ' + cells.length + ' text-on-surface pairs, ' + failing.length +
      ' below 4.5:1.' + (failing.length ? ' Failing: ' + failing.map(function (cell) { return cell.foreground + ' on ' + cell.background; }).join(', ') + '.' : '');
    host.replaceChildren(table, caption);
  }

  function isBlockedWallpaperHostname(hostname) {
    return !Host || typeof Host.isBlockedWallpaperHostname !== 'function'
      ? true
      : !!Host.isBlockedWallpaperHostname(hostname);
  }
  function validateWallpaperUrl(value) {
    if (typeof value !== 'string' || !value.trim() || value.length > 2048) return '';
    try {
      const url = new URL(value.trim());
      if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return '';
      if (isBlockedWallpaperHostname(url.hostname)) return '';
      url.hash = '';
      return url.href;
    } catch (_) { return ''; }
  }
  function getWallpaperPolicyStatus(value) {
    if (typeof value !== 'string' || !value.trim()) return 'not-set';
    return validateWallpaperUrl(value) ? 'allowed' : 'blocked-policy';
  }

  // Wallpaper request state is declared before any profile operation can call it.
  let bgUrl = '';
  let externalWallpaperAttempt = 0;
  let currentWallpaperChoice = null;
  let externalWallpaperTimer = 0;
  let lastWallpaperLoadMethod = 'none';
  let lastWallpaperAverageLuminance = null;
  const decodedWallpaperCache = new Map();
  let wallpaperRequestStarted = false;
  let wallpaperFallbackTimer = 0;
  let wallpaperSettled = false;
  let wallpaperLoadPending = false;
  let wallpaperDecodePending = false;
  let wallpaperAttempt = 0;
  // The hosted default wallpaper's in-flight Image, tracked so disabling the theme can really stop it.
  let activeDefaultImage = null;

  const MAX_WALLPAPER_BYTES = 8 * 1024 * 1024;
  let wallpaperRequestHandle = null;
  let wallpaperLoadActive = false;
  let activeWallpaperImage = null;
  let pendingWallpaperObjectUrl = '';
  const WALLPAPER_TOTAL_TIMEOUT_MS = 15000;
  function getManagerHttpRequest() {
    return Host && typeof Host.httpRequest === 'function' ? Host.httpRequest : null;
  }
  function readResponseHeader(headers, name) {
    const match = String(headers || '').match(new RegExp('^' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ':\\s*([^\\r\\n]+)', 'im'));
    return match ? match[1].trim() : '';
  }
  const WALLPAPER_REQUEST_TIMEOUT_MS = 10000;
  const WALLPAPER_MAX_REDIRECTS = 3;
  function wallpaperSecurityError(message) { const error = new Error(message); error.security = true; return error; }
  function requestWallpaperBlob(url, onSuccess, onFailure, timeoutBudgetMs) {
    const request = getManagerHttpRequest();
    if (!request) return false;
    const initialUrl = validateWallpaperUrl(url);
    if (!initialUrl) { onFailure(wallpaperSecurityError('Wallpaper host is not allowed. Use a public HTTPS hostname without an IP literal or local address.')); return { abort: function () {} }; }
    let settled = false;
    let activeHandle = null;
    let activeRequestToken = null;
    let redirectCount = 0;
    const startedAt = Date.now();
    const requestBudget = Math.max(1, Math.min(WALLPAPER_REQUEST_TIMEOUT_MS, Number(timeoutBudgetMs) || WALLPAPER_REQUEST_TIMEOUT_MS));
    let totalTimer = 0;
    function clearTotalTimer() { if (totalTimer) window.clearTimeout(totalTimer); totalTimer = 0; }
    function abortActive() { try { if (activeHandle && typeof activeHandle.abort === 'function') activeHandle.abort(); } catch (_) {} }
    function finishFailure(error) {
      if (settled) return;
      settled = true;
      clearTotalTimer();
      if (wallpaperRequestHandle === activeHandle) wallpaperRequestHandle = null;
      onFailure(error instanceof Error ? error : new Error(String(error || 'Desktop HTTPS request failed.')));
    }
    function finishSuccess(blob, finalUrl, mime) {
      if (settled) return;
      settled = true;
      clearTotalTimer();
      if (wallpaperRequestHandle === activeHandle) wallpaperRequestHandle = null;
      onSuccess(blob, finalUrl, mime);
    }
    function requestHop(currentUrl) {
      if (settled) return;
      const requestToken = {};
      activeRequestToken = requestToken;
      activeHandle = null;
      const safeCurrent = validateWallpaperUrl(currentUrl);
      if (!safeCurrent || safeCurrent !== currentUrl) return finishFailure(new Error('A wallpaper redirect destination was rejected by the host policy.'));
      const elapsed = Date.now() - startedAt;
      const remaining = requestBudget - elapsed;
      if (remaining <= 0) return finishFailure(new Error('Desktop HTTPS request exceeded its time budget.'));
      const options = {
        method: 'GET', url: currentUrl, responseType: 'blob', timeout: remaining,
        // Anonymous requests must not include account cookies or credentials.
        anonymous: true, withCredentials: false,
        // Request manual redirect handling. Managers that ignore this are rejected
        // if finalUrl differs, although their intermediate hop may already occur.
        redirect: 'manual',
        headers: { Accept: 'image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp' },
        onload: function (response) {
          if (settled) return;
          try {
            const status = Number(response && response.status);
            const headers = String(response && response.responseHeaders || '');
            if (!response.finalUrl || typeof response.finalUrl !== 'string') throw wallpaperSecurityError('The desktop HTTPS adapter did not expose the requested URL, so redirect safety cannot be verified.');
            const reportedFinalUrl = String(response.finalUrl);
            const safeFinalUrl = validateWallpaperUrl(reportedFinalUrl);
            if (!safeFinalUrl || safeFinalUrl !== currentUrl) throw wallpaperSecurityError('The desktop HTTPS adapter followed a redirect without exposing each hop; refusing the response.');
            if ([301, 302, 303, 307, 308].includes(status)) {
              if (redirectCount >= WALLPAPER_MAX_REDIRECTS) throw wallpaperSecurityError('Wallpaper redirect limit (3) was exceeded.');
              const locationHeader = readResponseHeader(headers, 'location');
              if (!locationHeader) throw wallpaperSecurityError('Wallpaper host returned a redirect without a readable Location header.');
              const next = new URL(locationHeader, currentUrl).href;
              const safeNext = validateWallpaperUrl(next);
              if (!safeNext) throw wallpaperSecurityError('Wallpaper redirect points to an insecure, local, reserved, or IP-literal host.');
              if (safeNext === currentUrl) throw wallpaperSecurityError('Wallpaper redirect loop detected.');
              redirectCount++;
              requestHop(safeNext);
              return;
            }
            if (!(status >= 200 && status < 300)) throw new Error('Image host returned HTTP ' + (status || 'unknown') + '.');
            if (!response.finalUrl || typeof response.finalUrl !== 'string') throw wallpaperSecurityError('The desktop HTTPS adapter did not expose the requested URL, so redirect safety cannot be verified.');
            const headerLength = Number(readResponseHeader(headers, 'content-length'));
            if (Number.isFinite(headerLength) && headerLength > MAX_WALLPAPER_BYTES) throw new Error('Wallpaper exceeds the 8 MB limit.');
            let blob = response.response;
            const contentType = readResponseHeader(headers, 'content-type').split(';')[0].trim();
            if (blob instanceof ArrayBuffer) blob = new Blob([blob], { type: contentType });
            if (ArrayBuffer.isView(blob)) {
              // Respect typed-array offsets; using the whole backing buffer can
              // accidentally include unrelated bytes before/after the image.
              const exactBytes = blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.byteLength);
              blob = new Blob([exactBytes], { type: contentType });
            }
            if (!blob || typeof blob.size !== 'number' || typeof blob.slice !== 'function') throw new Error('Image response was not binary image data.');
            if (!(blob instanceof Blob)) blob = new Blob([blob], { type: blob.type || contentType });
            if (!blob.size || blob.size > MAX_WALLPAPER_BYTES) throw new Error('Wallpaper is empty or exceeds the 8 MB limit.');
            const mime = String(blob.type || contentType).toLowerCase();
            if (!/^image\/(?:jpeg|png|webp|gif|avif|bmp)$/i.test(mime)) throw new Error('Only JPEG, PNG, WebP, GIF, AVIF, and BMP images are supported.');
            finishSuccess(blob, currentUrl, mime);
          } catch (error) { finishFailure(error); }
        },
        onerror: function (error) { finishFailure(error || new Error('Image request failed.')); },
        ontimeout: function () { finishFailure(new Error('Desktop HTTPS request timed out.')); },
        onabort: function () { finishFailure(new Error('Desktop HTTPS request was aborted.')); },
        onprogress: function (progress) {
          const loaded = Number(progress && progress.loaded);
          const total = Number(progress && progress.total);
          if ((Number.isFinite(total) && total > MAX_WALLPAPER_BYTES) || (Number.isFinite(loaded) && loaded > MAX_WALLPAPER_BYTES)) {
            finishFailure(new Error('Wallpaper download exceeded the 8 MB limit.'));
            abortActive();
          }
        }
      };
      try {
        const handle = request(options);
        if (!settled && activeRequestToken === requestToken) {
          activeHandle = handle || null;
          wallpaperRequestHandle = activeHandle;
          if (handle && typeof handle.then === 'function') handle.then(options.onload).catch(finishFailure);
        }
      } catch (error) { finishFailure(error); }
    }
    totalTimer = window.setTimeout(function () {
      finishFailure(new Error('Desktop HTTPS request exceeded its time budget.'));
      abortActive();
    }, requestBudget);
    requestHop(initialUrl);
    return { abort: function () { finishFailure(new Error('Wallpaper request was cancelled.')); abortActive(); } };
  }
  function sampleWallpaperAverageLuminance(image) {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 32; canvas.height = 18;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) return null;
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let total = 0, count = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 16) continue;
        const channels = [pixels[i], pixels[i + 1], pixels[i + 2]].map(function (value) {
          const x = value / 255;
          return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
        });
        total += 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
        count++;
      }
      return count ? total / count : null;
    } catch (_) { return null; }
  }
  function updateWallpaperCancelButton() {
    const button = settingsOverlay && settingsOverlay.querySelector('#dt-wallpaper-cancel');
    if (button) button.disabled = !wallpaperLoadActive;
  }
  function cancelCurrentWallpaperLoad(message) {
    if (!wallpaperLoadActive && !wallpaperRequestHandle && !externalWallpaperTimer) return false;
    externalWallpaperAttempt++;
    if (externalWallpaperTimer) window.clearTimeout(externalWallpaperTimer);
    externalWallpaperTimer = 0;
    if (wallpaperRequestHandle && typeof wallpaperRequestHandle.abort === 'function') {
      try { wallpaperRequestHandle.abort(); } catch (_) {}
    }
    wallpaperRequestHandle = null;
    if (activeWallpaperImage) {
      try { activeWallpaperImage.onload = null; activeWallpaperImage.onerror = null; activeWallpaperImage.src = ''; } catch (_) {}
      activeWallpaperImage = null;
    }
    if (pendingWallpaperObjectUrl) {
      try { URL.revokeObjectURL(pendingWallpaperObjectUrl); } catch (_) {}
      pendingWallpaperObjectUrl = '';
    }
    wallpaperLoadActive = false;
    lastWallpaperLoadMethod = 'cancelled';
    updateWallpaperCancelButton();
    if (message !== false) setSettingsStatus(message || 'Wallpaper loading cancelled. The previous wallpaper was kept.', true);
    return true;
  }
  // Which wallpaper a profile with NO custom URL uses:
  //   Batman preset and anything cloned from it (any color mode) -> Batman WebP
  //   other light profiles                                        -> legacy desktop.jpeg
  //   other dark profiles (Midnight and clones)                   -> built-in SVG (url '')
  // A custom wallpaper URL on the profile is handled before this is consulted.
  function getDefaultWallpaperSource(profile) {
    if (profile && (profile.id === BATMAN_PRESET_ID || profile.sourcePresetId === BATMAN_PRESET_ID)) return { kind: 'batman', url: BATMAN_WALLPAPER_URL };
    if (profile && profile.mode === 'dark') return { kind: 'svg', url: '' };
    return { kind: 'legacy-light', url: LEGACY_LIGHT_WALLPAPER_URL };
  }
  function setProfileWallpaper(url, force) {
    const hasRequestedUrl = typeof url === 'string' && url.trim().length > 0;
    const normalized = hasRequestedUrl ? validateWallpaperUrl(url) : '';
    if (hasRequestedUrl && !normalized) {
      // Preserve the stored value and the currently displayed wallpaper. Never
      // reinterpret a blocked URL as a built-in choice or erase it on load.
      const blockedChoice = '__blocked__:' + url;
      if (!force && currentWallpaperChoice === blockedChoice) return false;
      currentWallpaperChoice = blockedChoice;
      cancelCurrentWallpaperLoad(false);
      // The previous wallpaper stays visible, so a pending default (Batman/legacy) request must not
      // be allowed to replace it later: really cancel it, not just make its callbacks stale.
      cancelDefaultWallpaperLoad();
      lastWallpaperLoadMethod = 'blocked-policy';
      lastWallpaperAverageLuminance = null;
      setSettingsStatus('This saved wallpaper URL is blocked by the current security policy. It has been preserved in your profile and was not fetched; the previous wallpaper remains visible.', true);
      refreshSettingsUI();
      return false;
    }
    // The de-duplication key includes which default source applies so switching
    // between profiles that share a color mode (Midnight <-> Batman) still repaints.
    const defaultSource = getDefaultWallpaperSource(getEffectiveProfile());
    const choice = normalized || ('__builtin__:' + getEffectiveProfile().mode + ':' + defaultSource.kind);
    if (!force && choice === currentWallpaperChoice) return true;
    currentWallpaperChoice = choice;
    cancelCurrentWallpaperLoad(false);
    // A different wallpaper choice supersedes any pending default (hosted) request or decode.
    // Invalidates the attempt first, then detaches and releases the image.
    cancelDefaultWallpaperLoad();
    externalWallpaperAttempt++;
    const attempt = externalWallpaperAttempt;
    if (!enabled) {
      wallpaperAttempt++; clearWallpaperTimer();
      wallpaperRequestStarted = false; wallpaperSettled = false;
      wallpaperLoadPending = false; wallpaperDecodePending = false;
      return true;
    }
    if (!normalized) {
      bgUrl = '';
      lastWallpaperLoadMethod = 'built-in-' + getEffectiveProfile().mode;
      lastWallpaperAverageLuminance = null;
      paintBg();
      wallpaperAttempt++;
      clearWallpaperTimer();
      wallpaperLoadPending = false;
      wallpaperDecodePending = false;
      wallpaperLoadActive = false;
      updateWallpaperCancelButton();
      const hostedDefault = !!defaultSource.url;
      wallpaperRequestStarted = !hostedDefault;
      wallpaperSettled = !hostedDefault;
      if (enabled && hostedDefault) loadWallpaper();
      return true;
    }
    wallpaperAttempt++;
    clearWallpaperTimer();
    wallpaperLoadPending = false; wallpaperDecodePending = false; wallpaperRequestStarted = true;
    const cached = decodedWallpaperCache.get(normalized);
    if (cached) {
      cached.used = Date.now();
      bgUrl = cached.objectUrl || normalized;
      lastWallpaperLoadMethod = cached.method || 'decoded-cache';
      lastWallpaperAverageLuminance = cached.averageLuminance === undefined ? null : cached.averageLuminance;
      wallpaperLoadActive = false;
      updateWallpaperCancelButton();
      paintBg();
      if (lastWallpaperAverageLuminance !== null && lastWallpaperAverageLuminance > 0.68 && getEffectiveProfile().veil.chat < 0.45) {
        setSettingsStatus('Wallpaper applied. It is quite bright; consider increasing the chat dim/veil for readability.', true);
      }
      return true;
    }

    const deadline = Date.now() + WALLPAPER_TOTAL_TIMEOUT_MS;
    wallpaperLoadActive = true;
    updateWallpaperCancelButton();
    function remainingBudget() { return Math.max(0, deadline - Date.now()); }
    function failFinal(error) {
      if (attempt !== externalWallpaperAttempt || !isRuntimeOwner()) return;
      if (externalWallpaperTimer) window.clearTimeout(externalWallpaperTimer);
      externalWallpaperTimer = 0;
      externalWallpaperAttempt++; // invalidate all late manager/decode callbacks
      wallpaperLoadActive = false;
      wallpaperRequestHandle = null;
      if (activeWallpaperImage) { try { activeWallpaperImage.onload = null; activeWallpaperImage.onerror = null; } catch (_) {} activeWallpaperImage = null; }
      if (pendingWallpaperObjectUrl) { try { URL.revokeObjectURL(pendingWallpaperObjectUrl); } catch (_) {} pendingWallpaperObjectUrl = ''; }
      lastWallpaperLoadMethod = 'failed';
      lastWallpaperAverageLuminance = null;
      recordDiagnosticError('wallpaper', error || new Error('Image could not be loaded or decoded.'));
      updateWallpaperCancelButton();
      setSettingsStatus('That image could not be loaded within 15 seconds. The previous wallpaper was kept. ' + String(error && error.message || ''), true);
    }
    externalWallpaperTimer = window.setTimeout(function () {
      if (attempt !== externalWallpaperAttempt) return;
      // Invalidate callbacks before aborting the desktop request; some transports
      // synchronously invoke onabort from abort().
      externalWallpaperAttempt++;
      const activeHandle = wallpaperRequestHandle;
      wallpaperRequestHandle = null;
      if (activeHandle && typeof activeHandle.abort === 'function') { try { activeHandle.abort(); } catch (_) {} }
      if (activeWallpaperImage) { try { activeWallpaperImage.onload = null; activeWallpaperImage.onerror = null; activeWallpaperImage.src = ''; } catch (_) {} activeWallpaperImage = null; }
      if (pendingWallpaperObjectUrl) { try { URL.revokeObjectURL(pendingWallpaperObjectUrl); } catch (_) {} pendingWallpaperObjectUrl = ''; }
      externalWallpaperTimer = 0;
      wallpaperLoadActive = false;
      lastWallpaperLoadMethod = 'timeout';
      lastWallpaperAverageLuminance = null;
      recordDiagnosticError('wallpaper', new Error('Overall wallpaper load deadline reached after 15 seconds.'));
      updateWallpaperCancelButton();
      setSettingsStatus('Wallpaper loading exceeded the 15-second total limit. The previous wallpaper was kept.', true);
    }, WALLPAPER_TOTAL_TIMEOUT_MS);

    function cacheSuccess(image, renderUrl, objectUrl, method) {
      if (attempt !== externalWallpaperAttempt || !isRuntimeOwner()) {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        return;
      }
      if (externalWallpaperTimer) window.clearTimeout(externalWallpaperTimer);
      externalWallpaperTimer = 0;
      wallpaperLoadActive = false;
      activeWallpaperImage = null;
      pendingWallpaperObjectUrl = '';
      wallpaperRequestHandle = null;
      const averageLuminance = sampleWallpaperAverageLuminance(image);
      decodedWallpaperCache.set(normalized, { objectUrl: objectUrl || '', renderUrl: renderUrl, method: method, averageLuminance: averageLuminance, used: Date.now() });
      if (decodedWallpaperCache.size > 2) {
        let oldestKey = null, oldestTime = Infinity;
        decodedWallpaperCache.forEach(function (item, key) { if (item.used < oldestTime && key !== normalized) { oldestKey = key; oldestTime = item.used; } });
        if (oldestKey) {
          const evicted = decodedWallpaperCache.get(oldestKey);
          if (evicted && evicted.objectUrl) URL.revokeObjectURL(evicted.objectUrl);
          decodedWallpaperCache.delete(oldestKey);
        }
      }
      bgUrl = renderUrl;
      lastWallpaperLoadMethod = method;
      lastWallpaperAverageLuminance = averageLuminance;
      updateWallpaperCancelButton();
      paintBg();
      if (averageLuminance !== null && averageLuminance > 0.68 && getEffectiveProfile().veil.chat < 0.45) {
        setSettingsStatus('Wallpaper applied. It is quite bright; consider increasing the chat dim/veil for readability.', true);
      } else {
        setSettingsStatus('Wallpaper loaded and applied.');
      }
    }
    function decodeImage(image, renderUrl, objectUrl, method, onError) {
      if (attempt !== externalWallpaperAttempt || remainingBudget() <= 0) {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        failFinal(new Error('No time remains in the wallpaper load budget.'));
        return;
      }
      activeWallpaperImage = image;
      image.onload = function () {
        if (attempt !== externalWallpaperAttempt) return;
        if (typeof image.decode === 'function') Promise.resolve(image.decode()).then(function () { if (attempt === externalWallpaperAttempt) { activeWallpaperImage = null; cacheSuccess(image, renderUrl, objectUrl, method); } }).catch(function () { if (attempt === externalWallpaperAttempt) { activeWallpaperImage = null; onError(new Error('Image decode failed.')); } });
        else { activeWallpaperImage = null; cacheSuccess(image, renderUrl, objectUrl, method); }
      };
      image.onerror = function () { if (attempt === externalWallpaperAttempt) { activeWallpaperImage = null; onError(new Error('Image loading failed.')); } };
      image.src = renderUrl;
    }
    function loadDirect(fallbackError, verifiedUrl) {
      if (attempt !== externalWallpaperAttempt || !isRuntimeOwner()) return;
      if (Host.disableDirectWallpaperFallback) { failFinal(fallbackError || new Error('The desktop build will not bypass its verified Blob request with a direct image request.')); return; }
      if (remainingBudget() <= 250) { failFinal(fallbackError || new Error('No time remains for the verified direct fallback.')); return; }
      const directTarget = validateWallpaperUrl(verifiedUrl || '');
      if (!directTarget) { failFinal(fallbackError || new Error('No host-verified direct image URL is available.')); return; }
      setSettingsStatus('Retrying the host-verified image URL directly…');
      const image = new Image();
      image.referrerPolicy = 'no-referrer';
      decodeImage(image, directTarget, '', 'direct-image-verified', function (error) { failFinal(error || fallbackError); });
    }
    setSettingsStatus('Fetching wallpaper through the BetterDiscord desktop network adapter…');
    const managerBudget = Math.min(WALLPAPER_REQUEST_TIMEOUT_MS, remainingBudget());
    const managerRequest = requestWallpaperBlob(normalized, function (blob, verifiedFinalUrl) {
      if (attempt !== externalWallpaperAttempt || !isRuntimeOwner()) return;
      let objectUrl = '';
      try { objectUrl = URL.createObjectURL(blob); }
      catch (error) { loadDirect(error, verifiedFinalUrl); return; }
      pendingWallpaperObjectUrl = objectUrl;
      const image = new Image();
      image.referrerPolicy = 'no-referrer';
      decodeImage(image, objectUrl, objectUrl, 'manager-blob', function () {
        if (pendingWallpaperObjectUrl === objectUrl) { try { URL.revokeObjectURL(objectUrl); } catch (_) {} pendingWallpaperObjectUrl = ''; }
        // Blob URLs may still be blocked by page img-src CSP. The direct fallback
        // is allowed only for the host-verified final HTTPS URL.
        loadDirect(new Error('Desktop-fetched Blob URL was blocked by Discord CSP.'), verifiedFinalUrl);
      });
    }, function (error) {
      if (attempt !== externalWallpaperAttempt || !isRuntimeOwner()) return;
      lastWallpaperLoadMethod = 'desktop-fetch-failed; no unverified redirect fallback';
      failFinal(error || new Error('The desktop HTTPS adapter could not verify the image request.'));
    }, managerBudget);
    if (!managerRequest) {
      if (attempt === externalWallpaperAttempt) lastWallpaperLoadMethod = 'desktop-network-unavailable';
      failFinal(new Error('The desktop HTTPS adapter is required to verify wallpaper redirects. The previous wallpaper was kept.'));
      return false;
    }
    return true;
  }

  /* ==================================================================
   * DAT THEME 4.1.9 — APPEARANCE CONTROLLER
   * One media listener and at most one calculated schedule timeout. Profile
   * application reuses the existing semantic engine and wallpaper layer.
   * ================================================================== */
  const appearanceState = {
    selectedMode: 'manual', effectiveMode: 'light', reason: 'Manual',
    manualProfileId: 'builtin:porcelain-gold', lightProfileId: 'builtin:porcelain-gold',
    darkProfileId: 'builtin:midnight', systemPreference: 'unavailable',
    schedule: { lightAt: '07:00', darkAt: '19:00' }, nextTransition: null,
    lockedWindow: '', lockedWindowRange: '', listenerActive: false, timerActive: false, lastError: ''
  };
  let appearanceResolvedProfile = null;
  let appearanceMediaQuery = null;
  let appearanceMediaListener = null;
  let appearanceScheduleTimer = 0;
  let appearanceControllerStarted = false;
  let appearanceResumeListenerInstalled = false;
  let lastAppliedAppearanceKey = '';
  let lastAnnouncedLockedWindow = '';
  let previewRevertTimer = 0;
  // Automatic, user-unchangeable time windows. They intentionally override manual,
  // system, and scheduled appearance while active and then release automatically.
  const LOCKED_MODE_WINDOWS = [
    { id: 'catwoman', profileId: 'builtin:catwoman', start: '00:00', end: '01:00', label: 'Catwoman' },
    { id: 'joker', profileId: 'builtin:joker', start: '02:00', end: '03:00', label: 'Joker' }
  ];
  function findActiveLockedWindow(date) {
    const now = date || new Date();
    for (let i = 0; i < LOCKED_MODE_WINDOWS.length; i++) {
      const bounds = lockedWindowBounds(now, LOCKED_MODE_WINDOWS[i]);
      if (!bounds) continue;
      if (now.getTime() >= bounds.start.getTime() && now.getTime() < bounds.end.getTime()) {
        return { window: LOCKED_MODE_WINDOWS[i], start: bounds.start, end: bounds.end, shifted: bounds.shifted };
      }
    }
    return null;
  }
  // Local wall-clock boundaries of a locked window.
  // A daylight-saving change can skip the local hour a window starts in: asking for
  // 02:00 on a spring-forward day yields 03:00, because 02:00 does not exist that day.
  // The policy for this theme is "shift it to the next valid hour", so the whole window
  // moves to the first valid local hour and keeps its length instead of collapsing.
  function lockedWindowBounds(referenceDate, windowSpec) {
    const startTime = parseScheduleTime(windowSpec.start);
    const endTime = parseScheduleTime(windowSpec.end);
    if (!startTime || !endTime) return null;
    const day = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate(), 12, 0, 0, 0);
    const startInstant = new Date(day.getFullYear(), day.getMonth(), day.getDate(), startTime.hours, startTime.minutes, 0, 0);
    const endInstant = new Date(day.getFullYear(), day.getMonth(), day.getDate(), endTime.hours, endTime.minutes, 0, 0);
    const shiftMinutes = (startInstant.getHours() * 60 + startInstant.getMinutes()) - startTime.minutesOfDay;
    let start = startInstant;
    let end = endInstant;
    if (shiftMinutes > 0) end = new Date(endInstant.getTime() + shiftMinutes * 60000);
    if (end.getTime() <= start.getTime()) {
      // Defensive: never hand back an empty or inverted window.
      const nominalLength = ((endTime.minutesOfDay - startTime.minutesOfDay) + 1440) % 1440;
      end = new Date(start.getTime() + Math.max(60000, nominalLength * 60000));
    }
    return { start: start, end: end, shifted: shiftMinutes > 0 };
  }
  function nextLockedWindowBoundary(date) {
    const now = date || new Date();
    let best = null;
    for (let dayOffset = 0; dayOffset <= 1; dayOffset++) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, 12, 0, 0, 0);
      LOCKED_MODE_WINDOWS.forEach(function (w) {
        const bounds = lockedWindowBounds(day, w);
        if (!bounds) return;
        [bounds.start, bounds.end].forEach(function (when) {
          if (when.getTime() > now.getTime() && (!best || when.getTime() < best.getTime())) best = when;
        });
      });
    }
    return best;
  }

  function profileForAppearanceMode(profile, mode) {
    if (!profile) return null;
    if (profile.mode === mode) return profile;
    if (profile.kind === 'user' && profile.modePalettes && profile.modePalettes[mode]) {
      const palette = profile.modePalettes[mode];
      if (palette && palette.colors && palette.veil) {
        return Object.assign({}, profile, { mode: mode, colors: deepClone(palette.colors), veil: deepClone(palette.veil) });
      }
    }
    return null;
  }
  function resolveProfileForAppearanceMode(mode) {
    const key = mode === 'dark' ? 'darkProfileId' : 'lightProfileId';
    const selectedId = appConfig.preferences[key];
    const selected = profileForAppearanceMode(getProfile(selectedId), mode);
    if (selected) return { profile: selected, warning: '' };
    const fallbackId = mode === 'dark' ? 'builtin:midnight' : 'builtin:porcelain-gold';
    return {
      profile: BUILTIN_PROFILES[fallbackId],
      warning: 'The selected ' + mode + ' profile is missing or does not provide a usable ' + mode + ' palette. ' + BUILTIN_PROFILES[fallbackId].name + ' is being used as a safe fallback.'
    };
  }
  function localTimeOnOrAfter(date, time, strictlyAfter) {
    const result = new Date(date.getFullYear(), date.getMonth(), date.getDate(), time.hours, time.minutes, 0, 0);
    if (strictlyAfter ? result.getTime() <= date.getTime() : result.getTime() < date.getTime()) result.setDate(result.getDate() + 1);
    return result;
  }
  function resolveScheduledAppearance(date, schedule) {
    const light = parseScheduleTime(schedule && schedule.lightAt);
    const dark = parseScheduleTime(schedule && schedule.darkAt);
    if (!light || !dark || light.minutesOfDay === dark.minutesOfDay) return null;
    const minute = date.getHours() * 60 + date.getMinutes();
    const isLight = light.minutesOfDay < dark.minutesOfDay
      ? minute >= light.minutesOfDay && minute < dark.minutesOfDay
      : minute >= light.minutesOfDay || minute < dark.minutesOfDay;
    const nextTime = isLight ? dark : light;
    return { mode: isLight ? 'light' : 'dark', nextTransition: localTimeOnOrAfter(date, nextTime, true) };
  }
  function clearAppearanceScheduleTimer() {
    if (appearanceScheduleTimer) window.clearTimeout(appearanceScheduleTimer);
    appearanceScheduleTimer = 0;
    appearanceState.timerActive = false;
  }
  function detachAppearanceMediaListener() {
    if (appearanceMediaQuery && appearanceMediaListener) {
      try {
        if (typeof appearanceMediaQuery.removeEventListener === 'function') appearanceMediaQuery.removeEventListener('change', appearanceMediaListener);
        else if (typeof appearanceMediaQuery.removeListener === 'function') appearanceMediaQuery.removeListener(appearanceMediaListener);
      } catch (_) {}
    }
    appearanceMediaQuery = null;
    appearanceMediaListener = null;
    appearanceState.listenerActive = false;
  }
  function onAppearanceMediaChange() {
    if (appearanceControllerStarted) syncAppearanceController();
  }
  function attachAppearanceMediaListener() {
    if (appearanceMediaQuery || typeof window.matchMedia !== 'function') return !!appearanceMediaQuery;
    try {
      appearanceMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      appearanceMediaListener = onAppearanceMediaChange;
      if (typeof appearanceMediaQuery.addEventListener === 'function') appearanceMediaQuery.addEventListener('change', appearanceMediaListener);
      else if (typeof appearanceMediaQuery.addListener === 'function') appearanceMediaQuery.addListener(appearanceMediaListener);
      else throw new Error('This Discord client cannot observe system color-scheme changes.');
      appearanceState.listenerActive = true;
      return true;
    } catch (error) {
      appearanceState.lastError = String(error && error.message || error);
      detachAppearanceMediaListener();
      return false;
    }
  }
  function onAppearanceResume() {
    if (appearanceControllerStarted) syncAppearanceController();
  }
  function installAppearanceResumeListener() {
    if (appearanceResumeListenerInstalled) return;
    window.addEventListener('focus', onAppearanceResume, true);
    appearanceResumeListenerInstalled = true;
  }
  function removeAppearanceResumeListener() {
    if (!appearanceResumeListenerInstalled) return;
    window.removeEventListener('focus', onAppearanceResume, true);
    appearanceResumeListenerInstalled = false;
  }
  function armAppearanceScheduleTimer() {
    clearAppearanceScheduleTimer();
    if (!appearanceControllerStarted || !appearanceState.nextTransition || document.hidden) return;
    const delay = Math.max(0, appearanceState.nextTransition.getTime() - Date.now()) + 50;
    appearanceScheduleTimer = window.setTimeout(function () {
      appearanceScheduleTimer = 0;
      appearanceState.timerActive = false;
      if (appearanceControllerStarted) syncAppearanceController();
    }, delay);
    appearanceState.timerActive = true;
  }
  function describeAppearanceResolution(referenceDate) {
    // One clock reading for the whole resolution: the active window, the next
    // transition and the scheduled mode must never disagree because the minute
    // rolled over between two separate clock reads.
    const now = referenceDate || new Date();
    const preferences = appConfig.preferences;
    const selectedMode = preferences.appearanceMode || 'manual';
    appearanceState.selectedMode = selectedMode;
    appearanceState.manualProfileId = preferences.manualProfileId;
    appearanceState.lightProfileId = preferences.lightProfileId;
    appearanceState.darkProfileId = preferences.darkProfileId;
    appearanceState.schedule = { lightAt: preferences.schedule.lightAt, darkAt: preferences.schedule.darkAt };
    appearanceState.nextTransition = null;
    appearanceState.lastError = '';
    let resolved;
    if (selectedMode === 'system') {
      const available = attachAppearanceMediaListener();
      if (available) {
        const dark = !!appearanceMediaQuery.matches;
        appearanceState.systemPreference = dark ? 'dark' : 'light';
        resolved = resolveProfileForAppearanceMode(appearanceState.systemPreference);
        appearanceState.reason = (dark ? 'Dark' : 'Light') + ' — following system preference';
      } else {
        appearanceState.systemPreference = 'unavailable';
        const manual = getProfile(preferences.manualProfileId) || BUILTIN_PROFILES['builtin:porcelain-gold'];
        resolved = { profile: manual, warning: 'System preference detection is unavailable; Manual appearance is being used.' };
        appearanceState.reason = 'Manual — system preference unavailable';
        appearanceState.lastError = appearanceState.lastError || 'matchMedia is unavailable or cannot observe changes.';
      }
    } else {
      detachAppearanceMediaListener();
      appearanceState.systemPreference = 'not used';
      if (selectedMode === 'scheduled') {
        const schedule = resolveScheduledAppearance(now, preferences.schedule);
        if (schedule) {
          resolved = resolveProfileForAppearanceMode(schedule.mode);
          appearanceState.nextTransition = schedule.nextTransition;
          appearanceState.reason = (schedule.mode === 'dark' ? 'Dark' : 'Light') + ' — scheduled until ' + schedule.nextTransition.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        } else {
          const manual = getProfile(preferences.manualProfileId) || BUILTIN_PROFILES['builtin:porcelain-gold'];
          resolved = { profile: manual, warning: 'The appearance schedule is invalid; Manual appearance is being used.' };
          appearanceState.reason = 'Manual — invalid schedule';
          appearanceState.lastError = 'Enter two different valid local times in HH:MM format.';
        }
      } else {
        const manual = getProfile(preferences.manualProfileId) || BUILTIN_PROFILES['builtin:porcelain-gold'];
        resolved = { profile: manual, warning: '' };
        appearanceState.reason = 'Manual — ' + manual.name;
      }
    }
    if (resolved.warning) appearanceState.lastError = resolved.warning;
    appearanceState.effectiveMode = resolved.profile.mode;
    const activeLocked = findActiveLockedWindow(now);
    appearanceState.lockedWindow = activeLocked ? activeLocked.window.id : '';
    appearanceState.lockedWindowRange = '';
    if (activeLocked) {
      const lockedProfile = getProfile(activeLocked.window.profileId) || BUILTIN_PROFILES[activeLocked.window.profileId];
      if (lockedProfile) {
        resolved = { profile: profileForAppearanceMode(lockedProfile, 'dark') || lockedProfile, warning: '' };
        appearanceState.lastError = '';
        appearanceState.effectiveMode = resolved.profile.mode;
        const endLabel = String(activeLocked.end.getHours()).padStart(2, '0') + ':' + String(activeLocked.end.getMinutes()).padStart(2, '0');
        const startLabel = String(activeLocked.start.getHours()).padStart(2, '0') + ':' + String(activeLocked.start.getMinutes()).padStart(2, '0');
        appearanceState.lockedWindowRange = startLabel + '-' + endLabel;
        appearanceState.reason = 'Time-locked: ' + activeLocked.window.label + ' (until ' + endLabel + ')';
        appearanceState.nextTransition = new Date(activeLocked.end.getTime());
      }
    }
    const nextLockedBoundary = nextLockedWindowBoundary(now);
    if (nextLockedBoundary && (!appearanceState.nextTransition || nextLockedBoundary.getTime() < appearanceState.nextTransition.getTime())) {
      appearanceState.nextTransition = nextLockedBoundary;
    }
    return resolved.profile;
  }
  function syncAppearanceController(options) {
    const opts = options || {};
    const now = new Date();
    const globalProfile = describeAppearanceResolution(now);
    appearanceResolvedProfile = globalProfile;
    appearanceResolvedProfileId = globalProfile.id;
    const profile = appearanceState.lockedWindow ? globalProfile : resolveContextProfile(globalProfile, getCurrentContext());
    contextResolvedProfile = profile;
    const applicationKey = profileCacheKey(profile) + '|context:' + contextState.key + '|enabled:' + (enabled ? '1' : '0');
    if (enabled && (opts.force || applicationKey !== lastAppliedAppearanceKey)) {
      applyProfileTheme(profile);
      setProfileWallpaper(profile.wallpaper.url, false);
      lastAppliedAppearanceKey = applicationKey;
      const lockedId = appearanceState.lockedWindow || '';
      if (lockedId !== lastAnnouncedLockedWindow) {
        const previousLockedId = lastAnnouncedLockedWindow;
        const enteredLockedWindow = lockedId !== '';
        lastAnnouncedLockedWindow = lockedId;
        if (!enteredLockedWindow && previousLockedId && enabled) {
          try {
            const endedLabel = previousLockedId === 'catwoman' ? 'Catwoman' : 'Joker';
            showAlfredToast('The ' + endedLabel + ' window has ended, sir. Your usual appearance is restored.', 'info', 12000, true);
          } catch (_) {}
        }
        if (enteredLockedWindow && enabled) {
          if (appConfig.preferences.effectsEnabled !== false) { runCapeSweep(); triggerBatSignal(); }
          playThemeSound(lockedId === 'catwoman' ? 'catwoman' : 'joker');
          try {
            const windowLabel = lockedId === 'catwoman' ? 'Catwoman' : 'Joker';
            const endsAt = appearanceState.nextTransition
              ? appearanceState.nextTransition.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
              : '';
            showAlfredToast('The ' + windowLabel + ' window is now in effect' + (endsAt ? ' until ' + endsAt : '') + ', and it cannot be changed before it ends.', 'info', 14000, true);
          } catch (_) {}
        }
      }
      if (previewRevertTimer) { window.clearTimeout(previewRevertTimer); previewRevertTimer = 0; }
    }
    armAppearanceScheduleTimer();
    refreshSettingsUI();
    return profile;
  }
  function startAppearanceController() {
    if (appearanceControllerStarted) { syncAppearanceController(); return; }
    appearanceControllerStarted = true;
    installAppearanceResumeListener();
    syncAppearanceController({ force: true });
  }
  function stopAppearanceController() {
    appearanceControllerStarted = false;
    clearAppearanceScheduleTimer();
    detachAppearanceMediaListener();
    removeAppearanceResumeListener();
  }
  function onAppearanceVisibilityChange() {
    if (document.hidden) clearAppearanceScheduleTimer();
    else if (appearanceControllerStarted) syncAppearanceController();
  }

  /* ==================================================================
   * BATMAN THEME — time-locked transitions, theme sounds, Alfred notices
   * ================================================================== */
  const REDUCED_MOTION_QUERY = (typeof window.matchMedia === 'function') ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let transientEffectNodes = [];
  const transientEffectTimers = [];
  function transientEffectsAllowed() {
    return enabled && !appConfig.preferences.performanceMode && !(REDUCED_MOTION_QUERY && REDUCED_MOTION_QUERY.matches);
  }
  function registerTransientNode(node, lifetimeMs) {
    transientEffectNodes.push(node);
    const timer = window.setTimeout(function () {
      const timerIndex = transientEffectTimers.indexOf(timer);
      if (timerIndex !== -1) transientEffectTimers.splice(timerIndex, 1);
      const index = transientEffectNodes.indexOf(node);
      if (index !== -1) transientEffectNodes.splice(index, 1);
      try { node.remove(); } catch (_) {}
    }, Math.max(0, lifetimeMs) + 80);
    transientEffectTimers.push(timer);
  }
  function clearTransientEffects() {
    transientEffectTimers.forEach(function (timer) { try { window.clearTimeout(timer); } catch (_) {} });
    transientEffectTimers.length = 0;
    transientEffectNodes.forEach(function (node) { try { node.remove(); } catch (_) {} });
    transientEffectNodes = [];
  }
  function triggerBatSignal() {
    if (!transientEffectsAllowed() || !document.body) return;
    const node = document.createElement('div');
    node.id = 'dat-bat-signal-fx';
    node.setAttribute('aria-hidden', 'true');
    node.style.position = 'fixed';
    node.style.inset = '0';
    node.style.zIndex = '2147483000';
    node.style.pointerEvents = 'none';
    node.style.backgroundImage = 'url("' + BAT_SIGNAL_URL + '")';
    node.style.backgroundSize = 'cover';
    node.style.backgroundPosition = 'center';
    node.style.backgroundRepeat = 'no-repeat';
    node.style.mixBlendMode = 'screen';
    node.style.opacity = '0';
    document.body.appendChild(node);
    registerTransientNode(node, 600);
    try {
      node.animate([
        { opacity: 0, transform: 'scale(0.92)' },
        { opacity: 0.95, transform: 'scale(1)', offset: 0.22 },
        { opacity: 0.85, transform: 'scale(1.02)', offset: 0.55 },
        { opacity: 0, transform: 'scale(1.06)' }
      ], { duration: 500, easing: 'ease-out' });
    } catch (_) { node.style.opacity = '0.75'; }
    playThemeSound('batsignal');
  }
  function runCapeSweep() {
    if (!transientEffectsAllowed() || !document.body) return;
    const node = document.createElement('div');
    node.id = 'dat-cape-fx';
    node.setAttribute('aria-hidden', 'true');
    node.style.position = 'fixed';
    node.style.inset = '-20%';
    node.style.zIndex = '2147482999';
    node.style.pointerEvents = 'none';
    node.style.background = 'linear-gradient(115deg, rgba(0,0,0,0) 38%, rgba(8,9,12,0.55) 50%, rgba(0,0,0,0) 62%)';
    node.style.opacity = '0';
    document.body.appendChild(node);
    registerTransientNode(node, 700);
    try {
      node.animate([
        { opacity: 0, transform: 'translateX(-45%) skewX(-8deg)' },
        { opacity: 0.9, transform: 'translateX(5%) skewX(-8deg)', offset: 0.5 },
        { opacity: 0, transform: 'translateX(45%) skewX(-8deg)' }
      ], { duration: 650, easing: 'cubic-bezier(.2,.7,.2,1)' });
    } catch (_) {}
  }

  let themeAudioContext = null;
  let themeAudioMaster = null;
  let themeAudioUnlockArmed = false;
  let themeAudioUnlockListener = null; // owned so teardown can detach it even if it never fired
  const themeSoundTimers = []; // owned cleanup timers, cleared on teardown
  function scheduleThemeSoundCleanup(callback, delayMs) {
    const id = window.setTimeout(function () {
      const index = themeSoundTimers.indexOf(id);
      if (index !== -1) themeSoundTimers.splice(index, 1);
      try { callback(); } catch (_) {}
    }, Math.max(0, delayMs));
    themeSoundTimers.push(id);
    return id;
  }
  function themeAudioPrefs() {
    const prefs = appConfig.preferences || {};
    const volume = typeof prefs.audioVolume === 'number' && Number.isFinite(prefs.audioVolume) ? prefs.audioVolume : 0.4;
    return { muted: prefs.audioMuted === true, volume: Math.min(1, Math.max(0, volume)) };
  }
  function ensureThemeAudio() {
    if (themeAudioContext) {
      if (themeAudioContext.state === 'suspended' && typeof themeAudioContext.resume === 'function') { try { themeAudioContext.resume(); } catch (_) {} }
      return themeAudioContext;
    }
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    try {
      themeAudioContext = new Ctor();
      themeAudioMaster = themeAudioContext.createGain();
      themeAudioMaster.gain.value = 1;
      themeAudioMaster.connect(themeAudioContext.destination);
    } catch (_) { themeAudioContext = null; themeAudioMaster = null; }
    return themeAudioContext;
  }
  function armThemeAudioUnlock() {
    if (themeAudioUnlockArmed) return;
    themeAudioUnlockArmed = true;
    const unlock = function () {
      try { ensureThemeAudio(); } catch (_) {}
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
      if (themeAudioUnlockListener === unlock) themeAudioUnlockListener = null;
    };
    themeAudioUnlockListener = unlock;
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
  }
  function synthVoice(ctx, dest, type, startAt, duration, peak, options) {
    const opts = options || {};
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(1, opts.from || 440), startAt);
    if (opts.to) osc.frequency.exponentialRampToValueAtTime(Math.max(1, opts.to), startAt + duration);
    if (opts.detune) osc.detune.setValueAtTime(opts.detune, startAt);
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), startAt + Math.min(0.05, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(startAt);
    osc.stop(startAt + duration + 0.05);
    return { osc: osc, gain: gain };
  }
  // Short synthesized stingers used when no hosted sample is configured. They are
  // intentionally quiet and short; replace by pointing a sample URL at the bus.
  function playThemeSound(name) {
    const prefs = themeAudioPrefs();
    if (prefs.muted || prefs.volume <= 0.001) return;
    const ctx = ensureThemeAudio();
    if (!ctx || !themeAudioMaster) return;
    try {
      const now = ctx.currentTime + 0.01;
      const bus = ctx.createGain();
      bus.gain.value = prefs.volume * 0.42;
      bus.connect(themeAudioMaster);
      if (name === 'joker') {
        synthVoice(ctx, bus, 'sawtooth', now, 0.85, 0.5, { from: 196, to: 98 });
        synthVoice(ctx, bus, 'triangle', now + 0.02, 0.75, 0.28, { from: 294, to: 147, detune: 12 });
        synthVoice(ctx, bus, 'square', now + 0.42, 0.22, 0.18, { from: 130, to: 62 });
      } else if (name === 'catwoman') {
        const purr = synthVoice(ctx, bus, 'triangle', now, 0.9, 0.32, { from: 330, to: 196 });
        try {
          const lfo = ctx.createOscillator();
          const lfoGain = ctx.createGain();
          lfo.frequency.value = 11;
          lfoGain.gain.value = 0.16;
          lfo.connect(lfoGain);
          lfoGain.connect(purr.gain);
          lfo.start(now);
          lfo.stop(now + 0.9);
        } catch (_) {}
        synthVoice(ctx, bus, 'sine', now + 0.05, 0.7, 0.18, { from: 660, to: 440 });
      } else if (name === 'batsignal') {
        synthVoice(ctx, bus, 'sine', now, 0.8, 0.38, { from: 784, to: 196 });
        synthVoice(ctx, bus, 'triangle', now + 0.06, 0.7, 0.16, { from: 1568, to: 392 });
        synthVoice(ctx, bus, 'sine', now + 0.5, 0.25, 0.24, { from: 120, to: 60 });
      } else if (name === 'alfred') {
        synthVoice(ctx, bus, 'sine', now, 0.55, 0.34, { from: 880, to: 880 });
        synthVoice(ctx, bus, 'sine', now + 0.18, 0.55, 0.26, { from: 1318, to: 1318 });
        synthVoice(ctx, bus, 'sine', now + 0.05, 0.5, 0.1, { from: 1760, to: 1760 });
      }
      scheduleThemeSoundCleanup(function () { try { bus.disconnect(); } catch (_) {} }, 1600);
    } catch (_) {}
  }
  function removeAlfredToastContainer() {
    const host = document.getElementById('dat-alfred-toasts');
    if (host) { try { host.remove(); } catch (_) {} }
  }
  // Alfred notices are bounded so a chatty plugin can never flood the screen:
  // the message is clipped, the lifetime is clamped and at most three cards are kept.
  const ALFRED_MAX_CARDS = 3;
  const ALFRED_MAX_MESSAGE = 400;
  const ALFRED_MIN_LIFETIME = 3000;
  const ALFRED_MAX_LIFETIME = 30000;
  const ALFRED_SEVERITY = {
    info: { label: 'Notice', color: 'var(--dt-text-secondary, #c8cdd6)' },
    success: { label: 'Done', color: 'var(--dt-highlight, #7fe3b0)' },
    warning: { label: 'Warning', color: 'var(--dt-status, #ffb347)' },
    error: { label: 'Alert', color: 'var(--dt-status, #ff6b6b)' }
  };
  const alfredToastTimers = []; // owned dismiss timers, cleared on teardown
  function trackAlfredToastTimer(id) { alfredToastTimers.push(id); }
  function releaseAlfredToastTimer(id) {
    const index = alfredToastTimers.indexOf(id);
    if (index !== -1) alfredToastTimers.splice(index, 1);
  }
  function dismissAlfredCard(card) {
    if (!card) return;
    const timer = card.__datTimer;
    if (timer) { try { window.clearTimeout(timer); } catch (_) {} releaseAlfredToastTimer(timer); card.__datTimer = 0; }
    try { card.remove(); } catch (_) {}
  }
  // Alfred-style notice for THIS theme's own messages. Discord-native notifications
  // are not intercepted; when the option is off this falls back to BetterDiscord toasts.
  function showAlfredToast(message, type, timeout, silent) {
    try {
      if (!document.body) return false;
      if (appConfig.preferences.alfredNotifications === false) {
        if (Host && typeof Host.fallbackToast === 'function') return Host.fallbackToast(message, type, timeout);
        return false;
      }
      const severityKey = ALFRED_SEVERITY[String(type || 'info').toLowerCase()] ? String(type || 'info').toLowerCase() : 'info';
      const severity = ALFRED_SEVERITY[severityKey];
      let host = document.getElementById('dat-alfred-toasts');
      if (!host) {
        host = document.createElement('div');
        host.id = 'dat-alfred-toasts';
        host.setAttribute('role', 'region');
        host.setAttribute('aria-label', 'Batman Theme notices');
        host.style.position = 'fixed';
        host.style.right = '18px';
        host.style.bottom = '18px';
        host.style.zIndex = '2147483002';
        host.style.display = 'flex';
        host.style.flexDirection = 'column';
        host.style.gap = '10px';
        host.style.maxWidth = '360px';
        host.style.pointerEvents = 'none';
        document.body.appendChild(host);
      }
      // Keep the stack short: the oldest card is dismissed (timer included) when the
      // limit is reached, so notices never pile up on screen.
      while (host.children.length >= ALFRED_MAX_CARDS) dismissAlfredCard(host.firstElementChild);
      const card = document.createElement('div');
      card.className = 'dat-alfred-toast';
      card.setAttribute('role', 'status');
      card.setAttribute('data-severity', severityKey);
      card.style.pointerEvents = 'auto';
      card.style.display = 'flex';
      card.style.alignItems = 'center';
      card.style.gap = '10px';
      card.style.padding = '10px 12px';
      card.style.borderRadius = '12px';
      card.style.border = '1px solid rgba(201,164,0,0.65)';
      card.style.background = 'rgba(var(--dt-elevated-rgb, 12,14,18), 0.94)';
      card.style.color = 'var(--dt-text, #eceff4)';
      card.style.boxShadow = '0 8px 24px rgba(0,0,0,0.45)';
      card.style.fontFamily = 'var(--font-primary, "Zen Maru Gothic", system-ui, sans-serif)';
      card.style.webkitTextStroke = '0.2px #C9A400';
      const avatar = document.createElement('img');
      avatar.src = ALFRED_PORTRAIT_URL;
      avatar.alt = '';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.style.width = '36px';
      avatar.style.height = '36px';
      avatar.style.borderRadius = '50%';
      avatar.style.objectFit = 'cover';
      avatar.style.flex = '0 0 auto';
      avatar.style.border = '1px solid rgba(201,164,0,0.5)';
      avatar.addEventListener('error', function () { try { avatar.style.display = 'none'; } catch (_) {} });
      const body = document.createElement('div');
      body.style.flex = '1 1 auto';
      body.style.minWidth = '0';
      const heading = document.createElement('div');
      heading.style.display = 'flex';
      heading.style.alignItems = 'baseline';
      heading.style.gap = '8px';
      const title = document.createElement('strong');
      title.textContent = 'Alfred';
      title.style.display = 'block';
      title.style.color = '#e6c84a';
      title.style.fontSize = '12px';
      title.style.letterSpacing = '0.04em';
      title.style.textTransform = 'uppercase';
      const badge = document.createElement('span');
      badge.className = 'dat-alfred-severity';
      badge.textContent = severity.label;
      badge.style.color = severity.color;
      badge.style.fontSize = '11px';
      badge.style.letterSpacing = '0.06em';
      badge.style.textTransform = 'uppercase';
      const text = document.createElement('div');
      text.className = 'dat-alfred-message';
      const rawText = String(message);
      text.textContent = rawText.length > ALFRED_MAX_MESSAGE ? rawText.slice(0, ALFRED_MAX_MESSAGE - 1) + '\u2026' : rawText;
      text.style.fontSize = '13px';
      text.style.lineHeight = '1.35';
      text.style.wordBreak = 'break-word';
      heading.appendChild(title);
      heading.appendChild(badge);
      body.appendChild(heading);
      body.appendChild(text);
      const dismiss = document.createElement('button');
      dismiss.type = 'button';
      dismiss.textContent = '\u2715';
      dismiss.setAttribute('aria-label', 'Dismiss Alfred notice');
      dismiss.style.background = 'transparent';
      dismiss.style.border = '0';
      dismiss.style.color = 'var(--dt-text-secondary, #c8cdd6)';
      dismiss.style.cursor = 'pointer';
      dismiss.style.fontSize = '14px';
      dismiss.style.padding = '2px 4px';
      card.appendChild(avatar);
      card.appendChild(body);
      card.appendChild(dismiss);
      host.appendChild(card);
      if (silent !== true) playThemeSound('alfred');
      const requested = typeof timeout === 'number' && timeout > 0 ? timeout : 9000;
      const lifetime = Math.min(ALFRED_MAX_LIFETIME, Math.max(ALFRED_MIN_LIFETIME, requested));
      const timer = window.setTimeout(function () { releaseAlfredToastTimer(timer); card.__datTimer = 0; try { card.remove(); } catch (_) {} }, lifetime);
      card.__datTimer = timer;
      trackAlfredToastTimer(timer);
      dismiss.addEventListener('click', function () { dismissAlfredCard(card); });
      return true;
    } catch (_) {
      return false;
    }
  }
  function onThemeAudioMuteToggle(event) {
    if (runtimeSurrendered || !isRuntimeOwner()) return;
    if (!shortcutEventMatches(event, appConfig.preferences.audioMuteShortcut || 'Ctrl+Shift+M')) return;
    event.preventDefault();
    appConfig.preferences.audioMuted = !appConfig.preferences.audioMuted;
    saveConfig();
    refreshSettingsUI();
    const label = formatShortcutForPlatform(appConfig.preferences.audioMuteShortcut || 'Ctrl+Shift+M');
    setSettingsStatus((appConfig.preferences.audioMuted ? 'Theme sounds muted' : 'Theme sounds unmuted') + ' (' + label + ').');
  }
  function previewLockedMode(profileId) {
    const profile = getProfile(profileId);
    if (!profile) { setSettingsStatus('That time-locked mode is unavailable.', true); return; }
    if (!enabled) { setSettingsStatus('Enable the theme before previewing a locked mode.', true); return; }
    if (appearanceState.lockedWindow) {
      setSettingsStatus('A time-locked window is active right now, so previews cannot override it. Try again after it ends.', true);
      return;
    }
    applyProfileTheme(profile);
    setProfileWallpaper(profile.wallpaper.url, false);
    if (appConfig.preferences.effectsEnabled !== false) { runCapeSweep(); triggerBatSignal(); }
    playThemeSound(profileId === 'builtin:catwoman' ? 'catwoman' : 'joker');
    setSettingsStatus(profile.name + ' preview for 6 seconds. The real window is automatic and cannot be changed.');
    if (previewRevertTimer) window.clearTimeout(previewRevertTimer);
    previewRevertTimer = window.setTimeout(function () {
      previewRevertTimer = 0;
      try { syncAppearanceController({ force: true }); } catch (_) {}
    }, 6000);
  }
  function teardownBatmanEffects() {
    clearTransientEffects();
    if (previewRevertTimer) { window.clearTimeout(previewRevertTimer); previewRevertTimer = 0; }
    // Cancel every owned Alfred dismiss timer so no notice timer survives the theme.
    alfredToastTimers.forEach(function (id) { try { window.clearTimeout(id); } catch (_) {} });
    alfredToastTimers.length = 0;
    removeAlfredToastContainer();
    // Cancel every owned sound cleanup timer so it cannot fire into a closed context.
    themeSoundTimers.forEach(function (id) { try { window.clearTimeout(id); } catch (_) {} });
    themeSoundTimers.length = 0;
    // Detach the lazy-unlock listeners even if the user never interacted before
    // disabling the theme; otherwise a later pointerdown builds an orphan context.
    if (themeAudioUnlockListener) {
      try {
        window.removeEventListener('pointerdown', themeAudioUnlockListener, true);
        window.removeEventListener('keydown', themeAudioUnlockListener, true);
      } catch (_) {}
      themeAudioUnlockListener = null;
    }
    themeAudioUnlockArmed = false;
    if (themeAudioContext) {
      const closing = themeAudioContext;
      themeAudioContext = null;
      themeAudioMaster = null;
      try {
        const result = closing.close();
        if (result && typeof result.catch === 'function') result.catch(function () {});
      } catch (_) {}
    }
  }

  const profileUndoStack = [];
  const profileRedoStack = [];
  let lastProfileHistory = null;
  function recordProfileHistory(profile, path) {
    if (!profile || profile.kind !== 'user') return;
    const now = Date.now();
    const previous = profileUndoStack[profileUndoStack.length - 1];
    const coalesce = previous && previous.profileId === profile.id && lastProfileHistory &&
      lastProfileHistory.profileId === profile.id && lastProfileHistory.path === path && now - lastProfileHistory.at < 700;
    if (!coalesce) {
      profileUndoStack.push({ profileId: profile.id, snapshot: deepClone(profile) });
      if (profileUndoStack.length > 40) profileUndoStack.shift();
    }
    profileRedoStack.length = 0;
    lastProfileHistory = { profileId: profile.id, path: path, at: now };
    updateHistoryButtons();
  }
  function restoreProfileHistory(sourceStack, destinationStack) {
    const current = getEditableProfile();
    if (!current) return false;
    let entry = null;
    while (sourceStack.length) {
      const candidate = sourceStack.pop();
      if (candidate.profileId === current.id) { entry = candidate; break; }
    }
    if (!entry) return false;
    destinationStack.push({ profileId: current.id, snapshot: deepClone(current) });
    appConfig.profiles[current.id] = deepClone(entry.snapshot);
    lastProfileHistory = null;
    saveConfig();
    appearanceResolvedProfile = null;
    syncAppearanceController({ force: true });
    return true;
  }
  function undoProfileEdit() { return restoreProfileHistory(profileUndoStack, profileRedoStack); }
  function redoProfileEdit() { return restoreProfileHistory(profileRedoStack, profileUndoStack); }
  function updateHistoryButtons() {
    if (!settingsOverlay) return;
    const active = getActiveProfile();
    const undo = settingsOverlay.querySelector('#dt-undo');
    const redo = settingsOverlay.querySelector('#dt-redo');
    if (undo) undo.disabled = active.kind !== 'user' || !profileUndoStack.some(function (x) { return x.profileId === active.id; });
    if (redo) redo.disabled = active.kind !== 'user' || !profileRedoStack.some(function (x) { return x.profileId === active.id; });
  }

  const profileStore = {
    get config() { return appConfig; },
    getProfile: getProfile,
    getActive: getActiveProfile,
    listBuiltIn: function () { return Object.keys(BUILTIN_PROFILES).map(function (id) { return BUILTIN_PROFILES[id]; }); },
    setActive: function (id) {
      const target = getProfile(id);
      if (!target || target.timeLocked) return false;
      appConfig.activeProfileId = id;
      appConfig.preferences.manualProfileId = id;
      profileUndoStack.length = 0; profileRedoStack.length = 0; lastProfileHistory = null;
      saveConfig();
      syncAppearanceController({ force: true });
      refreshSettingsUI(); return true;
    },
    duplicate: function (id, name) {
      const source = getProfile(id) || getActiveProfile();
      const newId = createProfileId();
      const copy = normalizeUserProfile(source, newId);
      copy.kind = 'user'; copy.name = String(name || (source.name + ' Copy')).slice(0, 48);
      copy.sourcePresetId = source.kind === 'builtin' ? source.id : (source.sourcePresetId || 'builtin:porcelain-gold');
      delete copy.revision;
      appConfig.profiles[newId] = copy;
      appConfig.activeProfileId = newId;
      appConfig.preferences.manualProfileId = newId;
      if (appConfig.preferences.appearanceMode !== 'manual') {
        const pairKey = source.mode === 'dark' ? 'darkProfileId' : 'lightProfileId';
        appConfig.preferences[pairKey] = newId;
      }
      profileUndoStack.length = 0; profileRedoStack.length = 0; lastProfileHistory = null;
      saveConfig(); syncAppearanceController({ force: true }); refreshSettingsUI();
      return newId;
    },
    updateActive: function (path, value) {
      const current = getEditableProfile();
      if (!current) return false;
      const next = deepClone(current);
      if (!next.modePalettes) {
        next.modePalettes = {
          light: normalizePaletteRecord(next.mode === 'light' ? { colors: next.colors, veil: next.veil } : null, BUILTIN_PROFILES['builtin:porcelain-gold']),
          dark: normalizePaletteRecord(next.mode === 'dark' ? { colors: next.colors, veil: next.veil } : null, BUILTIN_PROFILES['builtin:midnight'])
        };
      }
      if (path === 'mode') {
        if (value !== 'light' && value !== 'dark') return false;
        const nextMode = value;
        if (nextMode !== next.mode) {
          next.modePalettes[next.mode] = { colors: deepClone(next.colors), veil: deepClone(next.veil) };
          const targetPalette = next.modePalettes[nextMode] || normalizePaletteRecord(null, BUILTIN_PROFILES[nextMode === 'dark' ? 'builtin:midnight' : 'builtin:porcelain-gold']);
          next.mode = nextMode;
          next.colors = deepClone(targetPalette.colors);
          next.veil = deepClone(targetPalette.veil);
          // Wallpaper is deliberately shared across modes and must not be reset.
        }
      } else if (path.indexOf('colors.') === 0) {
        const key = path.slice(7);
        if (!next.colors || next.colors[key] === undefined || typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) return false;
        next.colors[key] = value.toLowerCase();
        next.modePalettes[next.mode] = { colors: deepClone(next.colors), veil: deepClone(next.veil) };
      } else if (path.indexOf('veil.') === 0) {
        const key = path.slice(5);
        const numeric = Number(value);
        if (!next.veil || next.veil[key] === undefined || !Number.isFinite(numeric)) return false;
        next.veil[key] = Math.max(0, Math.min(1, numeric));
        next.modePalettes[next.mode] = { colors: deepClone(next.colors), veil: deepClone(next.veil) };
      } else if (path === 'wallpaper.url') {
        if (value && !validateWallpaperUrl(value)) return false;
        next.wallpaper.url = value ? validateWallpaperUrl(value) : '';
      } else if (path.indexOf('wallpaper.') === 0) {
        const key = path.slice(10);
        const bounds = { brightness: [0.35, 1.5], saturation: [0, 2], blur: [0, 12], dim: [0, 0.7], positionX: [0, 100], positionY: [0, 100] };
        if (key === 'scale') {
          if (value !== 'cover' && value !== 'contain') return false;
          next.wallpaper.scale = value;
        } else if (bounds[key]) {
          const n = Number(value);
          if (!Number.isFinite(n)) return false;
          next.wallpaper[key] = Math.max(bounds[key][0], Math.min(bounds[key][1], n));
        } else return false;
      } else return false;

      // History is recorded only after the requested change has been validated.
      recordProfileHistory(current, path);
      appConfig.profiles[current.id] = next;
      if (appearanceResolvedProfile && appearanceResolvedProfile.id === next.id) appearanceResolvedProfile = next;
      const continuousEdit = path.indexOf('colors.') === 0 || path.indexOf('veil.') === 0 || (path.indexOf('wallpaper.') === 0 && path !== 'wallpaper.url' && path !== 'wallpaper.scale');
      if (continuousEdit) scheduleConfigSave(); else saveConfig();
      if (continuousEdit) scheduleProfileThemeApply(next); else applyProfileTheme(next);
      if (path === 'wallpaper.url' || path === 'mode') setProfileWallpaper(next.wallpaper.url, true);
      if (!continuousEdit) refreshSettingsUI();
      return true;
    },
    resetActive: function () {
      const profile = getEditableProfile(); if (!profile) return false;
      recordProfileHistory(profile, 'reset');
      const source = BUILTIN_PROFILES[profile.sourcePresetId] || BUILTIN_PROFILES['builtin:porcelain-gold'];
      const light = BUILTIN_PROFILES['builtin:porcelain-gold'];
      const dark = BUILTIN_PROFILES['builtin:midnight'];
      profile.modePalettes = { light: { colors: deepClone(light.colors), veil: deepClone(light.veil) }, dark: { colors: deepClone(dark.colors), veil: deepClone(dark.veil) } };
      profile.mode = source.mode; profile.colors = deepClone(source.colors); profile.veil = deepClone(source.veil); profile.modePalettes[source.mode] = { colors: deepClone(source.colors), veil: deepClone(source.veil) }; profile.wallpaper = deepClone(source.wallpaper);
      appConfig.profiles[profile.id] = profile;
      saveConfig(); syncAppearanceController({ force: true }); return true;
    },
    renameActive: function (name) {
      const profile = getEditableProfile(); if (!profile) return false;
      recordProfileHistory(profile, 'name');
      profile.name = String(name || '').trim().slice(0, 48) || profile.name;
      appConfig.profiles[profile.id] = profile;
      saveConfig(); refreshSettingsUI(); return true;
    },
    deleteActive: function () {
      const profile = getEditableProfile(); if (!profile) return false;
      delete appConfig.profiles[profile.id];
      profileUndoStack.length = 0; profileRedoStack.length = 0; lastProfileHistory = null;
      if (appConfig.activeProfileId === profile.id) appConfig.activeProfileId = 'builtin:porcelain-gold';
      if (appConfig.preferences.manualProfileId === profile.id) appConfig.preferences.manualProfileId = appConfig.activeProfileId;
      if (appConfig.preferences.lightProfileId === profile.id) appConfig.preferences.lightProfileId = 'builtin:porcelain-gold';
      if (appConfig.preferences.darkProfileId === profile.id) appConfig.preferences.darkProfileId = 'builtin:midnight';
      appearanceResolvedProfileId = '';
      // Keep contextual assignments when their profile is deleted. Resolution
      // falls back to global plus valid sparse overrides and marks the assignment
      // for attention instead of silently discarding the user's context data.
      contextResolvedProfile = null;
      saveConfig(); syncAppearanceController({ force: true }); refreshSettingsUI(); return true;
    }
  };

  function setSettingsStatus(message, warning) {
    const node = document.getElementById('dat-theme-settings-status');
    if (!node) return;
    node.textContent = message || '';
    node.classList.toggle('dt-warning', !!warning);
  }
  const diagnosticErrors = [];
  function recordDiagnosticError(moduleName, error) {
    diagnosticErrors.push({ module: String(moduleName || 'unknown'), message: String(error && error.message || error || 'Unknown error').slice(0, 240), at: new Date().toISOString() });
    if (diagnosticErrors.length > 20) diagnosticErrors.shift();
  }
  function enterSafeMode() {
    try { localStorage.setItem(SAFE_MODE_KEY, '1'); }
    catch (_) { setSettingsStatus('Could not save the safe-mode flag.', true); return; }
    if (Host && typeof Host.enterSafeMode === 'function') { Host.enterSafeMode(); return; }
    window.location.reload();
  }
  // One throwaway WebGL context, created only when diagnostics are opened. On
  // Apple Silicon the renderer string should say "ANGLE Metal Renderer"; if it
  // says SwiftShader / Basic Render, nothing in the CSS can make the app faster
  // until the GPU path is restored. Cached because the string never changes.
  const graphicsInfoCache = { renderer: null, webgpu: null };
  function readGraphicsInfo() {
    if (graphicsInfoCache.renderer === null) {
      let renderer = 'unavailable';
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2') || probe.getContext('webgl');
        if (gl) {
          const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
          const raw = debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
          renderer = String(raw || 'unknown');
          const lose = gl.getExtension('WEBGL_lose_context');
          if (lose) lose.loseContext();
        }
      } catch (_) { renderer = 'unavailable'; }
      graphicsInfoCache.renderer = renderer;
    }
    if (graphicsInfoCache.webgpu === null) graphicsInfoCache.webgpu = !!(typeof navigator !== 'undefined' && navigator.gpu);
    return graphicsInfoCache;
  }
  function refreshDiagnostics() {
    const output = settingsOverlay && settingsOverlay.querySelector('#dt-diagnostics-content');
    if (!output) return;
    const active = getActiveProfile();
    const ids = [STYLE_ID, CORE_EXTRA_ID, EXTRA_ID, THEME_ENGINE_ID, SETTINGS_STYLE_ID];
    const selectorMap = {
      guildRail: 'nav[class*=\"guilds_\"]',
      sidebar: '[class*=\"sidebar_\"]',
      chat: '[class*=\"chatContent_\"]',
      members: '[class*=\"membersWrap_\"]',
      channelContainers: '#app-mount [class*=\"containerDefault_\"]',
      channelNameLabels: '#app-mount [class*=\"containerDefault_\"] [class*=\"name_\"]',
      routeChannelLinks: '#app-mount [class*=\"sidebar_\"] a[href*=\"/channels/\"]',
      routeChannelLinkText: '#app-mount [class*=\"sidebar_\"] a[href*=\"/channels/\"] :is(span, [class*=\"name\"], [class*=\"channelName\"])',
      mutedChannelRows: '#app-mount [class*=\"modeMuted_\"]',
      selectedChannelRows: '#app-mount [class*=\"modeSelected_\"]',
      mentionElements: '#app-mount :is(.mention, [class~=\"mention\"], [class*=\"mention_\"])',
      emojiImages: '#app-mount img.emoji, #app-mount img[class*=\"emoji\" i], #app-mount [class*=\"emoji\" i] img, #app-mount [data-type=\"emoji\"] img',
      emojiContainers: '#app-mount [class*=\"emoji\" i]:not(img), #app-mount [data-type=\"emoji\"]:not(img)',
      autocomplete: '[class*=\"autocomplete__\"]',
      menu: '[role=\"menu\"]',
      settingsNavigation: 'nav[aria-label*=\"User Settings\" i]'
    };
    const selectorLines = Object.keys(selectorMap).map(function (name) { let count = 0; try { count = document.querySelectorAll(selectorMap[name]).length; } catch (_) {} return '  ' + name + ': ' + count; });
    const styleLines = ids.map(function (id) { const node = document.getElementById(id); return '  ' + id + ': ' + (node ? (node.disabled ? 'disabled' : 'enabled') + ', ' + (node.textContent || '').length + ' CSS chars' : 'missing'); });
    const observers = (themeRootObservers ? themeRootObservers.size : 0) + (managedStyleObservers ? managedStyleObservers.size : 0) + [rootObserver, headObserver, bodyObserver, ownerObserver, rootWaitObserver].filter(Boolean).length;
    const graphicsInfo = readGraphicsInfo();
    output.textContent = [
      'Batman Theme ' + VERSION,
      'Owner: ' + (isRuntimeOwner() ? 'current' : 'not current'),
      'Theme: ' + (enabled ? 'enabled' : 'disabled'),
      'Profile: ' + active.name + ' (' + active.mode + ')',
      'Appearance mode: ' + appearanceState.selectedMode,
      'Effective appearance: ' + appearanceState.effectiveMode + ' — ' + appearanceState.reason,
      'Manual profile ID: ' + appConfig.preferences.manualProfileId,
      'Light profile ID: ' + appConfig.preferences.lightProfileId,
      'Dark profile ID: ' + appConfig.preferences.darkProfileId,
      'System preference: ' + appearanceState.systemPreference,
      'Schedule: ' + appConfig.preferences.schedule.lightAt + ' light / ' + appConfig.preferences.schedule.darkAt + ' dark',
      'Next transition: ' + (appearanceState.nextTransition ? appearanceState.nextTransition.toLocaleString() : 'not scheduled'),
      'Appearance listener active: ' + (appearanceState.listenerActive ? 'yes' : 'no'),
      'Appearance timer active: ' + (appearanceState.timerActive ? 'yes' : 'no'),
      'Appearance controller error: ' + (appearanceState.lastError || 'none'),
      'Text outline: ' + TEXT_OUTLINE_COLOR + ' / ' + (createDiscordThemeValues(active)['--dt-text-outline-width'] || 'unknown'),
      'GPU renderer: ' + graphicsInfo.renderer,
      'WebGPU API: ' + (graphicsInfo.webgpu ? 'present' : 'absent'),
      'Device pixel ratio: ' + (window.devicePixelRatio || 1) + ' — CPU threads: ' + (navigator.hardwareConcurrency || 'unknown'),
      'Context: ' + contextState.key,
      'Context assigned profile ID: ' + (contextState.assignedProfileId || 'none'),
      'Context profile source: ' + contextState.source,
      'Context warning: ' + (contextState.warning || 'none'),
      'Effective profile: ' + getEffectiveProfile().name + ' (' + getEffectiveProfile().mode + ')',
      'Wallpaper: ' + (active.wallpaper.url ? 'external URL' : (active.mode === 'dark' ? 'built-in dark' : 'built-in light')),
      'Wallpaper URL policy: ' + getWallpaperPolicyStatus(active.wallpaper.url),
      'Wallpaper load active: ' + (wallpaperLoadActive ? 'yes' : 'no'),
      'Wallpaper load method: ' + lastWallpaperLoadMethod,
      'Wallpaper average luminance: ' + (lastWallpaperAverageLuminance === null ? 'unavailable (likely cross-origin or not sampled)' : lastWallpaperAverageLuminance.toFixed(3)),
      'Decoded wallpaper cache: ' + decodedWallpaperCache.size + ' / 2',
      'Configuration bytes: ' + JSON.stringify(appConfig).length,
      'Configuration load warning: ' + (configLoadError || (configLoadWarnings.length ? configLoadWarnings.length + ' recoverable item(s) repaired or quarantined' : 'none')),
      'Configuration recovery copy: ' + (getOriginalRecoveryText() ? 'available' : 'not available'),
      'Configuration quarantine: ' + (configLoadQuarantine.length ? configLoadQuarantine.map(function (item) { return item.path + ' — ' + item.reason; }).join(' | ') : 'none'),
      'Quarantined configuration records: ' + configLoadQuarantine.length,
      'External Google Fonts: ' + (appConfig.preferences.loadGoogleFonts === true ? 'enabled (contacts Google)' : 'disabled (local fallback)'),
      'Wallpaper policy: HTTPS public DNS names only; IP literals/local suffixes/nonstandard ports blocked; up to 3 individually verified redirects; anonymous/no-credentials requests; 8 MiB transfer cap; 8,192 px per side and 16 MP declared-image limit; 15-second total load limit. Animated PNG/GIF/WebP, AVIF sequences, and AVIF grid/overlay/identity-derived items are rejected. AVIF size checks use declared ispe container properties; AV1 coded sequence headers are not independently parsed, so this is not a complete guarantee of decoder allocation for hostile AVIF files. DNS answers are checked through trusted DNS-over-HTTPS and only vetted results are passed to the HTTPS socket; live Discord verification confirmed the renderer lookup path. Redirects that the runtime follows without exposing each hop are refused.',
      'Observers: ' + observers,
      'Selector matches:', selectorLines.join('\n'),
      'Managed styles:', styleLines.join('\n'),
      'Recent module errors:', diagnosticErrors.length ? diagnosticErrors.map(function (x) { return '  ' + x.module + ': ' + x.message; }).join('\n') : '  none'
    ].join('\n');
  }

  function luminance(hex) {
    const rgb = hexToRgb(hex);
    const channels = [rgb.r, rgb.g, rgb.b].map(function (value) {
      const normalized = value / 255;
      return normalized <= 0.04045 ? normalized / 12.92 : Math.pow((normalized + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  }
  function contrastRatio(a, b) {
    const x = luminance(a), y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  function isMacPlatform() {
    const platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || navigator.userAgent || '';
    return /mac|iphone|ipad|ipod/i.test(String(platform));
  }
  function formatShortcutForPlatform(value) {
    const mac = isMacPlatform();
    return String(value || 'Alt+Shift+T').split('+').map(function (part) {
      const token = part.trim().toLowerCase();
      if (token === 'alt') return mac ? 'Option' : 'Alt';
      if (token === 'ctrl' || token === 'control') return 'Control';
      if (token === 'meta' || token === 'cmd') return mac ? 'Command' : 'Meta';
      if (token === 'shift') return 'Shift';
      return token.length === 1 ? token.toUpperCase() : token;
    }).join('+');
  }

  function parseSettingsShortcut(value) {
    if (typeof value !== 'string') return null;
    const parts = value.split('+').map(function (part) { return part.trim().toLowerCase(); }).filter(Boolean);
    if (parts.length < 2) return null;
    const key = parts[parts.length - 1];
    if (key.length !== 1 || !/^[a-z0-9.,;\[\]\\/`'=-]$/.test(key)) return null;
    const modifiers = new Set(parts.slice(0, -1));
    if (Array.from(modifiers).some(function (part) { return !['alt', 'shift', 'ctrl', 'control', 'meta', 'cmd'].includes(part); })) return null;
    const hasCtrl = modifiers.has('ctrl') || modifiers.has('control');
    const hasAlt = modifiers.has('alt');
    const hasMeta = modifiers.has('meta') || modifiers.has('cmd');
    const hasShift = modifiers.has('shift');
    if (!Array.from(modifiers).some(function (part) { return ['alt', 'ctrl', 'control', 'meta', 'cmd'].includes(part); })) return null;
    // Ctrl+Alt alone is AltGr on many keyboard layouts. Require another
    // modifier for that pair, and reserve Ctrl+Alt+Shift+D for the Theme Toggle.
    if (hasCtrl && hasAlt && !hasShift && !hasMeta) return null;
    if (hasCtrl && hasAlt && hasShift && !hasMeta && key === 'd') return null;
    return { modifiers: modifiers, key: key };
  }

  function normalizeSettingsShortcut(value) {
    const parsed = parseSettingsShortcut(value);
    if (!parsed) return '';
    const modifiers = parsed.modifiers;
    const parts = [];
    if (modifiers.has('ctrl') || modifiers.has('control')) parts.push('ctrl');
    if (modifiers.has('alt')) parts.push('alt');
    if (modifiers.has('shift')) parts.push('shift');
    if (modifiers.has('meta') || modifiers.has('cmd')) parts.push('meta');
    parts.push(parsed.key);
    return parts.join('+');
  }

  function getShortcutConflictWarning(value) {
    const normalized = normalizeSettingsShortcut(value);
    // This is a UX warning, not a complete or platform-specific conflict database.
    const knownConflicts = ['ctrl+k', 'ctrl+shift+u', 'ctrl+shift+d', 'ctrl+shift+c', 'ctrl+shift+i', 'ctrl+shift+j', 'ctrl+shift+m'];
    if (knownConflicts.includes(normalized)) {
      return 'Warning: This shortcut may conflict with native Discord features.';
    }
    return '';
  }

  function getCurrentContext() {
    const parts = String(location.pathname || '').split('/').filter(Boolean);
    if (parts[0] !== 'channels') return { type: 'global', id: 'global', key: 'global', label: 'Global appearance' };
    if (parts[1] === '@me' && /^\d{5,30}$/.test(parts[2] || '')) {
      return { type: 'dm', id: parts[2], key: 'dm:' + parts[2], label: 'Current DM', group: false };
    }
    if (!/^\d{5,30}$/.test(parts[1] || '')) return { type: 'global', id: 'global', key: 'global', label: 'Global appearance' };
    const guildId = parts[1];
    if (parts[2] === 'threads' && /^\d{5,30}$/.test(parts[3] || '')) {
      return { type: 'server', id: guildId, key: 'server:' + guildId, label: 'Current server · thread', threadId: parts[3], channelId: '' };
    }
    if (!/^\d{5,30}$/.test(parts[2] || '')) return { type: 'global', id: 'global', key: 'global', label: 'Global appearance' };
    const context = { type: 'server', id: guildId, key: 'server:' + guildId, label: 'Current server', channelId: parts[2] };
    if (/^\d{5,30}$/.test(parts[3] || '')) {
      context.threadId = parts[3];
      context.label = 'Current server · thread/forum post';
    }
    return context;
  }
  const contextState = { type: 'global', id: 'global', key: 'global', assignedProfileId: '', source: 'global', warning: '' };
  function getContextAssignment(context) {
    if (!context || (context.type !== 'server' && context.type !== 'dm')) return null;
    const collection = context.type === 'server' ? appConfig.assignments.servers : appConfig.assignments.dms;
    return collection && collection[context.id] ? collection[context.id] : null;
  }
  function resolveContextProfile(globalProfile, context) {
    const current = context || getCurrentContext();
    contextState.type = current.type;
    contextState.id = current.id;
    contextState.key = current.key;
    contextState.assignedProfileId = '';
    contextState.source = 'global';
    contextState.warning = '';
    const assignment = getContextAssignment(current);
    if (!assignment) return globalProfile;
    contextState.assignedProfileId = assignment.profileId;
    const assignedRecord = getProfile(assignment.profileId);
    // Time-locked presets can never be pinned to a server, DM, or channel.
    const assigned = assignedRecord && assignedRecord.timeLocked ? null : assignedRecord;
    let base = globalProfile;
    if (!assigned) {
      contextState.warning = 'The assigned profile is missing. Global appearance is being used with this context\'s valid independent overrides; the assignment was preserved.';
    } else {
      const modeAware = profileForAppearanceMode(assigned, globalProfile.mode);
      if (modeAware) {
        base = modeAware;
        contextState.source = current.type === 'server' ? 'server assignment' : 'DM assignment';
      } else {
        contextState.warning = 'The assigned profile has no usable ' + globalProfile.mode + ' palette. Global appearance is being used with this context\'s valid independent overrides.';
      }
    }
    const overrides = assignment.overrides || { colors: {}, veil: {}, wallpaper: {} };
    const merged = Object.assign({}, base, {
      colors: Object.assign({}, base.colors, overrides.colors || {}),
      veil: Object.assign({}, base.veil, overrides.veil || {}),
      wallpaper: Object.assign({}, base.wallpaper || {}, overrides.wallpaper || {})
    });
    delete merged.timeLocked;
    return merged;
  }

  function ensureSettingsStyle() {
    if (!document.head) return;
    let style = document.getElementById(SETTINGS_STYLE_ID);
    if (!style) { style = document.createElement('style'); style.id = SETTINGS_STYLE_ID; style.textContent = SETTINGS_CSS; document.head.appendChild(style); }
    rememberManagedDomNode(SETTINGS_STYLE_ID, style);
  }

  let settingsOverlay = null;
  let lastSettingsFocus = null;
  let navigationCleanup = null;

  function encodeProfileShareCode(profile) {
    const source = profile || getActiveProfile();
    const payload = {
      version: 1,
      name: source.name,
      mode: source.mode,
      colors: deepClone(source.colors),
      veil: deepClone(source.veil),
      modePalettes: source.modePalettes ? deepClone(source.modePalettes) : undefined,
      wallpaperUrl: source.wallpaper && source.wallpaper.url ? source.wallpaper.url : undefined
    };
    const json = JSON.stringify(payload);
    const bytes = new TextEncoder().encode(json);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    const code = 'dtp1:' + btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    if (code.length > 32768) throw new Error('This profile is too large for a 32 KiB share code.');
    return code;
  }
  function validateSharePalette(palette, path) {
    if (!isPlainRecord(palette)) throw new Error(path + ' must be an object.');
    Object.keys(palette).forEach(function (key) { if (key !== 'colors' && key !== 'veil') throw new Error('Unsupported share palette field: ' + key); });
    if (!isPlainRecord(palette.colors) || !isPlainRecord(palette.veil)) throw new Error(path + ' requires colors and veil records.');
    Object.keys(palette.colors).forEach(function (key) {
      if (!COLOR_FIELDS.some(function (field) { return field[0] === key; }) || typeof palette.colors[key] !== 'string' || !/^#[0-9a-f]{6}$/i.test(palette.colors[key])) throw new Error('Invalid share color: ' + key);
    });
    Object.keys(palette.veil).forEach(function (key) {
      const value = palette.veil[key];
      if (!VEIL_FIELDS.some(function (field) { return field[0] === key; }) || typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) throw new Error('Invalid share veil: ' + key);
    });
  }
  function decodeProfileShareCode(code) {
    if (typeof code !== 'string' || code.length > 32768 || code.indexOf('dtp1:') !== 0) throw new Error('Enter a dtp1: share code no larger than 32 KiB.');
    const encoded = code.slice(5);
    if (!/^[A-Za-z0-9_-]+$/.test(encoded)) throw new Error('The share code uses invalid base64url encoding.');
    let json = '';
    try {
      const binary = atob(encoded.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - encoded.length % 4) % 4));
      const bytes = Uint8Array.from(binary, function (character) { return character.charCodeAt(0); });
      json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (_) { throw new Error('The share code is not valid base64url-encoded UTF-8.'); }
    let payload;
    try { payload = JSON.parse(json); } catch (_) { throw new Error('The share code does not contain valid JSON.'); }
    if (!isPlainRecord(payload) || payload.version !== 1) throw new Error('Unsupported profile share-code version.');
    const allowed = new Set(['version', 'name', 'mode', 'colors', 'veil', 'modePalettes', 'wallpaperUrl']);
    Object.keys(payload).forEach(function (key) { if (!allowed.has(key)) throw new Error('Unsupported or forbidden share-code field: ' + key); });
    if (typeof payload.name !== 'string' || !payload.name.trim() || payload.name.length > 48) throw new Error('The shared profile name is invalid.');
    if (payload.mode !== 'light' && payload.mode !== 'dark') throw new Error('The shared profile mode is invalid.');
    validateSharePalette(Object.assign(Object.create(null), { colors: payload.colors, veil: payload.veil }), 'Share profile');
    if (payload.modePalettes !== undefined) {
      if (!isPlainRecord(payload.modePalettes)) throw new Error('Shared mode palettes must be an object.');
      Object.keys(payload.modePalettes).forEach(function (mode) {
        if (mode !== 'light' && mode !== 'dark') throw new Error('Unknown shared mode palette.');
        validateSharePalette(payload.modePalettes[mode], 'Shared ' + mode + ' palette');
      });
    }
    if (payload.wallpaperUrl !== undefined && (typeof payload.wallpaperUrl !== 'string' || (payload.wallpaperUrl && !validateWallpaperUrl(payload.wallpaperUrl)))) throw new Error('The shared wallpaper URL is invalid or blocked.');
    return normalizeUserProfile({
      name: payload.name.trim(), mode: payload.mode, colors: payload.colors, veil: payload.veil,
      modePalettes: payload.modePalettes, wallpaper: { url: payload.wallpaperUrl || '' }
    }, 'user:00000000-0000-0000-0000-000000000000');
  }

  function profileOptionsMarkup(mode) {
    const options = Object.keys(BUILTIN_PROFILES).map(function (id) {
      const p = BUILTIN_PROFILES[id]; return { id: id, name: p.name + ' · built-in', profile: p };
    }).concat(Object.keys(appConfig.profiles).map(function (id) {
      return { id: id, name: appConfig.profiles[id].name + ' · custom', profile: appConfig.profiles[id] };
    })).filter(function (option) {
      if (option.profile && option.profile.timeLocked) return false;
      return !mode || !!profileForAppearanceMode(option.profile, mode);
    });
    return options.map(function (o) { return '<option value="' + o.id.replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '">' + o.name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</option>'; }).join('');
  }

  let closeActionDialog = null;
  function showActionDialog(options) {
    return new Promise(function (resolve) {
      if (!settingsOverlay) { resolve(null); return; }
      const host = settingsOverlay.querySelector('#dt-action-dialog');
      if (!host) { resolve(null); return; }
      const previousFocus = document.activeElement;
      const opts = options || {};
      host.replaceChildren();
      host.hidden = false;
      const card = document.createElement('div');
      card.className = 'dt-action-card';
      card.setAttribute('role', opts.input ? 'dialog' : 'alertdialog');
      card.setAttribute('aria-modal', 'true');
      const title = document.createElement('h3'); title.id = 'dt-action-dialog-title'; title.textContent = opts.title || 'Batman Theme';
      card.setAttribute('aria-labelledby', title.id);
      const message = document.createElement('p'); message.textContent = opts.message || '';
      card.appendChild(title); card.appendChild(message);
      let input = null;
      if (opts.input) {
        input = document.createElement('input'); input.type = 'text'; input.maxLength = 48;
        input.value = opts.value || ''; input.setAttribute('aria-label', opts.label || 'Name');
        card.appendChild(input);
      }
      const buttons = document.createElement('div'); buttons.className = 'dt-action-buttons';
      let settled = false;
      function onBackdrop(event) { if (event.target === host) finish(null); }
      function finish(value) {
        if (settled) return;
        settled = true;
        host.removeEventListener('click', onBackdrop);
        if (closeActionDialog === finish) closeActionDialog = null;
        host.hidden = true; host.replaceChildren();
        if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') previousFocus.focus();
        resolve(value);
      }
      closeActionDialog = finish;
      (opts.choices || [{label: opts.cancelLabel || 'Cancel', value: null}, {label: opts.confirmLabel || 'Continue', value: opts.input ? 'submit' : true}]).forEach(function (choice) {
        const button = document.createElement('button'); button.type = 'button'; button.textContent = choice.label;
        button.addEventListener('click', function () {
          if (choice.value === 'submit') finish(input ? input.value.trim() : '');
          else finish(choice.value);
        });
        buttons.appendChild(button);
      });
      card.appendChild(buttons); host.appendChild(card);
      if (input) { input.focus(); input.select(); }
      else { const first = buttons.querySelector('button'); if (first) first.focus(); }
      if (input) input.addEventListener('keydown', function (event) { if (event.key === 'Enter') { event.preventDefault(); finish(input.value.trim()); } });
      host.addEventListener('click', onBackdrop);
    });
  }
  function askForName(title, initialValue) {
    return showActionDialog({ title: title, message: 'Choose a profile name (up to 48 characters).', input: true, label: 'Profile name', value: initialValue, confirmLabel: 'Save' });
  }
  function askForConfirmation(title, message, confirmLabel) {
    return showActionDialog({ title: title, message: message, confirmLabel: confirmLabel || 'Continue', cancelLabel: 'Cancel' });
  }

  let pendingShareProfile = null;
  function buildSettingsOverlay() {
    if (!document.body) return settingsOverlay;
    // Singleton guard: reuse the live overlay, and discard a detached or
    // duplicated node left behind by a previous runtime, hot reload, or
    // second plugin copy. Only one settings dialog may exist at a time.
    if (settingsOverlay && settingsOverlay.isConnected) return settingsOverlay;
    settingsOverlay = null;
    document.querySelectorAll('#dat-theme-settings-overlay').forEach(function (node) { node.remove(); });
    ensureSettingsStyle();
    const overlay = document.createElement('div');
    overlay.id = 'dat-theme-settings-overlay';
    overlay.hidden = true;
    overlay.innerHTML = `
      <section id="dat-theme-settings-dialog" role="dialog" aria-modal="true" aria-labelledby="dat-theme-settings-title" tabindex="-1">
        <div class="dt-top"><div><h2 id="dat-theme-settings-title">Batman Theme Settings</h2><p id="dat-theme-context">Global appearance</p></div><button type="button" id="dt-close" aria-label="Close Batman Theme settings">Close ✕</button></div>
        <div id="dt-first-run" class="dt-section" hidden><h3>Welcome to Batman Theme</h3><p>Choose a starting appearance. You can customize colors and wallpaper later. Reopen these settings anytime with <span id="dt-welcome-shortcut">Alt+Shift+T</span>.</p><div class="dt-grid"><label class="dt-field">Starting preset<select id="dt-welcome-preset"><option value="builtin:batman" selected>Batman</option><option value="builtin:porcelain-gold">Porcelain Gold</option><option value="builtin:midnight">Midnight</option><option value="builtin:minimal">Minimal</option><option value="builtin:clarity">Clarity</option></select></label><label class="dt-field">Mode<select id="dt-welcome-mode"><option value="light">Light</option><option value="dark" selected>Dark</option></select></label></div><label class="dt-field">Optional wallpaper image URL<input id="dt-welcome-wallpaper" type="url" placeholder="https://example.com/background.jpg" autocomplete="url"></label><div class="dt-actions"><button id="dt-welcome-apply" type="button">Use this appearance</button><button id="dt-welcome-skip" type="button">Skip setup</button></div></div>
        <div class="dt-section"><h3>Appearance profile</h3><div class="dt-grid"><label class="dt-field">Active profile<select id="dt-profile-select"></select></label><label class="dt-field">Color mode<select id="dt-mode"><option value="light">Light</option><option value="dark">Dark</option></select><span class="dt-small">Each mode remembers its own colors and veils. Wallpaper URL and adjustments are shared across modes.</span></label></div><div class="dt-actions" style="margin-top:10px"><button id="dt-duplicate" type="button">Duplicate to edit</button><button id="dt-rename" type="button">Rename</button><button id="dt-delete" type="button">Delete profile</button><button id="dt-reset-profile" type="button">Reset to preset</button><button id="dt-undo" type="button" disabled>Undo</button><button id="dt-redo" type="button" disabled>Redo</button></div><p class="dt-small" id="dt-profile-note">Built-in presets are read-only. Duplicate one to customize it.</p></div>
        <div class="dt-section"><h3>Automatic Appearance</h3><div class="dt-grid"><label class="dt-field">Appearance mode<select id="dt-appearance-mode"><option value="manual">Manual</option><option value="system">System preference</option><option value="scheduled">Scheduled</option></select></label><label class="dt-field">Light profile<select id="dt-light-profile"></select></label><label class="dt-field">Dark profile<select id="dt-dark-profile"></select></label><label class="dt-field">Light starts at<input id="dt-light-at" type="time" value="07:00" required></label><label class="dt-field">Dark starts at<input id="dt-dark-at" type="time" value="19:00" required></label></div><p id="dt-appearance-effective" class="dt-small" aria-live="polite"></p><p id="dt-appearance-next" class="dt-small"></p><p id="dt-appearance-warning" class="dt-small dt-warning" role="status"></p><p class="dt-small">Manual preserves your selected profile. System follows your operating system. Scheduled uses local wall-clock time, including midnight and daylight-saving transitions. Returning to Manual restores your manual profile.</p></div>
        <div class="dt-section"><h3>Time-locked modes</h3><p class="dt-small">These automatic windows are built in and cannot be changed or disabled. During each window the matching profile takes over (overriding manual, system, and scheduled appearance and any per-server/DM assignment), then your normal appearance returns automatically.</p><ul class="dt-small" style="margin:6px 0 10px;padding-left:18px"><li><strong>Catwoman</strong> - 12:00 AM to 1:00 AM (00:00-01:00)</li><li><strong>Joker</strong> - 2:00 AM to 3:00 AM (02:00-03:00)</li></ul><p class="dt-small">If a daylight-saving change skips the hour a window starts in, the window runs at the first valid local hour instead (for example 03:00-04:00) and keeps its full length.</p><p id="dt-locked-status" class="dt-small" aria-live="polite"></p><div class="dt-actions"><button id="dt-preview-catwoman" type="button">Preview Catwoman (6s)</button><button id="dt-preview-joker" type="button">Preview Joker (6s)</button></div></div>
         <div class="dt-section"><h3>Transitions, sounds, and Alfred notices</h3><div class="dt-grid"><label class="dt-field"><span><input id="dt-effects-enabled" type="checkbox"> Bat-signal and cape transition effects</span></label><label class="dt-field"><span><input id="dt-audio-muted" type="checkbox"> Mute theme sounds</span></label><label class="dt-field">Theme volume<input id="dt-audio-volume" type="range" min="0" max="100" step="1" value="40"></label><label class="dt-field"><span><input id="dt-alfred-notifications" type="checkbox"> Alfred-style notices for this theme</span></label></div><div class="dt-actions"><label class="dt-field">Mute toggle shortcut<input id="dt-audio-mute-shortcut" type="text" maxlength="40" aria-label="Theme sound mute keyboard shortcut"></label><button id="dt-audio-mute-shortcut-save" type="button">Save mute shortcut</button></div><p class="dt-small" id="dt-audio-mute-help">Current mute shortcut: Ctrl+Shift+M. This is rebindable; Ctrl+Shift+M can also toggle Discord's own mute, so change it here if the two clash.</p><p class="dt-small">Effects and sounds play when a time-locked mode starts. Sounds are short synthesized placeholders that respect the volume and mute settings. Alfred restyles this theme's own messages only; Discord's own notifications are never intercepted.</p></div>
         <div class="dt-section"><h3>Contextual customization</h3><p id="dt-context-assignment-label" class="dt-small"></p><div class="dt-grid"><label class="dt-field">Assigned base profile<select id="dt-context-profile"></select></label></div><label class="dt-field">Sparse overrides JSON<textarea id="dt-context-overrides" rows="5" spellcheck="false" placeholder='{"colors":{"accent":"#4a73c6"},"veil":{"chat":0.4},"wallpaper":{"dim":0.2}}'></textarea></label><p class="dt-small">Only supplied fields replace the assigned profile. Allowed sections: colors, veil, wallpaper. Leave overrides as {} for none. Server profiles inherit across channels, threads, forums, voice, and stage views; DM profiles use the conversation channel ID.</p><div class="dt-actions"><button id="dt-context-save" type="button">Save context assignment</button><button id="dt-context-remove" type="button">Remove assignment</button></div><p id="dt-context-warning" class="dt-small dt-warning" role="status"></p></div>
        <div class="dt-section"><h3>Profile share codes</h3><div class="dt-actions"><button id="dt-share-create" type="button">Create code for editor profile</button></div><label class="dt-field">Share code output<input id="dt-share-output" type="text" readonly></label><label class="dt-field">Paste a dtp1: share code<textarea id="dt-share-input" rows="3" spellcheck="false"></textarea></label><div class="dt-actions"><button id="dt-share-preview" type="button">Validate and preview</button><button id="dt-share-import" type="button" disabled>Import profile</button></div><label class="dt-field"><span><input id="dt-share-allow-wallpaper" type="checkbox"> Allow this import to use and load its wallpaper URL</span></label><p id="dt-share-preview-text" class="dt-small" aria-live="polite">Share codes contain no account, guild, channel, or assignment data. Wallpaper URLs are never fetched during validation or preview.</p></div>
        <div class="dt-section"><h3>Colors</h3><div class="dt-grid" id="dt-colors"></div><p class="dt-small" id="dt-contrast" aria-live="polite"></p><div id="dt-contrast-matrix"></div><div id="dt-preview" style="margin-top:10px;padding:14px;border-radius:10px;border:1px solid #bdc9da"><strong>Preview message</strong><p>This is an example of profile text and surface colors.</p><button type="button">Accent button</button></div><p class="dt-small">Contrast feedback covers known solid color pairs only. Text over arbitrary wallpaper images is not measured.</p></div>
        <div class="dt-section"><h3>Wallpaper</h3><label class="dt-field">Direct HTTPS image URL<input id="dt-wallpaper-url" type="url" placeholder="https://example.com/background.jpg" autocomplete="url"></label><p id="dt-wallpaper-url-status" class="dt-small" aria-live="polite"></p><div class="dt-actions" style="margin-top:10px"><button id="dt-wallpaper-apply" type="button">Apply image link</button><button id="dt-wallpaper-cancel" type="button" disabled>Cancel loading</button><button id="dt-wallpaper-reset" type="button">Use profile default background</button></div><p class="dt-small">Use a direct HTTPS image link, not a webpage. Desktop wallpaper requests use HTTPS without Discord account cookies or referrer headers. Redirects are not followed automatically; each destination is checked before the next request. Public-looking HTTPS hostnames only; IP literals, local/reserved names, nonstandard ports, unsafe redirects, and more than three redirect hops are rejected. DNS rebinding mitigation: all DNS answers are checked for public IPv4/IPv6 addresses and only the vetted result is passed to the HTTPS socket. Live Discord verification confirmed that the renderer honors this lookup option. Redirects that the desktop runtime follows without exposing each hop are refused rather than followed. Downloads are limited to 8 MB. Static PNG, single-frame GIF, non-animated WebP, BMP, JPEG and eligible AVIF are supported. Animated PNG/APNG, multi-frame GIF, animated WebP, AVIF sequences, and AVIF grid/overlay/identity-derived images are rejected before browser decoding. Image limits are 8,192 pixels per side and 16 megapixels. AVIF limits are based on declared ispe container dimensions; the AV1 coded sequence header is not independently parsed, so malicious AVIF streams may not be fully bounded by this metadata check. The desktop build does not use a direct-image fallback if Blob loading is blocked by Discord CSP. If the desktop HTTPS adapter is unavailable or safety checks fail, the previous wallpaper stays in place. Each load has a 15-second total limit and can be cancelled.</p><div class="dt-grid" id="dt-wallpaper-controls"></div><div class="dt-grid" id="dt-veils"></div></div>
        <div class="dt-section"><h3>Backup and restore</h3><div class="dt-actions"><button id="dt-export" type="button">Export configuration JSON</button><label class="dt-field">Import JSON<input id="dt-import" type="file" accept="application/json,.json"></label><button id="dt-restore-backup" type="button">Restore pre-import backup</button></div><p class="dt-small">Exports include profiles, preferences, and assignments. Wallpaper URLs are included; external image files are not downloaded.</p><div id="dt-config-recovery" hidden><p id="dt-config-recovery-message" class="dt-warning" role="status"></p><div class="dt-actions"><button id="dt-export-recovery" type="button">Export original recovery copy</button><button id="dt-restore-load-recovery" type="button">Attempt to restore original copy</button><button id="dt-discard-config" type="button">Discard saved configuration and start fresh</button></div></div></div>
        <div class="dt-section"><h3>External fonts</h3><p id="dt-fonts-migration-notice" class="dt-small dt-warning" hidden>External fonts are now opt-in. If typography changed after updating, enable Load Google Fonts below. Otherwise Batman Theme uses local fallback fonts. <button id="dt-fonts-notice-dismiss" type="button">Dismiss</button></p><label class="dt-field"><span><input id="dt-google-fonts" type="checkbox"> Load Google Fonts</span></label><p class="dt-small">Disabled by default. When enabled, Discord contacts fonts.googleapis.com and fonts.gstatic.com for Zen Maru Gothic, DM Mono, and Fraunces. Otherwise Batman Theme uses the local fallback font stack.</p></div>
        <div class="dt-section"><h3>Performance</h3><label class="dt-field"><span><input id="dt-performance-mode" type="checkbox"> Performance mode</span></label><p class="dt-small">Disables optional blur and decorative transitions. Accent-colored text outlines, core colors, badges, mentions, and wallpaper remain active.</p></div>
        <div class="dt-section"><h3>Keyboard shortcut</h3><div class="dt-actions"><label class="dt-field">Settings shortcut<input id="dt-shortcut" type="text" maxlength="40" aria-label="Batman Theme settings keyboard shortcut"></label><button id="dt-shortcut-save" type="button">Save shortcut</button></div><p class="dt-small" id="dt-shortcut-platform-help">On Mac, Alt is the Option key. The default is Option+Shift+T on Mac and Alt+Shift+T on Windows/Linux. Command/Meta shortcuts can also be configured.</p><label class="dt-field"><span><input id="dt-preset-palette-enabled" type="checkbox"> Enable preset command palette</span></label><div class="dt-actions"><label class="dt-field">Preset palette shortcut<input id="dt-preset-palette-shortcut" type="text" maxlength="40" aria-label="Preset command palette shortcut"></label><button id="dt-preset-palette-save" type="button">Save palette shortcut</button></div><p class="dt-small">Default: Ctrl+Shift+P. The palette is keyboard accessible, does not run while typing, and can be disabled or reassigned to avoid Discord shortcut conflicts.</p></div><div class="dt-section"><h3>About and recovery</h3><p class="dt-small">Batman Theme ${VERSION} (Batman Edition · desktop preview) · Current context: <span id="dt-context-type">Global</span>. This release edits the global profile.</p><div class="dt-actions"><button id="dt-reset-enabled" type="button">Enable theme</button><button id="dt-safe-mode" type="button">Enter safe mode</button></div><p class="dt-small" id="dt-recovery-shortcuts">Theme toggle: Ctrl+Alt+Shift+D. Emergency safe mode: Ctrl+Shift+F12. On Mac, Ctrl means Control and Alt means Option. In safe mode, press the safe-mode shortcut again to return to normal startup.</p><details id="dt-diagnostics"><summary>Diagnostics</summary><pre id="dt-diagnostics-content" aria-live="polite"></pre><button id="dt-diagnostics-refresh" type="button">Refresh diagnostics</button></details></div>
        <div id="dt-action-dialog" hidden></div><p id="dat-theme-settings-status" class="dt-status" role="status" aria-live="polite"></p>
      </section>`;
    document.body.appendChild(overlay);
    settingsOverlay = overlay;
    overlay.addEventListener('click', function (event) { if (event.target === overlay) closeSettings(); });
    overlay.querySelector('#dt-close').addEventListener('click', closeSettings);
    overlay.querySelector('#dt-profile-select').addEventListener('change', function (e) { profileStore.setActive(e.target.value); });
    overlay.querySelector('#dt-welcome-preset').addEventListener('change', function (e) { const preset = BUILTIN_PROFILES[e.target.value]; if (preset) overlay.querySelector('#dt-welcome-mode').value = preset.mode; });
    function finishFirstRun(skip) {
      if (!skip) {
        const id = overlay.querySelector('#dt-welcome-preset').value;
        const selectedMode = overlay.querySelector('#dt-welcome-mode').value;
        const wallpaperUrl = overlay.querySelector('#dt-welcome-wallpaper').value.trim();
        if (wallpaperUrl && !validateWallpaperUrl(wallpaperUrl)) { setSettingsStatus('Enter a valid HTTPS image URL or leave the wallpaper field empty.', true); return; }
        const preset = BUILTIN_PROFILES[id] || BUILTIN_PROFILES['builtin:porcelain-gold'];
        profileStore.setActive(preset.id);
        if (preset.mode !== selectedMode) { profileStore.duplicate(preset.id, preset.name + ' Custom'); profileStore.updateActive('mode', selectedMode); }
        if (wallpaperUrl) {
          if (!getEditableProfile()) profileStore.duplicate(preset.id, preset.name + ' Custom');
          profileStore.updateActive('wallpaper.url', wallpaperUrl);
        }
      }
      appConfig.preferences.setupComplete = true; saveConfig(); overlay.querySelector('#dt-first-run').hidden = true; refreshSettingsUI(); setSettingsStatus(skip ? 'Setup skipped. You can choose a preset in Appearance.' : 'Your starting appearance is ready.');
    }
    overlay.querySelector('#dt-welcome-apply').addEventListener('click', function () { finishFirstRun(false); });
    overlay.querySelector('#dt-welcome-skip').addEventListener('click', function () { finishFirstRun(true); });
    overlay.querySelector('#dt-duplicate').addEventListener('click', async function () {
      const current = getActiveProfile();
      const name = await askForName('Duplicate profile', current.name + ' Copy');
      if (typeof name === 'string' && name.trim()) { profileStore.duplicate(current.id, name.trim()); setSettingsStatus('Profile created.'); }
    });
    overlay.querySelector('#dt-rename').addEventListener('click', async function () {
      const current = getEditableProfile(); if (!current) return;
      const name = await askForName('Rename profile', current.name);
      if (typeof name === 'string' && name.trim()) { profileStore.renameActive(name); setSettingsStatus('Profile renamed.'); }
    });
    overlay.querySelector('#dt-reset-profile').addEventListener('click', async function () {
      if (!getEditableProfile()) return;
      if (await askForConfirmation('Reset profile', 'Restore this custom profile to its original built-in preset?', 'Reset')) { profileStore.resetActive(); setSettingsStatus('Profile reset to its source preset.'); }
    });
    overlay.querySelector('#dt-delete').addEventListener('click', async function () {
      const current = getEditableProfile(); if (!current) return;
      if (await askForConfirmation('Delete profile', 'Delete "' + current.name + '"? Context assignments will be preserved and fall back to global appearance until repaired.', 'Delete')) {
        profileStore.deleteActive(); setSettingsStatus('Profile deleted.');
      }
    });
    overlay.querySelector('#dt-undo').addEventListener('click', function () { if (undoProfileEdit()) setSettingsStatus('Last profile edit undone.'); updateHistoryButtons(); });
    overlay.querySelector('#dt-redo').addEventListener('click', function () { if (redoProfileEdit()) setSettingsStatus('Profile edit redone.'); updateHistoryButtons(); });
    overlay.querySelector('#dt-mode').addEventListener('change', function (e) {
      if (profileStore.updateActive('mode', e.target.value)) {
        syncAppearanceController({ force: true });
        setSettingsStatus('Color mode updated.');
      }
    });
    overlay.querySelector('#dt-appearance-mode').addEventListener('change', function (event) {
      appConfig.preferences.appearanceMode = event.target.value;
      saveConfig();
      startAppearanceController();
      syncAppearanceController({ force: true });
      setSettingsStatus(event.target.value === 'manual' ? 'Manual appearance restored.' : 'Automatic appearance updated.');
    });
    overlay.querySelector('#dt-light-profile').addEventListener('change', function (event) {
      appConfig.preferences.lightProfileId = event.target.value;
      saveConfig(); syncAppearanceController({ force: true });
    });
    overlay.querySelector('#dt-dark-profile').addEventListener('change', function (event) {
      appConfig.preferences.darkProfileId = event.target.value;
      saveConfig(); syncAppearanceController({ force: true });
    });
    function saveAppearanceSchedule() {
      const schedule = { lightAt: overlay.querySelector('#dt-light-at').value, darkAt: overlay.querySelector('#dt-dark-at').value };
      try { validateScheduleRecord(schedule); }
      catch (error) { setSettingsStatus(String(error && error.message || error), true); refreshSettingsUI(); return; }
      appConfig.preferences.schedule = schedule;
      saveConfig(); syncAppearanceController({ force: true });
      setSettingsStatus('Appearance schedule saved.');
    }
    overlay.querySelector('#dt-light-at').addEventListener('change', saveAppearanceSchedule);
    overlay.querySelector('#dt-dark-at').addEventListener('change', saveAppearanceSchedule);
    overlay.querySelector('#dt-context-save').addEventListener('click', function () {
      const context = getCurrentContext();
      if (context.type !== 'server' && context.type !== 'dm') { setSettingsStatus('Open a server channel or DM before saving a context assignment.', true); return; }
      const profileId = overlay.querySelector('#dt-context-profile').value;
      if (!getProfile(profileId)) { setSettingsStatus('Choose a valid base profile for this context.', true); return; }
      let overrides;
      try {
        const parsed = JSON.parse(overlay.querySelector('#dt-context-overrides').value.trim() || '{}');
        overrides = normalizeAssignmentOverrides(parsed);
        if (overrides.wallpaper.url && !validateWallpaperUrl(overrides.wallpaper.url)) throw new Error('The wallpaper override URL is invalid or blocked by the safety policy.');
      } catch (error) { setSettingsStatus('Overrides were not saved: ' + String(error && error.message || error), true); return; }
      const collection = context.type === 'server' ? appConfig.assignments.servers : appConfig.assignments.dms;
      collection[context.id] = { profileId: profileId, overrides: overrides };
      saveConfig(); syncAppearanceController({ force: true });
      setSettingsStatus((context.type === 'server' ? 'Server' : 'DM') + ' appearance saved.');
    });
    overlay.querySelector('#dt-context-remove').addEventListener('click', function () {
      const context = getCurrentContext();
      if (context.type !== 'server' && context.type !== 'dm') return;
      const collection = context.type === 'server' ? appConfig.assignments.servers : appConfig.assignments.dms;
      delete collection[context.id];
      saveConfig(); syncAppearanceController({ force: true });
      setSettingsStatus('Context assignment removed. Global appearance is active here.');
    });
    overlay.querySelector('#dt-share-create').addEventListener('click', async function () {
      try {
        const code = encodeProfileShareCode(getActiveProfile());
        overlay.querySelector('#dt-share-output').value = code;
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          try { await navigator.clipboard.writeText(code); setSettingsStatus('Profile-only share code created and copied.'); }
          catch (_) { overlay.querySelector('#dt-share-output').select(); setSettingsStatus('Share code created. Copy it from the output field.'); }
        } else { overlay.querySelector('#dt-share-output').select(); setSettingsStatus('Share code created. Copy it from the output field.'); }
      } catch (error) { setSettingsStatus(String(error && error.message || error), true); }
    });
    overlay.querySelector('#dt-share-input').addEventListener('input', function () {
      pendingShareProfile = null;
      overlay.querySelector('#dt-share-import').disabled = true;
      overlay.querySelector('#dt-share-preview-text').textContent = 'Validate the edited code before importing. Wallpaper URLs are never fetched during validation or preview.';
    });
    overlay.querySelector('#dt-share-preview').addEventListener('click', function () {
      try {
        pendingShareProfile = decodeProfileShareCode(overlay.querySelector('#dt-share-input').value.trim());
        const wallpaperUrl = pendingShareProfile.wallpaper.url;
        const host = wallpaperUrl ? new URL(wallpaperUrl).hostname : 'none';
        overlay.querySelector('#dt-share-preview-text').textContent = 'Valid profile: ' + pendingShareProfile.name + ' · ' + pendingShareProfile.mode + ' · wallpaper host: ' + host + '. No wallpaper request has been made.';
        overlay.querySelector('#dt-share-import').disabled = false;
        setSettingsStatus('Share code validated. Review the preview and wallpaper opt-in before importing.');
      } catch (error) {
        pendingShareProfile = null;
        overlay.querySelector('#dt-share-import').disabled = true;
        setSettingsStatus('Share code rejected: ' + String(error && error.message || error), true);
      }
    });
    overlay.querySelector('#dt-share-import').addEventListener('click', function () {
      if (!pendingShareProfile) return;
      const allowWallpaper = overlay.querySelector('#dt-share-allow-wallpaper').checked;
      const profile = deepClone(pendingShareProfile);
      const newId = createProfileId();
      profile.id = newId;
      profile.kind = 'user';
      if (!allowWallpaper) profile.wallpaper.url = '';
      appConfig.profiles[newId] = profile;
      pendingShareProfile = null;
      overlay.querySelector('#dt-share-import').disabled = true;
      profileStore.setActive(newId);
      setSettingsStatus(allowWallpaper ? 'Profile imported; its wallpaper may now load through the normal security pipeline.' : 'Profile imported without its wallpaper URL. No wallpaper request was made.');
    });
    overlay.querySelector('#dt-wallpaper-apply').addEventListener('click', function () {
      const value = overlay.querySelector('#dt-wallpaper-url').value.trim();
      if (value && !validateWallpaperUrl(value)) { setSettingsStatus('Enter a valid HTTPS image URL without credentials.', true); return; }
      if (!profileStore.updateActive('wallpaper.url', value)) { setSettingsStatus('Duplicate this built-in profile before editing its wallpaper.', true); return; }
      setSettingsStatus(value ? 'Checking image link…' : 'Using the built-in wallpaper.');
    });
    overlay.querySelector('#dt-wallpaper-cancel').addEventListener('click', function () { cancelCurrentWallpaperLoad('Wallpaper loading cancelled. The previous wallpaper was kept.'); });
    overlay.querySelector('#dt-wallpaper-reset').addEventListener('click', function () {
      if (!profileStore.updateActive('wallpaper.url', '')) setSettingsStatus('Duplicate this built-in profile before editing its wallpaper.', true);
      else setSettingsStatus('Built-in wallpaper selected.');
    });
    overlay.querySelector('#dt-shortcut-save').addEventListener('click', function () {
      const value = overlay.querySelector('#dt-shortcut').value.trim();
      if (!parseSettingsShortcut(value)) { setSettingsStatus('Use a shortcut such as Alt+Shift+T with at least one modifier.', true); return; }
      const conflictWarning = getShortcutConflictWarning(value);
      appConfig.preferences.settingsShortcut = value;
      if (!saveConfig()) return;
      setSettingsStatus(conflictWarning || 'Settings shortcut saved.', !!conflictWarning);
    });
    overlay.querySelector('#dt-preset-palette-enabled').addEventListener('change', function (event) {
      appConfig.preferences.presetPaletteEnabled = !!event.target.checked;
      saveConfig(); setSettingsStatus(event.target.checked ? 'Preset command palette enabled.' : 'Preset command palette disabled.');
    });
    overlay.querySelector('#dt-preset-palette-save').addEventListener('click', function () {
      const value = overlay.querySelector('#dt-preset-palette-shortcut').value.trim();
      const normalized = normalizeSettingsShortcut(value);
      if (!normalized || normalized === normalizeSettingsShortcut(appConfig.preferences.settingsShortcut)) { setSettingsStatus('Choose a valid palette shortcut different from the settings shortcut.', true); return; }
      const conflictWarning = getShortcutConflictWarning(value);
      appConfig.preferences.presetPaletteShortcut = value;
      if (!saveConfig()) return;
      setSettingsStatus(conflictWarning || 'Preset palette shortcut saved.', !!conflictWarning);
    });
    overlay.querySelector('#dt-export').addEventListener('click', exportConfig);
    overlay.querySelector('#dt-import').addEventListener('change', importConfigFile);
    overlay.querySelector('#dt-restore-backup').addEventListener('click', restorePreImportBackup);
    overlay.querySelector('#dt-export-recovery').addEventListener('click', exportOriginalRecoveryCopy);
    overlay.querySelector('#dt-restore-load-recovery').addEventListener('click', restoreOriginalLoadRecovery);
    overlay.querySelector('#dt-discard-config').addEventListener('click', discardSavedConfigAndStartFresh);
    overlay.querySelector('#dt-fonts-notice-dismiss').addEventListener('click', function () { try { localStorage.setItem(FONTS_NOTICE_SEEN_KEY, '1'); } catch (_) {} const notice = overlay.querySelector('#dt-fonts-migration-notice'); if (notice) notice.hidden = true; });
    overlay.querySelector('#dt-reset-enabled').addEventListener('click', function () {
      setThemeEnabled(!enabled);
      setSettingsStatus(enabled ? 'Theme enabled.' : 'Theme disabled.');
    });
    overlay.querySelector('#dt-safe-mode').addEventListener('click', enterSafeMode);
    overlay.querySelector('#dt-diagnostics-refresh').addEventListener('click', refreshDiagnostics);
    overlay.querySelector('#dt-colors').innerHTML = COLOR_FIELDS.map(function (field) {
      return '<label class="dt-field"><span>' + field[1] + '</span><span class="dt-color-field"><span class="dt-small">Color</span><input type="color" data-color="' + field[0] + '" aria-label="' + field[1] + '"><input type="text" data-hex="' + field[0] + '" maxlength="7" aria-label="' + field[1] + ' hex value"></span></label>';
    }).join('');
    overlay.querySelectorAll('[data-color]').forEach(function (input) {
      input.addEventListener('input', function () {
        const key = input.getAttribute('data-color');
        if (profileStore.updateActive('colors.' + key, input.value)) {
          const hexField = overlay.querySelector('[data-hex="' + key + '"]');
          if (hexField) hexField.value = input.value;
          updateSettingsPreview(getActiveProfile());
          scheduleContrastRefresh();
        }
      });
    });
    overlay.querySelectorAll('[data-hex]').forEach(function (input) {
      input.addEventListener('change', function () {
        const key = input.getAttribute('data-hex');
        if (!/^#[0-9a-f]{6}$/i.test(input.value)) { setSettingsStatus('Use a six-digit hex color such as #C9A400.', true); refreshSettingsUI(); return; }
        profileStore.updateActive('colors.' + key, input.value);
        refreshSettingsUI();
      });
    });
    overlay.querySelector('#dt-veils').innerHTML = VEIL_FIELDS.map(function (field) {
      return '<label class="dt-field"><span>' + field[1] + ' wallpaper veil</span><input type="range" min="0" max="1" step="0.01" data-veil="' + field[0] + '"><span class="dt-small" data-veil-value="' + field[0] + '"></span></label>';
    }).join('');
    overlay.querySelectorAll('[data-veil]').forEach(function (input) {
      input.addEventListener('input', function () {
        const key = input.getAttribute('data-veil');
        profileStore.updateActive('veil.' + key, Number(input.value));
        const valueLabel = overlay.querySelector('[data-veil-value="' + key + '"]');
        if (valueLabel) valueLabel.textContent = Math.round(Number(input.value) * 100) + '%';
        scheduleContrastRefresh();
      });
    });
    overlay.querySelector('#dt-wallpaper-controls').innerHTML = [
      ['brightness','Brightness',0.35,1.5,0.01],['saturation','Saturation',0,2,0.01],['blur','Blur',0,12,0.5],
      ['dim','Dim',0,0.7,0.01],['positionX','Horizontal position',0,100,1],['positionY','Vertical position',0,100,1]
    ].map(function (field) { return '<label class="dt-field"><span>' + field[1] + '</span><input type="range" min="' + field[2] + '" max="' + field[3] + '" step="' + field[4] + '" data-wallpaper-setting="' + field[0] + '"><span class="dt-small" data-wallpaper-value="' + field[0] + '"></span></label>'; }).join('') +
      '<label class="dt-field">Wallpaper scaling<select id="dt-wallpaper-scale"><option value="cover">Cover</option><option value="contain">Contain</option></select></label>';
    overlay.querySelectorAll('[data-wallpaper-setting]').forEach(function (input) {
      input.addEventListener('input', function () {
        const key = input.getAttribute('data-wallpaper-setting');
        const val = Number(input.value);
        if (profileStore.updateActive('wallpaper.' + key, val)) {
          const label = overlay.querySelector('[data-wallpaper-value="' + key + '"]');
          if (label) label.textContent = key === 'blur' ? val + ' px' : (key === 'brightness' || key === 'saturation' ? val.toFixed(2) : Math.round((key === 'dim' ? val * 100 : val)) + '%');
        }
      });
    });
    overlay.querySelector('#dt-wallpaper-scale').addEventListener('change', function (event) { profileStore.updateActive('wallpaper.scale', event.target.value); });
    overlay.querySelector('#dt-google-fonts').addEventListener('change', function (event) { appConfig.preferences.loadGoogleFonts = !!event.target.checked; saveConfig(); ensureFonts(); try { localStorage.setItem(FONTS_NOTICE_SEEN_KEY, '1'); } catch (_) {} setSettingsStatus(event.target.checked ? 'Google Fonts enabled. Discord will contact Google to retrieve the selected fonts.' : 'Google Fonts disabled. Using the local fallback font stack.'); refreshSettingsUI(); });
    overlay.querySelector('#dt-performance-mode').addEventListener('change', function (event) {
      appConfig.preferences.performanceMode = !!event.target.checked;
      saveConfig();
      applyProfileTheme(getActiveProfile());
      setSettingsStatus(event.target.checked ? 'Performance mode enabled.' : 'Performance mode disabled.');
    });
    overlay.querySelector('#dt-effects-enabled').addEventListener('change', function (event) {
      appConfig.preferences.effectsEnabled = !!event.target.checked;
      saveConfig();
      setSettingsStatus(event.target.checked ? 'Bat-signal and cape transitions enabled.' : 'Bat-signal and cape transitions disabled.');
    });
    overlay.querySelector('#dt-audio-muted').addEventListener('change', function (event) {
      appConfig.preferences.audioMuted = !!event.target.checked;
      saveConfig();
      if (!event.target.checked) playThemeSound('alfred');
      setSettingsStatus(event.target.checked ? 'Theme sounds muted.' : 'Theme sounds unmuted.');
      refreshSettingsUI();
    });
    const audioVolumeInput = overlay.querySelector('#dt-audio-volume');
    audioVolumeInput.value = String(Math.round((typeof appConfig.preferences.audioVolume === 'number' ? appConfig.preferences.audioVolume : 0.4) * 100));
    audioVolumeInput.addEventListener('input', function (event) {
      appConfig.preferences.audioVolume = Math.min(1, Math.max(0, Number(event.target.value) / 100));
      saveConfig();
    });
    audioVolumeInput.addEventListener('change', function (event) {
      appConfig.preferences.audioVolume = Math.min(1, Math.max(0, Number(event.target.value) / 100));
      saveConfig();
      playThemeSound('alfred');
      setSettingsStatus('Theme volume set to ' + Math.round(appConfig.preferences.audioVolume * 100) + '%.');
    });
    overlay.querySelector('#dt-alfred-notifications').addEventListener('change', function (event) {
      appConfig.preferences.alfredNotifications = !!event.target.checked;
      saveConfig();
      showAlfredToast(event.target.checked ? 'Very good, sir. I shall deliver the theme notices from now on.' : 'Understood. The theme will use standard notifications again.');
      setSettingsStatus(event.target.checked ? 'Alfred now delivers this theme\'s notices.' : 'This theme uses standard notifications again.');
    });
    overlay.querySelector('#dt-audio-mute-shortcut-save').addEventListener('click', function () {
      const value = overlay.querySelector('#dt-audio-mute-shortcut').value.trim();
      const normalized = normalizeSettingsShortcut(value);
      if (!normalized) { setSettingsStatus('Use a shortcut such as Ctrl+Shift+M with at least one modifier.', true); return; }
      const settingsNormalized = normalizeSettingsShortcut(appConfig.preferences.settingsShortcut);
      const paletteNormalized = normalizeSettingsShortcut(appConfig.preferences.presetPaletteShortcut);
      if (normalized === settingsNormalized || (appConfig.preferences.presetPaletteEnabled !== false && normalized === paletteNormalized)) {
        setSettingsStatus('Choose a mute shortcut that differs from the settings and palette shortcuts.', true); return;
      }
      const conflictWarning = getShortcutConflictWarning(value);
      appConfig.preferences.audioMuteShortcut = value;
      if (!saveConfig()) return;
      refreshSettingsUI();
      setSettingsStatus(conflictWarning || 'Mute shortcut saved.', !!conflictWarning);
    });
    overlay.querySelector('#dt-preview-catwoman').addEventListener('click', function () { previewLockedMode('builtin:catwoman'); });
    overlay.querySelector('#dt-preview-joker').addEventListener('click', function () { previewLockedMode('builtin:joker'); });
    overlay.addEventListener('keydown', onSettingsKeydown);
    refreshSettingsUI();
    return overlay;
  }

  function refreshSettingsUIInternal() {
    if (!settingsOverlay || settingsOverlay.hidden) return;
    const appearanceProfile = getActiveProfile();
    // While a time-locked window is active the resolved profile is a locked built-in that
    // is intentionally absent from the editors; edit the underlying manual profile instead.
    let profile = appearanceProfile;
    if (profile && profile.timeLocked) {
      const fallback = getProfile(appConfig.preferences.manualProfileId) || BUILTIN_PROFILES['builtin:porcelain-gold'];
      profile = fallback && fallback.timeLocked ? BUILTIN_PROFILES['builtin:porcelain-gold'] : fallback;
    }
    const editable = profile.kind === 'user';
    const select = settingsOverlay.querySelector('#dt-profile-select');
    select.innerHTML = profileOptionsMarkup(); select.value = profile.id;
    settingsOverlay.querySelector('#dt-mode').value = profile.mode;
    settingsOverlay.querySelector('#dt-mode').disabled = !editable;
    settingsOverlay.querySelector('#dt-rename').disabled = !editable;
    settingsOverlay.querySelector('#dt-delete').disabled = !editable;
    settingsOverlay.querySelector('#dt-reset-profile').disabled = !editable;
    updateHistoryButtons();
    settingsOverlay.querySelector('#dt-profile-note').textContent = editable ? 'Custom profiles are independent of built-in preset updates.' : 'Built-in presets are read-only. Duplicate one to customize it.';
    settingsOverlay.querySelector('#dat-theme-context').textContent = getCurrentContext().label + ' · global profile editor';
    settingsOverlay.querySelector('#dt-context-type').textContent = getCurrentContext().type;
    const currentContext = getCurrentContext();
    const contextProfileSelect = settingsOverlay.querySelector('#dt-context-profile');
    const currentAssignment = getContextAssignment(currentContext);
    contextProfileSelect.innerHTML = '<option value="">Choose a base profile</option>' + profileOptionsMarkup();
    contextProfileSelect.value = currentAssignment ? currentAssignment.profileId : '';
    settingsOverlay.querySelector('#dt-context-overrides').value = currentAssignment ? JSON.stringify(currentAssignment.overrides || { colors: {}, veil: {}, wallpaper: {} }, null, 2) : '{}';
    settingsOverlay.querySelector('#dt-context-assignment-label').textContent = currentContext.type === 'global'
      ? 'Global context: no assignment. Navigate to a server channel or DM to customize that context.'
      : currentContext.label + ' · ID ' + currentContext.id + (currentAssignment ? ' · assigned' : ' · using global appearance');
    settingsOverlay.querySelector('#dt-context-save').disabled = currentContext.type === 'global';
    settingsOverlay.querySelector('#dt-context-remove').disabled = currentContext.type === 'global' || !currentAssignment;
    settingsOverlay.querySelector('#dt-context-warning').textContent = contextState.warning || '';
    const appearanceModeSelect = settingsOverlay.querySelector('#dt-appearance-mode');
    appearanceModeSelect.value = appConfig.preferences.appearanceMode || 'manual';
    const lightProfileSelect = settingsOverlay.querySelector('#dt-light-profile');
    const darkProfileSelect = settingsOverlay.querySelector('#dt-dark-profile');
    lightProfileSelect.innerHTML = profileOptionsMarkup('light');
    darkProfileSelect.innerHTML = profileOptionsMarkup('dark');
    lightProfileSelect.value = profileForAppearanceMode(getProfile(appConfig.preferences.lightProfileId), 'light') ? appConfig.preferences.lightProfileId : 'builtin:porcelain-gold';
    darkProfileSelect.value = profileForAppearanceMode(getProfile(appConfig.preferences.darkProfileId), 'dark') ? appConfig.preferences.darkProfileId : 'builtin:midnight';
    settingsOverlay.querySelector('#dt-light-at').value = appConfig.preferences.schedule.lightAt;
    settingsOverlay.querySelector('#dt-dark-at').value = appConfig.preferences.schedule.darkAt;
    settingsOverlay.querySelector('#dt-light-at').disabled = appearanceModeSelect.value !== 'scheduled';
    settingsOverlay.querySelector('#dt-dark-at').disabled = appearanceModeSelect.value !== 'scheduled';
    settingsOverlay.querySelector('#dt-appearance-effective').textContent = 'Current: ' + appearanceState.reason + ' · ' + (appearanceProfile ? appearanceProfile.name : profile.name);
    const nextTransitionLabel = appearanceState.nextTransition
      ? 'Next change: ' + appearanceState.nextTransition.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) + (appearanceState.timerActive ? ' · timer active' : ' · reconciles when visible')
      : '';
    settingsOverlay.querySelector('#dt-appearance-next').textContent =
      (appearanceState.selectedMode === 'scheduled' || appearanceState.lockedWindow) ? nextTransitionLabel : '';
    settingsOverlay.querySelector('#dt-appearance-warning').textContent = appearanceState.lastError || '';
    const lockedStatus = settingsOverlay.querySelector('#dt-locked-status');
    if (lockedStatus) {
      const activeWindow = appearanceState.lockedWindow
        ? LOCKED_MODE_WINDOWS.filter(function (w) { return w.id === appearanceState.lockedWindow; })[0]
        : null;
      if (activeWindow) lockedStatus.textContent = 'Active now: ' + activeWindow.label + ' (' + (appearanceState.lockedWindowRange || (activeWindow.start + '-' + activeWindow.end)) + ').';
      else if (appearanceState.nextTransition) lockedStatus.textContent = 'Next automatic window change: ' + appearanceState.nextTransition.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) + '.';
      else lockedStatus.textContent = 'No automatic window is pending.';
    }
    COLOR_FIELDS.forEach(function (field) {
      const color = settingsOverlay.querySelector('[data-color="' + field[0] + '"]');
      const hex = settingsOverlay.querySelector('[data-hex="' + field[0] + '"]');
      color.value = profile.colors[field[0]]; hex.value = profile.colors[field[0]];
      color.disabled = !editable; hex.disabled = !editable;
    });
    VEIL_FIELDS.forEach(function (field) {
      const range = settingsOverlay.querySelector('[data-veil="' + field[0] + '"]');
      const label = settingsOverlay.querySelector('[data-veil-value="' + field[0] + '"]');
      range.value = profile.veil[field[0]]; range.disabled = !editable;
      label.textContent = Math.round(profile.veil[field[0]] * 100) + '%';
    });
    settingsOverlay.querySelector('#dt-wallpaper-url').value = profile.wallpaper.url || '';
    const wallpaperUrlStatus = settingsOverlay.querySelector('#dt-wallpaper-url-status');
    if (wallpaperUrlStatus) {
      const policy = getWallpaperPolicyStatus(profile.wallpaper.url);
      const successfulWallpaperMethods = ['manager-blob', 'decoded-cache', 'direct-image-verified'];
      const wallpaperReady = !!(profile.wallpaper.url && bgUrl && successfulWallpaperMethods.indexOf(lastWallpaperLoadMethod) !== -1);
      wallpaperUrlStatus.textContent = policy === 'blocked-policy' ? 'This saved URL is blocked by the current safety policy. It has been preserved and will not be fetched. Replace or remove it to use another image.' : (wallpaperLoadActive ? 'Wallpaper is loading. You can cancel the request.' : (wallpaperReady ? 'Wallpaper ready.' : 'Wallpaper links must be public HTTPS image URLs.'));
      wallpaperUrlStatus.classList.toggle('dt-warning', policy === 'blocked-policy');
    }
    updateWallpaperCancelButton();
    ['brightness','saturation','blur','dim','positionX','positionY'].forEach(function (key) {
      const input = settingsOverlay.querySelector('[data-wallpaper-setting="' + key + '"]');
      const label = settingsOverlay.querySelector('[data-wallpaper-value="' + key + '"]');
      const value = profile.wallpaper[key] === undefined ? ({brightness:1,saturation:1,blur:0,dim:0,positionX:50,positionY:50})[key] : profile.wallpaper[key];
      if (input) input.value = value;
      if (label) label.textContent = key === 'blur' ? (Number(value) || 0) + ' px' : (key === 'brightness' || key === 'saturation' ? Number(value).toFixed(2) : Math.round((key === 'dim' ? Number(value) * 100 : Number(value))) + '%');
    });
    settingsOverlay.querySelector('#dt-wallpaper-scale').value = profile.wallpaper.scale === 'contain' ? 'contain' : 'cover';
    settingsOverlay.querySelector('#dt-performance-mode').checked = !!appConfig.preferences.performanceMode;
    settingsOverlay.querySelector('#dt-google-fonts').checked = appConfig.preferences.loadGoogleFonts === true;
    const fontsNotice = settingsOverlay.querySelector('#dt-fonts-migration-notice');
    if (fontsNotice) { let seen = false; try { seen = localStorage.getItem(FONTS_NOTICE_SEEN_KEY) === '1'; } catch (_) {} fontsNotice.hidden = !configFoundOnDisk || seen || appConfig.preferences.loadGoogleFonts === true; }
    const recoveryPanel = settingsOverlay.querySelector('#dt-config-recovery');
    const recoveryMessage = settingsOverlay.querySelector('#dt-config-recovery-message');
    if (recoveryPanel && recoveryMessage) {
      const hasRecovery = !!getOriginalRecoveryText();
      const needsNotice = !!configLoadError || configLoadQuarantine.length > 0;
      recoveryPanel.hidden = !needsNotice && !hasRecovery;
      recoveryMessage.textContent = configLoadError ? ('Saved configuration could not be loaded: ' + configLoadError + '. Existing data has not been overwritten.') : (configLoadQuarantine.length ? (configLoadQuarantine.length + ' stored item(s) were repaired or quarantined. Valid profiles were retained. Original data is available for recovery.') : (hasRecovery ? 'A recovery copy of earlier configuration data is available.' : ''));
      recoveryMessage.hidden = !needsNotice;
      settingsOverlay.querySelector('#dt-export-recovery').disabled = !hasRecovery;
    }
    settingsOverlay.querySelector('#dt-shortcut').value = appConfig.preferences.settingsShortcut || 'Alt+Shift+T';
    settingsOverlay.querySelector('#dt-preset-palette-enabled').checked = appConfig.preferences.presetPaletteEnabled !== false;
    settingsOverlay.querySelector('#dt-preset-palette-shortcut').value = appConfig.preferences.presetPaletteShortcut || 'Ctrl+Shift+P';
    settingsOverlay.querySelector('#dt-effects-enabled').checked = appConfig.preferences.effectsEnabled !== false;
    settingsOverlay.querySelector('#dt-audio-muted').checked = appConfig.preferences.audioMuted === true;
    settingsOverlay.querySelector('#dt-alfred-notifications').checked = appConfig.preferences.alfredNotifications !== false;
    const audioMuteInput = settingsOverlay.querySelector('#dt-audio-mute-shortcut');
    if (audioMuteInput) audioMuteInput.value = appConfig.preferences.audioMuteShortcut || 'Ctrl+Shift+M';
    const audioMuteHelp = settingsOverlay.querySelector('#dt-audio-mute-help');
    if (audioMuteHelp) audioMuteHelp.textContent = 'Current mute shortcut: ' + formatShortcutForPlatform(appConfig.preferences.audioMuteShortcut || 'Ctrl+Shift+M') + '. This is rebindable; Ctrl+Shift+M can also toggle Discord\'s own mute, so change it here if the two clash.';
    settingsOverlay.querySelector('#dt-audio-volume').value = String(Math.round((typeof appConfig.preferences.audioVolume === 'number' ? appConfig.preferences.audioVolume : 0.4) * 100));
    const formattedShortcut = formatShortcutForPlatform(appConfig.preferences.settingsShortcut || 'Alt+Shift+T');
    const shortcutHelp = settingsOverlay.querySelector('#dt-shortcut-platform-help');
    if (shortcutHelp) shortcutHelp.textContent = isMacPlatform()
      ? 'On Mac, Alt is the Option key. Current shortcut: ' + formattedShortcut + '. Command/Meta shortcuts are also supported.'
      : 'On Windows/Linux, current shortcut: ' + formattedShortcut + '. Command/Meta shortcuts are also supported.';
    const welcomeShortcut = settingsOverlay.querySelector('#dt-welcome-shortcut');
    if (welcomeShortcut) welcomeShortcut.textContent = formattedShortcut;
    const recoveryShortcuts = settingsOverlay.querySelector('#dt-recovery-shortcuts');
    if (recoveryShortcuts && isMacPlatform()) recoveryShortcuts.textContent = 'Theme toggle: Control+Option+Shift+D. Emergency safe mode: Control+Shift+F12. Press the safe-mode shortcut again to return to normal startup.';
    updateContrastSummary();
    const preview = settingsOverlay.querySelector('#dt-preview');
    preview.style.background = profile.colors.surface; preview.style.color = profile.colors.text;
    preview.style.borderColor = profile.colors.border;
    const previewText = preview.querySelector('p'); previewText.style.setProperty('color', profile.colors.textSecondary, 'important');
    const previewButton = preview.querySelector('button');
    previewButton.style.setProperty('background', profile.colors.accent, 'important');
    previewButton.style.setProperty('color', profile.colors.accentForeground, 'important');
    previewButton.style.setProperty('border-color', profile.colors.accent, 'important');
    settingsOverlay.querySelector('#dt-wallpaper-url').disabled = !editable;
    settingsOverlay.querySelector('#dt-wallpaper-apply').disabled = !editable;
    settingsOverlay.querySelector('#dt-wallpaper-reset').disabled = !editable;
    const enableButton = settingsOverlay.querySelector('#dt-reset-enabled');
    enableButton.textContent = enabled ? 'Disable theme' : 'Enable theme';
    enableButton.disabled = false;
  }
  function refreshSettingsUI() {
    try { refreshSettingsUIInternal(); }
    catch (error) {
      recordDiagnosticError('settings-ui', error);
      if (window.console && console.warn) console.warn('[Batman Theme] Settings refresh failed.', error);
    }
  }

  function openSettings() {
    if (!isRuntimeOwner()) return;
    const overlay = buildSettingsOverlay(); if (!overlay || !overlay.isConnected) return;
    // Enforce a single dialog even if another script inserted a second copy.
    document.querySelectorAll('#dat-theme-settings-overlay').forEach(function (node) { if (node !== overlay) node.remove(); });
    const dialog = overlay.querySelector('#dat-theme-settings-dialog');
    if (!overlay.hidden) {
      // Already open: refresh and refocus instead of re-opening a duplicate.
      refreshSettingsUI();
      if (dialog) dialog.focus();
      return;
    }
    lastSettingsFocus = document.activeElement;
    overlay.hidden = false;
    const welcome = overlay.querySelector('#dt-first-run');
    if (welcome) welcome.hidden = !!appConfig.preferences.setupComplete;
    refreshSettingsUI();
    if (dialog) dialog.focus();
  }
  function shouldAutoOpenSettingsOnce() {
    // The first-run dialog opens at most once per install. If the user closes
    // it without finishing setup, later launches must not keep reopening it;
    // the keyboard shortcut still opens it on demand.
    try {
      if (localStorage.getItem(SETTINGS_AUTO_OPEN_KEY) === 'true') return false;
      localStorage.setItem(SETTINGS_AUTO_OPEN_KEY, 'true');
      return true;
    } catch (_) {
      return true;
    }
  }
  function closeSettings() {
    if (!settingsOverlay) return;
    if (closeActionDialog) closeActionDialog(null);
    flushConfigSave();
    settingsOverlay.hidden = true;
    if (lastSettingsFocus && lastSettingsFocus.isConnected && typeof lastSettingsFocus.focus === 'function') lastSettingsFocus.focus();
  }
  function onSettingsKeydown(event) {
    if (!settingsOverlay || settingsOverlay.hidden) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      const actionDialog = settingsOverlay.querySelector('#dt-action-dialog');
      if (actionDialog && !actionDialog.hidden) { if (closeActionDialog) closeActionDialog(null); else { actionDialog.hidden = true; actionDialog.replaceChildren(); } return; }
      closeSettings(); return;
    }
    if (event.key !== 'Tab') return;
    const actionDialog = settingsOverlay.querySelector('#dt-action-dialog');
    const focusScope = actionDialog && !actionDialog.hidden ? actionDialog : settingsOverlay;
    const focusables = Array.from(focusScope.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, a[href], [tabindex]:not([tabindex=\"-1\"])')).filter(function (element) {
      return !element.closest('[hidden], [inert]') && element.getAttribute('aria-hidden') !== 'true' && !!(element.offsetWidth || element.offsetHeight || element.getClientRects().length);
    });
    if (!focusables.length) { event.preventDefault(); return; }
    const first = focusables[0], last = focusables[focusables.length - 1];
    const dialog = focusScope === settingsOverlay ? settingsOverlay.querySelector('#dat-theme-settings-dialog') : focusScope;
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog)) { event.preventDefault(); first.focus(); }
  }

  function exportConfig() {
    flushConfigSave();
    const payload = { format: 'dat-theme-config', formatVersion: 1, exportedAt: new Date().toISOString(), config: appConfig };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = 'dat-theme-config.json';
    document.body.appendChild(link); link.click(); link.remove(); window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    setSettingsStatus('Configuration exported. Wallpaper image files are not embedded; URL references are included.');
  }
  function getOriginalRecoveryText() {
    try { return localStorage.getItem(CONFIG_LOAD_RECOVERY_KEY) || localStorage.getItem(CONFIG_MIGRATION_BACKUP_KEY) || localStorage.getItem(LEGACY_CONFIG_BACKUP_KEY) || localStorage.getItem(CONFIG_BACKUP_KEY) || ''; }
    catch (_) { return ''; }
  }
  function downloadTextFile(text, filename, type) {
    const blob = new Blob([String(text)], { type: type || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url; link.download = filename;
    document.body.appendChild(link); link.click(); link.remove(); window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function exportOriginalRecoveryCopy() {
    const raw = getOriginalRecoveryText();
    if (!raw) { setSettingsStatus('No original recovery copy is available.', true); return; }
    downloadTextFile(raw, 'dat-theme-original-recovery.txt', 'text/plain;charset=utf-8');
    setSettingsStatus('Original recovery bytes exported without modifying them.');
  }
  async function restoreOriginalLoadRecovery() {
    let raw = '';
    try { raw = localStorage.getItem(CONFIG_LOAD_RECOVERY_KEY) || ''; }
    catch (_) { setSettingsStatus('Could not access the original recovery copy.', true); return; }
    if (!raw) { setSettingsStatus('No original load-recovery copy is available.', true); return; }
    if (!await askForConfirmation('Restore original configuration', 'The original stored configuration will be repaired leniently and restored. The current configuration will be backed up first.', 'Restore')) return;
    try {
      const repaired = loadAndRepairConfig(JSON.parse(raw));
      const previousRaw = localStorage.getItem(CONFIG_KEY);
      if (previousRaw) localStorage.setItem(CONFIG_BACKUP_KEY, previousRaw);
      const enabledValue = repaired.config.preferences.enabled !== false;
      // Commit both values only after a backup exists. Roll back if storage fails.
      const previousEnabled = localStorage.getItem(ENABLED_KEY);
      try {
        localStorage.setItem(CONFIG_KEY, JSON.stringify(repaired.config));
        localStorage.setItem(ENABLED_KEY, String(enabledValue));
      } catch (storageError) {
        rollbackStorageValue(CONFIG_KEY, previousRaw, 'original load recovery');
        rollbackStorageValue(ENABLED_KEY, previousEnabled, 'original load recovery');
        throw storageError;
      }
      appConfig = repaired.config;
      configLoadWarnings = repaired.warnings;
      configLoadQuarantine = repaired.quarantine;
      configLoadError = '';
      enabled = enabledValue;
      appearanceResolvedProfile = null;
      appearanceResolvedProfileId = '';
      startAppearanceController();
      syncAppearanceController({ force: true });
      if (enabled) { ensureFonts(); } else { paintBg(); }
      refreshSettingsUI();
      setSettingsStatus('Original configuration restored through lenient repair. Invalid records were quarantined; the original copy remains available.');
    } catch (error) {
      setSettingsStatus('Original recovery copy could not be restored: ' + String(error && error.message || error) + '. You can still export the exact original bytes or start fresh.', true);
    }
  }

  async function discardSavedConfigAndStartFresh() {
    // The default profile is a constant, but it is read from the live profile table so
    // the sentence can never drift from makeDefaultConfig() again.
    const defaultProfileId = makeDefaultConfig().activeProfileId;
    const defaultProfileName = (BUILTIN_PROFILES[defaultProfileId] && BUILTIN_PROFILES[defaultProfileId].name) || 'default';
    if (!await askForConfirmation('Start fresh', 'The current saved configuration will be replaced with the default ' + defaultProfileName + ' profile. A recovery copy of the original data will be kept.', 'Start fresh')) return;
    let original = '';
    try { original = localStorage.getItem(CONFIG_KEY) || localStorage.getItem(LEGACY_CONFIG_KEY) || ''; }
    catch (_) { setSettingsStatus('Could not read the current saved configuration. Nothing was changed.', true); return; }
    try {
      if (original) { const previousRecovery = localStorage.getItem(CONFIG_LOAD_RECOVERY_KEY); if (previousRecovery && previousRecovery !== original) localStorage.setItem('dat-theme-config-pre-load-repair-previous', previousRecovery); localStorage.setItem(CONFIG_LOAD_RECOVERY_KEY, original); }
      const defaults = makeDefaultConfig();
      const previousCurrent = localStorage.getItem(CONFIG_KEY);
      const previousEnabled = localStorage.getItem(ENABLED_KEY);
      try {
        localStorage.setItem(CONFIG_KEY, JSON.stringify(defaults));
        localStorage.setItem(ENABLED_KEY, 'true');
      } catch (error) {
        rollbackStorageValue(CONFIG_KEY, previousCurrent, 'start fresh');
        rollbackStorageValue(ENABLED_KEY, previousEnabled, 'start fresh');
        throw error;
      }
      appConfig = defaults;
      enabled = true;
      configLoadError = '';
      configLoadWarnings = [];
      configLoadQuarantine = [];
      try { localStorage.removeItem(CONFIG_QUARANTINE_KEY); } catch (_) {}
      appearanceResolvedProfile = null;
      appearanceResolvedProfileId = '';
      startAppearanceController();
      syncAppearanceController({ force: true });
      ensureFonts();
      refreshSettingsUI();
      setSettingsStatus('Started fresh with default settings. Your original configuration remains available as a recovery download.');
    } catch (error) {
      setSettingsStatus('Could not start fresh safely: ' + String(error && error.message || error), true);
    }
  }

  async function restorePreImportBackup() {
    let raw;
    try { raw = localStorage.getItem(CONFIG_BACKUP_KEY) || localStorage.getItem(CONFIG_LOAD_RECOVERY_KEY) || localStorage.getItem(CONFIG_MIGRATION_BACKUP_KEY) || localStorage.getItem(LEGACY_CONFIG_BACKUP_KEY); }
    catch (_) { setSettingsStatus('Could not access the local recovery backup.', true); return; }
    if (!raw) { setSettingsStatus('No pre-import recovery backup is available.', true); return; }
    if (!await askForConfirmation('Restore backup', 'Restore the configuration saved immediately before the last replace-import? The current configuration will be replaced.', 'Restore')) return;
    try {
      const previousConfig = appConfig;
      const previousEnabled = enabled;
      const previousLoadError = configLoadError;
      const previousLoadWarnings = configLoadWarnings;
      const previousLoadQuarantine = configLoadQuarantine;
      const previousEnabledRaw = localStorage.getItem(ENABLED_KEY);
      const currentRaw = localStorage.getItem(CONFIG_KEY);
      if (currentRaw) localStorage.setItem(CONFIG_BACKUP_KEY, currentRaw);
      const repaired = loadAndRepairConfig(JSON.parse(raw));
      const restored = repaired.config;
      appConfig = restored;
      configLoadWarnings = repaired.warnings;
      configLoadQuarantine = repaired.quarantine;
      configLoadError = '';
      enabled = appConfig.preferences.enabled !== false;
      try {
        localStorage.setItem(ENABLED_KEY, String(enabled));
        if (!saveConfig()) throw new Error('The restored configuration could not be persisted.');
      } catch (storageError) {
        appConfig = previousConfig;
        enabled = previousEnabled;
        configLoadError = previousLoadError;
        configLoadWarnings = previousLoadWarnings;
        configLoadQuarantine = previousLoadQuarantine;
        rollbackStorageValue(ENABLED_KEY, previousEnabledRaw, 'backup restore');
        throw storageError;
      }
      [STYLE_ID, CORE_EXTRA_ID, EXTRA_ID, THEME_ENGINE_ID].forEach(function (id) { const node = document.getElementById(id); if (node) node.disabled = !enabled; });
      appearanceResolvedProfile = null;
      appearanceResolvedProfileId = '';
      startAppearanceController();
      syncAppearanceController({ force: true });
      if (enabled) { ensureFonts(); } else { paintBg(); }
      refreshSettingsUI();
      setSettingsStatus('Pre-import recovery backup restored.');
    } catch (error) { setSettingsStatus('Recovery failed: ' + error.message, true); }
  }

  function validateImportPayload(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('The file must contain a JSON object.');
    if (payload.format !== 'dat-theme-config' || payload.formatVersion !== 1) throw new Error('Unsupported export format.');
    const raw = payload.config;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || ![1, 2, 3, 4].includes(Number(raw.schemaVersion || 1))) throw new Error('Unsupported configuration schema.');
    if (raw.profiles !== undefined && (!raw.profiles || typeof raw.profiles !== 'object' || Array.isArray(raw.profiles) || Object.keys(raw.profiles).length > 100)) throw new Error('Invalid or oversized profile catalog.');
    if (raw.preferences !== undefined) validatePreferencesRecord(raw.preferences);
    if (raw.assignments !== undefined && !isPlainRecord(raw.assignments)) throw new Error('Invalid assignments.');
    if (raw.assignments) Object.keys(raw.assignments).forEach(function (kind) { if (kind !== 'servers' && kind !== 'dms') throw new Error('Unsupported assignment collection: ' + kind); });
    ['servers', 'dms'].forEach(function (kind) {
      const group = raw.assignments && raw.assignments[kind];
      if (group === undefined) return;
      if (!group || typeof group !== 'object' || Array.isArray(group) || Object.keys(group).length > 1000) throw new Error('Invalid ' + kind + ' assignment list.');
      Object.keys(group).forEach(function (id) {
        const item = group[id];
        if (!/^\d{5,30}$/.test(id) || !isPlainRecord(item) || typeof item.profileId !== 'string' || (!BUILTIN_PROFILES[item.profileId] && !/^user:[0-9a-f-]{16,64}$/i.test(item.profileId))) throw new Error('Invalid ' + kind + ' assignment entry.');
        const overrides = normalizeAssignmentOverrides(item.overrides);
        if (overrides.wallpaper.url && !validateWallpaperUrl(overrides.wallpaper.url)) throw new Error('An assignment wallpaper URL is invalid or blocked by the current safety policy.');
      });
    });
    if (raw.preferences) {
      if (raw.preferences.enabled !== undefined && typeof raw.preferences.enabled !== 'boolean') throw new Error('The enabled preference must be true or false.');
      if (raw.preferences.settingsShortcut !== undefined && (typeof raw.preferences.settingsShortcut !== 'string' || !parseSettingsShortcut(raw.preferences.settingsShortcut))) throw new Error('The settings shortcut is invalid.');
    }
    if (raw.profiles) Object.keys(raw.profiles).forEach(function (id) {
      const profile = raw.profiles[id];
      if (!/^user:[0-9a-f-]{16,64}$/i.test(id) || !profile || typeof profile !== 'object' || Array.isArray(profile)) throw new Error('Invalid custom profile record.');
      if (profile.name !== undefined && (typeof profile.name !== 'string' || profile.name.length > 48)) throw new Error('Profile names must be text no longer than 48 characters.');
      if (profile.mode !== undefined && profile.mode !== 'light' && profile.mode !== 'dark') throw new Error('Profile mode must be light or dark.');
      if (profile.colors !== undefined) {
        if (!profile.colors || typeof profile.colors !== 'object' || Array.isArray(profile.colors)) throw new Error('Profile colors must be an object.');
        Object.keys(profile.colors).forEach(function (key) {
          if (!COLOR_FIELDS.some(function (field) { return field[0] === key; }) || !/^#[0-9a-f]{6}$/i.test(profile.colors[key])) throw new Error('Invalid profile color: ' + key);
        });
      }
      if (profile.veil !== undefined) {
        if (!profile.veil || typeof profile.veil !== 'object' || Array.isArray(profile.veil)) throw new Error('Profile veils must be an object.');
        Object.keys(profile.veil).forEach(function (key) {
          const value = profile.veil[key];
          if (!VEIL_FIELDS.some(function (field) { return field[0] === key; }) || typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) throw new Error('Invalid veil value: ' + key);
        });
      }
      if (profile.modePalettes !== undefined) {
        if (!profile.modePalettes || typeof profile.modePalettes !== 'object' || Array.isArray(profile.modePalettes)) throw new Error('Mode palettes must be an object.');
        Object.keys(profile.modePalettes).forEach(function (mode) {
          if (mode !== 'light' && mode !== 'dark') throw new Error('Unknown mode palette.');
          const palette = profile.modePalettes[mode];
          if (!palette || typeof palette !== 'object' || Array.isArray(palette)) throw new Error('Invalid mode palette.');
          if (palette.colors !== undefined) { if (!palette.colors || typeof palette.colors !== 'object' || Array.isArray(palette.colors)) throw new Error('Mode colors must be an object.'); Object.keys(palette.colors).forEach(function (key) { if (!COLOR_FIELDS.some(function (field) { return field[0] === key; }) || !/^#[0-9a-f]{6}$/i.test(palette.colors[key])) throw new Error('Invalid mode color: ' + key); }); }
          if (palette.veil !== undefined) { if (!palette.veil || typeof palette.veil !== 'object' || Array.isArray(palette.veil)) throw new Error('Mode veils must be an object.'); Object.keys(palette.veil).forEach(function (key) { const value = palette.veil[key]; if (!VEIL_FIELDS.some(function (field) { return field[0] === key; }) || typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) throw new Error('Invalid mode veil: ' + key); }); }
        });
      }
      if (profile.wallpaper !== undefined && (!profile.wallpaper || typeof profile.wallpaper !== 'object' || Array.isArray(profile.wallpaper))) throw new Error('Wallpaper settings must be an object.');
      if (profile.wallpaper && profile.wallpaper.url !== undefined && (typeof profile.wallpaper.url !== 'string' || profile.wallpaper.url.length > 2048 || (profile.wallpaper.url && !validateWallpaperUrl(profile.wallpaper.url)))) throw new Error('A wallpaper URL is invalid or blocked by the current safety policy.');
    });
    // Profile references are checked after merge, because a valid assignment
    // may point to a profile already present in the destination configuration.
    return migrateConfigData(raw, { skipAssignmentReferenceValidation: true });
  }
  function validateAssignmentReferences(config) {
    if (!config || !config.assignments) return true;
    ['servers', 'dms'].forEach(function (kind) {
      const group = config.assignments[kind] || {};
      Object.keys(group).forEach(function (id) {
        const assignment = group[id];
        if (!assignment || (!BUILTIN_PROFILES[assignment.profileId] && !(config.profiles && config.profiles[assignment.profileId]))) {
          throw new Error('An assignment references a profile that does not exist after merge.');
        }
      });
    });
    return true;
  }
  function parseImportConfigText(text) {
    if (typeof text !== 'string' || text.length > 2 * 1024 * 1024) throw new Error('Import must be valid JSON no larger than 2 MB.');
    return validateImportPayload(JSON.parse(text));
  }
  function importConfigFile(event) {
    const file = event.target.files && event.target.files[0]; if (!file) return;
    if (file.size > 2 * 1024 * 1024) { setSettingsStatus('Configuration file is larger than the 2 MB limit.', true); event.target.value = ''; return; }
    const reader = new FileReader();
    reader.onload = async function () {
      try {
        const imported = parseImportConfigText(String(reader.result || ''));
        const importChoice = await showActionDialog({ title: 'Import configuration', message: 'Choose how to apply this file.', choices: [{label:'Cancel',value:null},{label:'Merge profiles',value:'merge'},{label:'Replace everything',value:'replace'}] });
        if (!importChoice) { event.target.value = ''; return; }
        const replace = importChoice === 'replace';
        if (configLoadError && !replace) throw new Error('The existing configuration could not be read. Choose Replace only if you intentionally want to overwrite it.');
        const previousRaw = localStorage.getItem(CONFIG_KEY);
        const previousEnabledRaw = localStorage.getItem(ENABLED_KEY);
        const staged = replace ? imported : deepClone(appConfig);
        if (!replace) {
          Object.keys(imported.profiles).forEach(function (id) { staged.profiles[id] = imported.profiles[id]; });
          Object.keys(imported.assignments.servers || {}).forEach(function (id) { staged.assignments.servers[id] = imported.assignments.servers[id]; });
          Object.keys(imported.assignments.dms || {}).forEach(function (id) { staged.assignments.dms[id] = imported.assignments.dms[id]; });
        }
        if (Object.keys(staged.profiles || {}).length > 100) throw new Error('This import would exceed the 100 custom profile limit. Remove profiles or use Replace instead of Merge.');
        if (Object.keys(staged.assignments.servers || {}).length > 1000 || Object.keys(staged.assignments.dms || {}).length > 1000) throw new Error('This import would exceed the 1,000 assignment limit for a collection.');
        if (!BUILTIN_PROFILES[staged.activeProfileId] && !staged.profiles[staged.activeProfileId]) staged.activeProfileId = 'builtin:porcelain-gold';
        validateAssignmentReferences(staged);
        if (replace) {
          try { localStorage.setItem(CONFIG_BACKUP_KEY, previousRaw || JSON.stringify(appConfig)); }
          catch (_) { throw new Error('Could not save a local recovery copy. Import was not applied.'); }
        }
        try {
          localStorage.setItem(CONFIG_KEY, JSON.stringify(staged));
          localStorage.setItem(ENABLED_KEY, String(staged.preferences.enabled !== false));
        } catch (storageError) {
          const configRolledBack = rollbackStorageValue(CONFIG_KEY, previousRaw, 'configuration import');
          const enabledRolledBack = rollbackStorageValue(ENABLED_KEY, previousEnabledRaw, 'configuration import');
          if (configRolledBack && enabledRolledBack) {
            throw new Error('Storage could not commit the import. The previous configuration was retained.');
          }
          throw new Error('Storage could not commit the import, and rollback failed. Saved settings may be inconsistent; open Diagnostics for details.');
        }
        appConfig = staged;
        appConfig.schemaVersion = 4;
        configLoadError = '';
        configLoadWarnings = [];
        configLoadQuarantine = [];
        try { localStorage.removeItem(CONFIG_QUARANTINE_KEY); } catch (_) {}
        enabled = appConfig.preferences.enabled !== false;
        [STYLE_ID, CORE_EXTRA_ID, EXTRA_ID, THEME_ENGINE_ID].forEach(function (id) { const node = document.getElementById(id); if (node) node.disabled = !enabled; });
        saveConfig();
        appearanceResolvedProfile = null;
        appearanceResolvedProfileId = '';
        startAppearanceController();
        syncAppearanceController({ force: true });
        if (enabled) { ensureFonts(); } else { paintBg(); }
        refreshSettingsUI();
        setSettingsStatus(replace ? 'Configuration replaced and applied.' : 'Custom profiles and assignments merged.');
      } catch (error) { setSettingsStatus('Import failed: ' + error.message, true); }
      event.target.value = '';
    };
    reader.onerror = function () { setSettingsStatus('Could not read that file.', true); event.target.value = ''; };
    reader.readAsText(file);
  }

  function shortcutEventMatches(event, shortcut) {
    const target = event.target;
    const isTyping = target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || ''));
    const parsed = parseSettingsShortcut(shortcut);
    if (!parsed || isTyping || event.repeat || (typeof event.getModifierState === 'function' && event.getModifierState('AltGraph'))) return false;
    const mods = parsed.modifiers;
    const wantsAlt = mods.has('alt'), wantsShift = mods.has('shift');
    const wantsCtrl = mods.has('ctrl') || mods.has('control');
    const wantsMeta = mods.has('meta') || mods.has('cmd');
    if (!!event.altKey !== wantsAlt || !!event.shiftKey !== wantsShift || !!event.ctrlKey !== wantsCtrl || !!event.metaKey !== wantsMeta) return false;
    return String(event.key || '').toLowerCase() === parsed.key || String(event.code || '').toLowerCase() === ('key' + parsed.key);
  }
  function onSettingsShortcut(event) {
    if (!shortcutEventMatches(event, appConfig.preferences.settingsShortcut || 'Alt+Shift+T')) return;
    event.preventDefault(); openSettings();
  }
  async function openPresetCommandPalette() {
    if (!isRuntimeOwner() || !appConfig.preferences.presetPaletteEnabled) return;
    if (!buildSettingsOverlay()) return;
    openSettings();
    const profiles = Object.keys(BUILTIN_PROFILES).map(function (id) { return BUILTIN_PROFILES[id]; })
      .concat(Object.keys(appConfig.profiles).map(function (id) { return appConfig.profiles[id]; }))
      .filter(function (profile) { return !profile.timeLocked; });
    const selected = await showActionDialog({
      title: 'Switch appearance profile',
      message: 'Choose a built-in preset or custom profile. This updates the manual profile; automatic/contextual rules still apply.',
      choices: [{ label: 'Cancel', value: null }].concat(profiles.map(function (profile) { return { label: profile.name, value: profile.id }; }))
    });
    if (selected) { profileStore.setActive(selected); setSettingsStatus('Manual profile selected: ' + getActiveProfile().name); }
  }
  function onPresetPaletteShortcut(event) {
    if (!appConfig.preferences.presetPaletteEnabled || !shortcutEventMatches(event, appConfig.preferences.presetPaletteShortcut || 'Ctrl+Shift+P')) return;
    event.preventDefault(); openPresetCommandPalette();
  }

  function createNavigationHooks() {
    if (navigationCleanup) return;
    const historyObject = window.history;
    const originals = { pushState: historyObject.pushState, replaceState: historyObject.replaceState };
    const wrappers = {};
    let navigationSyncTimer = 0;
    function notify() {
      if (!isRuntimeOwner()) return;
      if (navigationSyncTimer) window.clearTimeout(navigationSyncTimer);
      navigationSyncTimer = window.setTimeout(function () {
        navigationSyncTimer = 0;
        if (!isRuntimeOwner()) return;
        syncAppearanceController();
      }, 0);
    }
    if (Host.useHistoryHooks !== false) {
      ['pushState', 'replaceState'].forEach(function (name) {
        const original = originals[name];
        if (typeof original !== 'function') return;
        wrappers[name] = function () {
          const result = Reflect.apply(original, this, arguments);
          notify();
          return result;
        };
        try { historyObject[name] = wrappers[name]; } catch (_) {}
      });
      window.addEventListener('popstate', notify, true);
      window.addEventListener('hashchange', notify, true);
    }
    window.addEventListener('keydown', onSettingsShortcut, true);
    window.addEventListener('keydown', onPresetPaletteShortcut, true);
    navigationCleanup = function () {
      if (navigationSyncTimer) window.clearTimeout(navigationSyncTimer);
      navigationSyncTimer = 0;
      if (Host.useHistoryHooks !== false) {
        window.removeEventListener('popstate', notify, true);
        window.removeEventListener('hashchange', notify, true);
      }
      window.removeEventListener('keydown', onSettingsShortcut, true);
      window.removeEventListener('keydown', onPresetPaletteShortcut, true);
      if (Host.useHistoryHooks !== false) {
        ['pushState', 'replaceState'].forEach(function (name) {
          if (wrappers[name] && historyObject[name] === wrappers[name]) {
            try { historyObject[name] = originals[name]; } catch (_) {}
          }
        });
      }
      navigationCleanup = null;
    };
  }

  function destroySettingsUI() {
    closeSettings();
    if (settingsOverlay) settingsOverlay.remove();
    const style = document.getElementById(SETTINGS_STYLE_ID); if (style) style.remove();
    settingsOverlay = null;
  }

  /* ==================================================================
   * END DAT THEME 4.2.0 — PROFILE STORE / THEME ENGINE / SETTINGS UI
   * ================================================================== */

  /* ------------------------------------------------------------------
   * Runtime: root-level repair only. CSS applies to newly-created Discord
   * views automatically, so there is no reason to watch every chat mutation.
   * ------------------------------------------------------------------ */
  const STYLE_ID = 'dat-theme-style';
  const CORE_EXTRA_ID = 'dat-theme-core';
  const EXTRA_ID = 'dat-theme-extra';
  const FONT_ID = 'dat-theme-fonts';
  const FONT_GOOGLE_ID = 'dat-theme-preconnect-google';
  const FONT_STATIC_ID = 'dat-theme-preconnect-static';
  const BG_ID = 'dat-theme-wallpaper-bg';
  const ENABLED_KEY = 'dat-theme-enabled';
  const SETTINGS_AUTO_OPEN_KEY = 'dat-theme-settings-auto-opened';
  const MANAGED_STYLE_SOURCES = C.lite
    ? [[STYLE_ID, CSS], [CORE_EXTRA_ID, CORE_EXTRA_CSS], [THEME_ENGINE_ID, THEME_ENGINE_CSS_BUILT]]
    : [[STYLE_ID, CSS], [CORE_EXTRA_ID, CORE_EXTRA_CSS], [EXTRA_ID, EXTRA_CSS], [THEME_ENGINE_ID, THEME_ENGINE_CSS_BUILT]];
  const MANAGED_STYLE_IDS = MANAGED_STYLE_SOURCES.map(function (entry) { return entry[0]; });

  let enabled = appConfig.preferences.enabled !== false;
  try {
    const saved = localStorage.getItem(ENABLED_KEY);
    if (saved !== null) enabled = saved !== 'false';
    else {
      const legacy = localStorage.getItem('mist-duck-enabled-v320');
      if (legacy !== null) {
        enabled = legacy !== 'false';
        localStorage.setItem(ENABLED_KEY, legacy);
        localStorage.removeItem('mist-duck-enabled-v320');
      }
    }
  } catch (_) {}
  appConfig.preferences.enabled = enabled;
  saveConfig();
  let repairQueued = false;
  let repairFrame = 0;
  let repairTimer = 0;
  let runtimeSurrendered = false;
  let runtimeClaimed = false;
  let runtimeInitialized = false;
  let runtimeStartPending = false;
  let runtimeBlockedByOwner = false;
  let rootObserver = null;
  let headObserver = null;
  let observedHead = null;
  let bodyObserver = null;
  let ownerObserver = null;
  let ownerMarkerObserved = null;
  let ownerRootObserved = null;
  let runtimeListenersInstalled = false;
  let rootWaitObserver = null;
  let observedBody = null;
  const themeRootObservers = new Map();
  const managedStyleObservers = new Map();
  const teardownCallbacks = new Map();
  function registerTeardown(name, callback) {
    if (runtimeSurrendered || typeof callback !== 'function') return function () {};
    const key = String(name || ('module-' + teardownCallbacks.size));
    teardownCallbacks.set(key, callback);
    return function () { teardownCallbacks.delete(key); };
  }

  function removeLegacySettingsEntries() {
    const nodes = document.querySelectorAll('#dat-theme-settings-entry');
    for (let i = 0; i < nodes.length; i++) nodes[i].remove();
  }

  function removeLegacyBuilds() {
    // Always remove the old full-width settings entry. Some earlier versions
    // persisted the one-time cleanup marker before that node was reinserted.
    // Current releases are keyboard-only and never recreate this element.
    removeLegacySettingsEntries();
    const root = document.documentElement;
    if (!root || root.getAttribute('data-dat-theme-legacy-cleanup') === 'done') return;
    // Sweep the older style namespace once. Older copies with live observers
    // must still be disabled before updating, because they can recreate nodes.
    document.querySelectorAll('[id^="mist-duck-"]').forEach(function (node) { node.remove(); });
    lastAppliedRootAttributes['data-dat-theme-legacy-cleanup'] = 'done';
    root.setAttribute('data-dat-theme-legacy-cleanup', 'done');
  }

  function isRuntimeOwner() {
    if (runtimeSurrendered || !runtimeClaimed) return false;
    const root = document.documentElement;
    const marker = document.getElementById(OWNER_ID);
    const identityMatches = !!(root && marker && marker.getAttribute('data-owner-id') === RUNTIME_INSTANCE_ID && root.getAttribute(ROOT_OWNER_INSTANCE_ATTR) === RUNTIME_INSTANCE_ID);
    if (!identityMatches) { surrenderRuntime(); return false; }
    const current = readOwnerVersion();
    if (current.value && compareParsedVersions(current.parsed, VERSION_PARSED) > 0) {
      surrenderRuntime();
      return false;
    }
    return true;
  }

  function writeRuntimeOwnershipMarker() {
    const root = document.documentElement;
    if (!root || runtimeSurrendered) return false;
    const target = document.head || root;
    let marker = document.getElementById(OWNER_ID);
    if (!marker) marker = document.createElement('meta');
    marker.id = OWNER_ID;
    if (marker.getAttribute('data-version') !== VERSION) marker.setAttribute('data-version', VERSION);
    if (marker.getAttribute('data-owner-id') !== RUNTIME_INSTANCE_ID) marker.setAttribute('data-owner-id', RUNTIME_INSTANCE_ID);
    if (marker.parentNode !== target) target.appendChild(marker);
    if (root.getAttribute(ROOT_OWNER_ATTR) !== VERSION) root.setAttribute(ROOT_OWNER_ATTR, VERSION);
    lastAppliedRootAttributes[ROOT_OWNER_INSTANCE_ATTR] = RUNTIME_INSTANCE_ID;
    if (root.getAttribute(ROOT_OWNER_INSTANCE_ATTR) !== RUNTIME_INSTANCE_ID) root.setAttribute(ROOT_OWNER_INSTANCE_ATTR, RUNTIME_INSTANCE_ID);
    ownerVersionCache = VERSION;
    ownerVersionParsedCache = VERSION_PARSED;
    ownerVersionCacheValid = typeof MutationObserver === 'function';
    watchOwnerMarker();
    return true;
  }

  function claimRuntimeOwnership() {
    const root = document.documentElement;
    if (!root || runtimeSurrendered) return false;
    const current = readOwnerVersion();
    if (current.value && compareParsedVersions(current.parsed, VERSION_PARSED) >= 0) return false;
    if (!writeRuntimeOwnershipMarker()) return false;
    runtimeClaimed = true;
    return true;
  }

  function surrenderRuntime() {
    if (runtimeSurrendered) return;
    runtimeSurrendered = true;
    runtimeClaimed = false;
    runtimeInitialized = false;
    runtimeStartPending = false;
    teardownCallbacks.forEach(function (callback, name) {
      try { callback(); } catch (error) { if (window.console && console.warn) console.warn('[Batman Theme] Teardown failed for ' + name, error); }
    });
    teardownCallbacks.clear();
    wallpaperAttempt++;
    if (themeApplyFrame) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(themeApplyFrame);
      else window.clearTimeout(themeApplyFrame);
      themeApplyFrame = 0;
    }
    if (repairFrame) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(repairFrame);
      else window.clearTimeout(repairFrame);
      repairFrame = 0;
    }
    if (repairTimer) { window.clearTimeout(repairTimer); repairTimer = 0; }
    repairQueued = false;
    pendingThemeProfile = null;
    if (contrastRefreshTimer) window.clearTimeout(contrastRefreshTimer);
    contrastRefreshTimer = 0;
    clearWallpaperTimer();
    if (rootWaitObserver) rootWaitObserver.disconnect();
    if (rootObserver) rootObserver.disconnect();
    if (headObserver) headObserver.disconnect();
    if (bodyObserver) bodyObserver.disconnect();
    if (ownerObserver) ownerObserver.disconnect();
    removeRuntimeListeners();
    themeRootObservers.forEach(function (observer) { observer.disconnect(); });
    managedStyleObservers.forEach(function (observer) { observer.disconnect(); });
    themeRootObservers.clear();
    managedStyleObservers.clear();
    rootObserver = null;
    headObserver = null;
    observedHead = null;
    bodyObserver = null;
    ownerObserver = null;
    ownerMarkerObserved = null;
    ownerRootObserved = null;
    rootWaitObserver = null;
    observedBody = null;
  }

  function ensureStyle(id, cssText) {
    const root = document.documentElement;
    if (!root) return null;
    const target = document.head || root;
    let style = document.getElementById(id);
    if (!style) {
      style = document.createElement('style');
      style.id = id;
    }
    if (style.parentNode !== target) target.appendChild(style);
    // ensure() runs only for root/lifecycle repairs, not chat mutations.
    // Exact comparison restores the expected source; node observers schedule
    // this check immediately if text is emptied or partially corrupted in place.
    if (style.textContent !== cssText) style.textContent = cssText;
    const shouldDisable = !enabled;
    if (style.disabled !== shouldDisable) style.disabled = shouldDisable;
    rememberManagedDomNode(id, style);
    return style;
  }

  function watchManagedStyles() {
    if (typeof MutationObserver !== 'function' || runtimeSurrendered) return;
    managedStyleObservers.forEach(function (observer, node) {
      if (!node.isConnected || MANAGED_STYLE_IDS.indexOf(node.id) === -1) {
        observer.disconnect();
        managedStyleObservers.delete(node);
      }
    });
    for (let i = 0; i < MANAGED_STYLE_SOURCES.length; i++) {
      const source = MANAGED_STYLE_SOURCES[i];
      const node = document.getElementById(source[0]);
      if (!node || managedStyleObservers.has(node)) continue;
      const expectedCSS = source[1];
      const observer = new MutationObserver(function () {
        if (!isRuntimeOwner()) return;
        // Watch style-node descendants so a stale copy wiping/changing text in
        // place is repaired immediately, not only on the next lifecycle event.
        if (node.textContent !== expectedCSS) scheduleRepair();
      });
      observer.observe(node, { childList: true, characterData: true, subtree: true });
      managedStyleObservers.set(node, observer);
    }
  }

  function watchOwnerMarker() {
    if (typeof MutationObserver !== 'function' || runtimeSurrendered || !document.documentElement) return;
    const root = document.documentElement;
    const marker = document.getElementById(OWNER_ID);
    if (!ownerObserver) {
      ownerObserver = new MutationObserver(function () {
        invalidateOwnerVersionCache();
        // Only owner attributes are observed here. Head child changes (style/link
        // insertions) are handled by headObserver without invalidating this cache.
        if (document.documentElement !== ownerRootObserved || document.getElementById(OWNER_ID) !== ownerMarkerObserved) {
          watchOwnerMarker();
        }
        isRuntimeOwner();
      });
    }
    if (ownerRootObserved === root && ownerMarkerObserved === marker) return;
    ownerObserver.disconnect();
    ownerObserver.observe(root, { attributes: true, attributeFilter: [ROOT_OWNER_ATTR, ROOT_OWNER_INSTANCE_ATTR] });
    if (marker) ownerObserver.observe(marker, { attributes: true, attributeFilter: ['data-version', 'data-owner-id'] });
    ownerRootObserved = root;
    ownerMarkerObserved = marker;
  }

  function ensurePreconnect(id, href, anonymous) {
    const target = document.head || document.documentElement;
    if (!target) return;
    let hint = document.getElementById(id);
    if (!hint) {
      hint = document.createElement('link');
      hint.id = id;
      hint.rel = 'preconnect';
      hint.href = href;
      if (anonymous) hint.crossOrigin = 'anonymous';
    }
    if (hint.parentNode !== target) target.appendChild(hint);
    rememberManagedDomNode(id, hint);
  }

  function ensureFonts() {
    const target = document.head || document.documentElement;
    if (!target) return;
    // If document-start ran before <head> existed, move any already-created
    // font hints into the real head even when font loading is now disabled.
    [FONT_GOOGLE_ID, FONT_STATIC_ID, FONT_ID].forEach(function (id) {
      const existing = document.getElementById(id);
      if (existing && existing.parentNode !== target) target.appendChild(existing);
    });
    if (!enabled || appConfig.preferences.loadGoogleFonts !== true) {
      [FONT_ID, FONT_GOOGLE_ID, FONT_STATIC_ID].forEach(function (id) { const node = document.getElementById(id); if (node) node.remove(); });
      return;
    }
    // The CSS stylesheet request to fonts.googleapis.com is no-cors; do not
    // use an anonymous preconnect there. Font binaries on gstatic are CORS.
    ensurePreconnect(FONT_GOOGLE_ID, 'https://fonts.googleapis.com', false);
    ensurePreconnect(FONT_STATIC_ID, 'https://fonts.gstatic.com', true);
    let link = document.getElementById(FONT_ID);
    if (!link) {
      link = document.createElement('link');
      link.id = FONT_ID;
      link.rel = 'stylesheet';
      link.href = FONTS_URL;
    }
    if (link.parentNode !== target) target.appendChild(link);
    rememberManagedDomNode(FONT_ID, link);
  }

  function setImportantStyle(el, property, value) {
    if (!el) return;
    if (el.style.getPropertyValue(property) !== value || el.style.getPropertyPriority(property) !== 'important') {
      el.style.setProperty(property, value, 'important');
    }
  }

  function setThemeEnabled(next) {
    enabled = !!next;
    appConfig.preferences.enabled = enabled;
    const configSaved = saveConfig();
    if (configSaved) {
      try { localStorage.setItem(ENABLED_KEY, String(enabled)); }
      catch (error) { setSettingsStatus('Theme state changed, but its compatibility preference could not be saved: ' + String(error && error.message || error), true); }
    }
    [STYLE_ID, CORE_EXTRA_ID, EXTRA_ID, THEME_ENGINE_ID].forEach(function (id) {
      const node = document.getElementById(id); if (node) node.disabled = !enabled;
    });
    if (enabled) {
      ensureFonts();
      startAppearanceController();
      syncAppearanceController({ force: true });
    } else {
      clearAppearanceScheduleTimer();
      // Keep the announcement latch honest so re-enabling does not replay a stale window notice.
      lastAnnouncedLockedWindow = appearanceState.lockedWindow || '';
      // A load/decode in flight is about to be invalidated. Release the de-duplication
      // latch so re-enabling starts a fresh attempt instead of skipping it. A completed
      // wallpaper keeps its latch (no needless reload on a plain disable/enable).
      const loadWasInFlight = wallpaperLoadPending || wallpaperDecodePending || wallpaperLoadActive || !!externalWallpaperTimer || !!wallpaperRequestHandle;
      // Really cancel in-flight work, not just invalidate its callbacks. Each helper
      // increments its attempt counter exactly once and does so before aborting; the
      // plain increments run only when the helper found nothing to cancel.
      if (!cancelCurrentWallpaperLoad(false)) externalWallpaperAttempt++;
      if (!cancelDefaultWallpaperLoad()) { wallpaperAttempt++; clearWallpaperTimer(); }
      if (loadWasInFlight) currentWallpaperChoice = null;
      wallpaperRequestStarted = false; wallpaperSettled = false;
      wallpaperLoadPending = false; wallpaperDecodePending = false;
    }
    paintBg();
    refreshSettingsUI();
  }

  function paintBg() {
    if (!isRuntimeOwner()) return;
    const activeProfile = getEffectiveProfile();
    const rawImage = bgUrl || (activeProfile.mode === 'dark' ? DARK_SWIRL_DATA_URL : SWIRL_DATA_URL);
    const image = 'url(' + JSON.stringify(rawImage) + ')';
    // setRootToken mirrors the value onto <body> as well, so the wallpaper
    // survives a root inline-style rewrite.
    setRootToken('--md-wallpaper', image);
    const el = document.getElementById(BG_ID);
    if (!el) return;

    // The wallpaper itself is painted by the canvas (html). This node now only
    // carries the optional dim overlay, so it is hidden entirely when dim is 0
    // to avoid keeping an extra full-screen layer alive.
    const dim = Number(activeProfile.wallpaper && activeProfile.wallpaper.dim !== undefined ? activeProfile.wallpaper.dim : 0);
    const showDimLayer = enabled && dim > 0.001;
    setImportantStyle(el, 'display', showDimLayer ? 'block' : 'none');
    setImportantStyle(el, 'visibility', showDimLayer ? 'visible' : 'hidden');
    setImportantStyle(el, 'position', 'fixed');
    setImportantStyle(el, 'inset', '0');
    setImportantStyle(el, 'z-index', '0');
    setImportantStyle(el, 'pointer-events', 'none');
    setImportantStyle(el, 'background-color', 'transparent');
    setImportantStyle(el, 'background-image', 'none');
  }

  function ensureWallpaperNode() {
    if (!document.body) return;
    let bg = document.getElementById(BG_ID);
    if (!bg) {
      bg = document.createElement('div');
      bg.id = BG_ID;
      bg.setAttribute('aria-hidden', 'true');
    }
    // DOM order is not significant: z-index handles stacking. Only repair a
    // missing node or a node that Discord moved out of body; do not prepend-loop.
    if (bg.parentElement !== document.body) document.body.prepend(bg);
    rememberManagedDomNode(BG_ID, bg);
  }

  function ensure() {
    if (!document.documentElement || !isRuntimeOwner()) return false;
    removeLegacySettingsEntries();
    // A claimed owner repairs its shared marker if Discord or an extension strips it.
    if (runtimeClaimed) writeRuntimeOwnershipMarker();
    ensureStyle(STYLE_ID, CSS);
    ensureStyle(CORE_EXTRA_ID, CORE_EXTRA_CSS);
    if (C.lite) {
      const extra = document.getElementById(EXTRA_ID);
      if (extra) extra.remove();
    } else {
      ensureStyle(EXTRA_ID, EXTRA_CSS);
    }
    ensureStyle(THEME_ENGINE_ID, THEME_ENGINE_CSS_BUILT);
    applyProfileTheme(getEffectiveProfile());
    ensureFonts();
    ensureWallpaperNode();
    paintBg();
    if (enabled) setProfileWallpaper(getEffectiveProfile().wallpaper.url);
    watchThemeRootAttributes();
    startObservers();
    watchManagedStyles();
    watchOwnerMarker();
    return true;
  }

  function clearWallpaperTimer() {
    if (wallpaperFallbackTimer) window.clearTimeout(wallpaperFallbackTimer);
    wallpaperFallbackTimer = 0;
  }

  function armWallpaperFallbackTimer(attempt) {
    if (!wallpaperLoadPending || wallpaperDecodePending || wallpaperSettled || wallpaperFallbackTimer) return;
    wallpaperFallbackTimer = window.setTimeout(function () {
      wallpaperFallbackTimer = 0;
      finishWallpaper(false, '', attempt);
    }, 10000);
  }

  function releaseDefaultImage() {
    const image = activeDefaultImage;
    activeDefaultImage = null;
    if (!image) return;
    try { image.onload = null; image.onerror = null; image.src = ''; } catch (_) {}
  }
  // Stops the hosted default wallpaper load. The attempt is invalidated FIRST so no
  // callback (load, error, or an already-running decode()) can apply an obsolete result,
  // even if detaching or clearing the source were to fire something synchronously.
  function cancelDefaultWallpaperLoad() {
    if (!activeDefaultImage && !wallpaperLoadPending && !wallpaperDecodePending && !wallpaperFallbackTimer) return false;
    wallpaperAttempt++;
    clearWallpaperTimer();
    releaseDefaultImage();
    wallpaperLoadPending = false; wallpaperDecodePending = false;
    wallpaperRequestStarted = false; wallpaperSettled = false;
    return true;
  }

  function finishWallpaper(loaded, url, attempt) {
    // Ignore completions from a timed-out or superseded resource attempt.
    if (attempt !== wallpaperAttempt || !isRuntimeOwner() || wallpaperSettled) return;
    activeDefaultImage = null; // this attempt is finished; drop the reference
    wallpaperSettled = true;
    wallpaperLoadPending = false;
    wallpaperDecodePending = false;
    clearWallpaperTimer();
    // Empty URL deliberately selects the built-in SVG on any failure.
    bgUrl = loaded ? url : '';
    // Permit a later lifecycle restore or Theme Toggle re-enable to retry.
    if (!loaded) {
      wallpaperRequestStarted = false;
      // Clear the de-duplication latch so a later lifecycle repair can retry
      // the bundled resource after a transient manager/resource failure.
      currentWallpaperChoice = null;
    }
    paintBg();
  }

  function useWallpaperResource(url, attempt) {
    if (attempt !== wallpaperAttempt || !isRuntimeOwner() || typeof url !== 'string' || !url) return false;
    wallpaperLoadPending = true;
    wallpaperDecodePending = false;
    releaseDefaultImage(); // a superseded default image must not stay referenced or attached
    const image = new Image();
    activeDefaultImage = image;
    image.onload = function () {
      if (attempt !== wallpaperAttempt || !isRuntimeOwner()) return;
      // The resource has loaded. Decode owns completion; the timeout is cleared
      // so a slow decode cannot lose a race to the network fallback timer.
      clearWallpaperTimer();
      if (typeof image.decode === 'function') {
        wallpaperDecodePending = true;
        Promise.resolve(image.decode()).then(function () {
          finishWallpaper(true, url, attempt);
        }).catch(function () {
          finishWallpaper(false, '', attempt);
        });
      } else {
        finishWallpaper(true, url, attempt);
      }
    };
    image.onerror = function () { finishWallpaper(false, '', attempt); };
    armWallpaperFallbackTimer(attempt);
    image.src = url;
    return true;
  }

  function loadWallpaper() {
    if (!isRuntimeOwner() || wallpaperRequestStarted || !enabled) return;
    const attempt = ++wallpaperAttempt;
    wallpaperRequestStarted = true;
    wallpaperSettled = false;
    wallpaperLoadPending = true;
    wallpaperDecodePending = false;
    clearWallpaperTimer();
    // Load the profile's hosted default wallpaper (Batman WebP or legacy light JPEG)
    // through the existing Image loader (load, decode, timeout, stale-attempt and owner checks).
    // If it cannot be fetched or decoded, finishWallpaper falls back to the
    // self-contained SVG, preserving the existing fallback behavior.
    lastWallpaperLoadMethod = 'hosted-resource';
    const hostedUrl = getDefaultWallpaperSource(getEffectiveProfile()).url;
    if (!hostedUrl || !useWallpaperResource(hostedUrl, attempt)) finishWallpaper(false, '', attempt);
  }


  function scheduleRepair() {
    if (!isRuntimeOwner() || repairQueued) return;
    repairQueued = true;
    const run = function () {
      repairQueued = false;
      if (!isRuntimeOwner()) return;
      ensure();
    };
    if (typeof requestAnimationFrame === 'function') {
      repairFrame = requestAnimationFrame(function () {
        repairFrame = 0;
        run();
      });
    } else {
      repairTimer = window.setTimeout(function () {
        repairTimer = 0;
        run();
      }, 50);
    }
  }

  function onAccountViewRestore() {
    if (!isRuntimeOwner()) return;
    watchOwnerMarker();
    watchManagedStyles();
    if (appearanceControllerStarted) syncAppearanceController();
    if (wallpaperLoadPending && !wallpaperDecodePending && !wallpaperSettled) armWallpaperFallbackTimer(wallpaperAttempt);
    scheduleRepair();
  }


  // Only semantic theme-root changes should trigger a full repair/repaint.
  // Discord mutates unrelated root/body/app-mount classes during composer and
  // typing activity; treating those as theme changes briefly exposed the solid
  // canvas (the wallpaper "disappearing" while typing).
  const THEME_ROOT_CLASS_TOKENS = ['theme-dark', 'theme-light', 'theme-darker', 'theme-midnight', 'visual-refresh'];
  function isThemeRootAttributeMutation(record) {
    if (!record || record.type !== 'attributes') return false;
    const node = record.target;
    if (!node || typeof node.getAttribute !== 'function') return false;
    const name = record.attributeName;
    if (name === 'data-theme') {
      return String(record.oldValue || '') !== String(node.getAttribute('data-theme') || '');
    }
    if (name !== 'class') return false;
    function relevant(value) {
      return String(value || '').trim().split(/\s+/).filter(function (token) {
        return THEME_ROOT_CLASS_TOKENS.indexOf(token) !== -1;
      }).sort().join(' ');
    }
    return relevant(record.oldValue) !== relevant(node.className);
  }
  function watchThemeRootAttributes() {
    if (typeof MutationObserver !== 'function' || !isRuntimeOwner()) return;
    // Disconnect observers for replaced/detached roots instead of retaining
    // every historical body/app-mount until pagehide.
    themeRootObservers.forEach(function (observer, node) {
      if (!node.isConnected) {
        observer.disconnect();
        themeRootObservers.delete(node);
      }
    });
    // Observe only the document root. Body/app-mount replacement is recovered
    // by the root child-list observer, not by attribute churn here.
    const roots = [document.documentElement];
    roots.forEach(function (node) {
      if (!node || themeRootObservers.has(node)) return;
      const observer = new MutationObserver(function (records) {
        if (!isRuntimeOwner()) return;
        for (let i = 0; i < records.length; i++) {
          if (isThemeRootAttributeMutation(records[i])) { scheduleRepair(); return; }
        }
      });
      observer.observe(node, { attributes: true, attributeFilter: ['class', 'data-theme'], attributeOldValue: true });
      themeRootObservers.set(node, observer);
    });
  }

  function startHeadObserver() {
    if (typeof MutationObserver !== 'function' || !document.head || runtimeSurrendered) return;
    const head = document.head;
    if (headObserver && observedHead === head) return;
    if (headObserver) headObserver.disconnect();
    observedHead = head;
    headObserver = new MutationObserver(function (records) {
      if (!isRuntimeOwner()) return;
      let managedNodeRemoved = false;
      for (let i = 0; i < records.length && !managedNodeRemoved; i++) {
        const removed = records[i].removedNodes;
        for (let j = 0; j < removed.length; j++) {
          const node = removed[j];
          if (node.nodeType !== 1) continue;
          if (node.id === OWNER_ID || node.id === STYLE_ID || node.id === CORE_EXTRA_ID ||
              node.id === EXTRA_ID || node.id === THEME_ENGINE_ID || node.id === FONT_ID || node.id === FONT_GOOGLE_ID ||
              node.id === FONT_STATIC_ID) {
            managedNodeRemoved = true;
            break;
          }
        }
      }
      if (managedNodeRemoved) scheduleRepair();
    });
    headObserver.observe(head, { childList: true });
  }

  function startObservers() {
    if (typeof MutationObserver !== 'function' || !document.documentElement || !isRuntimeOwner()) return;

    if (!rootObserver) {
      rootObserver = new MutationObserver(function () {
        if (!isRuntimeOwner()) return;
        // Watch only documentElement's direct children for head/body replacement.
        // The separate head observer handles stylesheet/font/owner node removals.
        if (document.head && document.head !== observedHead) startHeadObserver();
        const bodyChanged = !!document.body && document.body !== observedBody;
        if (document.body) startBodyObserver();
        let styleMisplaced = false;
        if (document.head) {
          for (let i = 0; i < MANAGED_STYLE_IDS.length; i++) {
            const node = document.getElementById(MANAGED_STYLE_IDS[i]);
            if (node && node.parentNode !== document.head) { styleMisplaced = true; break; }
          }
        }
        const styleMissing = !document.getElementById(STYLE_ID);
        const coreMissing = !document.getElementById(CORE_EXTRA_ID);
        const extraMissing = !C.lite && !document.getElementById(EXTRA_ID);
        const engineMissing = !document.getElementById(THEME_ENGINE_ID);
        const fontMissing = enabled && appConfig.preferences.loadGoogleFonts === true && (!document.getElementById(FONT_ID) ||
          !document.getElementById(FONT_GOOGLE_ID) || !document.getElementById(FONT_STATIC_ID));
        if (bodyChanged || styleMisplaced || styleMissing || coreMissing || extraMissing || engineMissing || fontMissing) scheduleRepair();
      });
      rootObserver.observe(document.documentElement, { childList: true });
    }
    startHeadObserver();
    startBodyObserver();
  }

  function startBodyObserver() {
    const body = document.body;
    if (!body || body === observedBody || typeof MutationObserver !== 'function') return;
    if (bodyObserver) bodyObserver.disconnect();
    observedBody = body;
    bodyObserver = new MutationObserver(function (records) {
      if (!isRuntimeOwner()) return;
      let wallpaperChanged = false;
      let appMountChanged = false;
      for (let i = 0; i < records.length; i++) {
        const record = records[i];
        const added = record.addedNodes;
        const removed = record.removedNodes;
        for (let j = 0; j < added.length; j++) {
          const node = added[j];
          if (node.nodeType === 1) {
            if (node.id === BG_ID) wallpaperChanged = true;
            if (node.id === 'app-mount') appMountChanged = true;
            if (node.id === 'dat-theme-settings-entry') node.remove();
          }
        }
        for (let j = 0; j < removed.length; j++) {
          const node = removed[j];
          if (node.nodeType === 1) {
            if (node.id === BG_ID) wallpaperChanged = true;
            if (node.id === 'app-mount') appMountChanged = true;
            if (node.id === 'dat-theme-settings-entry') node.remove();
          }
        }
      }
      const bg = document.getElementById(BG_ID);
      if (appMountChanged) {
        watchThemeRootAttributes();
        scheduleRepair();
      }
      if (wallpaperChanged && (!bg || bg.parentElement !== document.body)) scheduleRepair();
    });
    bodyObserver.observe(body, { childList: true });
  }

  function onPageHide() {
    if (runtimeSurrendered) return;
    flushConfigSave();
    clearAppearanceScheduleTimer();
    cancelCurrentWallpaperLoad(false);
    cancelDefaultWallpaperLoad(); // pending hosted default request/decode is released; pageshow starts one fresh attempt
    clearWallpaperTimer();
    externalWallpaperAttempt++;
    if (externalWallpaperTimer) window.clearTimeout(externalWallpaperTimer);
    externalWallpaperTimer = 0;
    currentWallpaperChoice = null;
    if (rootObserver) rootObserver.disconnect();
    if (headObserver) headObserver.disconnect();
    if (bodyObserver) bodyObserver.disconnect();
    if (ownerObserver) ownerObserver.disconnect();
    themeRootObservers.forEach(function (observer) { observer.disconnect(); });
    managedStyleObservers.forEach(function (observer) { observer.disconnect(); });
    themeRootObservers.clear();
    managedStyleObservers.clear();
    rootObserver = null;
    headObserver = null;
    observedHead = null;
    bodyObserver = null;
    ownerObserver = null;
    ownerMarkerObserved = null;
    ownerRootObserved = null;
    invalidateOwnerVersionCache();
    observedBody = null;
  }

  function onVisibilityChange() {
    if (runtimeSurrendered || !isRuntimeOwner()) return;
    if (!document.hidden) {
      onAppearanceVisibilityChange();
      watchThemeRootAttributes();
      onAccountViewRestore();
    } else {
      onAppearanceVisibilityChange();
    }
    if (document.hidden && C.wallpaperDrift) {
      const bg = document.getElementById(BG_ID);
      if (bg) setImportantStyle(bg, 'animation-play-state', 'paused');
    }
  }

  function installRuntimeListeners() {
    if (runtimeListenersInstalled || runtimeSurrendered) return;
    window.addEventListener('pageshow', onAccountViewRestore, true);
    window.addEventListener('pagehide', onPageHide, true);
    document.addEventListener('visibilitychange', onVisibilityChange, true);
    window.addEventListener('keydown', onThemeToggle, true);
    window.addEventListener('keydown', onThemeAudioMuteToggle, true);
    armThemeAudioUnlock();
    runtimeListenersInstalled = true;
  }

  function removeRuntimeListeners() {
    if (!runtimeListenersInstalled) return;
    window.removeEventListener('pageshow', onAccountViewRestore, true);
    window.removeEventListener('pagehide', onPageHide, true);
    document.removeEventListener('visibilitychange', onVisibilityChange, true);
    window.removeEventListener('keydown', onThemeToggle, true);
    window.removeEventListener('keydown', onThemeAudioMuteToggle, true);
    runtimeListenersInstalled = false;
  }

  const ProfileStore = profileStore;
  const ThemeEngine = Object.freeze({ apply: applyProfileTheme, getActive: getActiveProfile, getEffective: getEffectiveProfile, cssSource: THEME_ENGINE_CSS_BUILT });
  const ContextResolver = Object.freeze({ getCurrentContext: getCurrentContext, resolve: resolveContextProfile, state: contextState });
  const AppearanceController = Object.freeze({ sync: syncAppearanceController, start: startAppearanceController, stop: stopAppearanceController, state: appearanceState });
  const WallpaperManager = Object.freeze({ set: setProfileWallpaper, validate: validateWallpaperUrl });
  const SettingsUI = Object.freeze({ open: openSettings, close: closeSettings, openPresetPalette: openPresetCommandPalette });
  const BackupManager = Object.freeze({ exportConfig: exportConfig, importConfigFile: importConfigFile });
  const Contrast = Object.freeze({ audit: buildContrastAudit, matrix: buildContrastMatrix });

  const Runtime = Object.freeze({
    ensure: ensure,
    surrender: surrenderRuntime,
    isOwner: isRuntimeOwner,
    registerTeardown: registerTeardown,
    requestRepair: scheduleRepair,
    notify: showAlfredToast,
    modules: Object.freeze({ ProfileStore: ProfileStore, ThemeEngine: ThemeEngine, AppearanceController: AppearanceController, ContextResolver: ContextResolver, WallpaperManager: WallpaperManager, SettingsUI: SettingsUI, BackupManager: BackupManager, Contrast: Contrast })
  });

  registerTeardown('profile-store', flushConfigSave);
  registerTeardown('appearance-controller', stopAppearanceController);
  registerTeardown('batman-effects', teardownBatmanEffects);
  registerTeardown('settings-ui', destroySettingsUI);
  registerTeardown('navigation-hooks', function () { if (navigationCleanup) navigationCleanup(); });
  registerTeardown('wallpaper-manager', function () {
    cancelCurrentWallpaperLoad(false);
    cancelDefaultWallpaperLoad();
    externalWallpaperAttempt++;
    if (externalWallpaperTimer) window.clearTimeout(externalWallpaperTimer);
    externalWallpaperTimer = 0;
    decodedWallpaperCache.forEach(function (item) { if (item && item.objectUrl) { try { URL.revokeObjectURL(item.objectUrl); } catch (_) {} } });
    decodedWallpaperCache.clear();
    clearWallpaperTimer();
  });

  function initializeRuntime() {
    if (runtimeSurrendered || runtimeInitialized) return runtimeInitialized;
    if (!document.documentElement) {
      runtimeStartPending = true;
      // document-start can run before <html> exists; wait for it without
      // claiming ownership or changing DOM until a root is available.
      if (typeof MutationObserver === 'function' && !rootWaitObserver) {
        rootWaitObserver = new MutationObserver(function () {
          if (!document.documentElement || runtimeSurrendered) return;
          rootWaitObserver.disconnect();
          rootWaitObserver = null;
          initializeRuntime();
        });
        rootWaitObserver.observe(document, { childList: true });
      } else if (!rootWaitObserver) {
        document.addEventListener('DOMContentLoaded', function () {
          if (!runtimeSurrendered) initializeRuntime();
        }, { once: true });
      }
      return false;
    }
    runtimeStartPending = false;
    const currentOwner = readOwnerVersion();
    if (currentOwner.value && compareParsedVersions(currentOwner.parsed, VERSION_PARSED) >= 0) {
      runtimeBlockedByOwner = true;
      return false;
    }
    try {
      captureRootSnapshot();
      // Claim first. ensure() inserts styles, wallpaper and font elements, so
      // it must never run before this runtime has exclusive ownership.
      if (!claimRuntimeOwnership()) {
        runtimeBlockedByOwner = true;
        originalRootSnapshot = null;
        return false;
      }
      removeLegacyBuilds();
      if (!ensure()) throw new Error('Theme DOM initialization did not complete.');
      watchManagedStyles();
      watchOwnerMarker();
      startAppearanceController();
      installRuntimeListeners();
      createNavigationHooks();
      if (!appConfig.preferences.setupComplete && shouldAutoOpenSettingsOnce()) openSettings();
      if (Host.storage && typeof Host.storage.activateWrites === 'function') Host.storage.activateWrites();
      runtimeInitialized = true;
      runtimeBlockedByOwner = false;
      return true;
    } catch (error) {
      recordDiagnosticError('runtime-init', error);
      rollbackRuntimeInitialization();
      if (window.console && typeof window.console.warn === 'function') {
        window.console.warn('[Batman Theme] Initialization failed; owned changes were rolled back.', error);
      }
      return false;
    }
  }

  // Theme enable/disable toggle: Ctrl + Alt + Shift + D. The extra modifier avoids common
  // AltGr/Ctrl+Alt character-input collisions; repeats and Meta are ignored.
  function onThemeToggle(e) {
    if (runtimeSurrendered || !isRuntimeOwner()) return;
    const altGraph = typeof e.getModifierState === 'function' && e.getModifierState('AltGraph');
    if (e.repeat || e.metaKey || altGraph || !e.ctrlKey || !e.altKey || !e.shiftKey ||
        (String(e.key || '').toLowerCase() !== 'd' && String(e.code || '').toLowerCase() !== 'keyd')) return;
    e.preventDefault();
    setThemeEnabled(!enabled);
  }

  let originalRootSnapshot = null;
  const MANAGED_DOM_IDS = [STYLE_ID, CORE_EXTRA_ID, EXTRA_ID, THEME_ENGINE_ID, FONT_ID, FONT_GOOGLE_ID, FONT_STATIC_ID, BG_ID, SETTINGS_STYLE_ID];
  const lastManagedDomNodes = Object.create(null);
  function rememberManagedDomNode(id, node) {
    if (node) lastManagedDomNodes[id] = node;
  }
  function captureManagedDomSnapshot() {
    const snapshots = Object.create(null);
    MANAGED_DOM_IDS.forEach(function (id) {
      const node = document.getElementById(id);
      if (!node) { snapshots[id] = null; return; }
      snapshots[id] = {
        node: node,
        attributes: Array.from(node.attributes || []).map(function (attribute) { return [attribute.name, attribute.value]; }),
        textContent: node.textContent,
        disabled: 'disabled' in node ? node.disabled : undefined,
        parent: node.parentNode,
        nextSibling: node.nextSibling
      };
    });
    return snapshots;
  }
  function restoreManagedDomSnapshot() {
    if (!originalRootSnapshot || !originalRootSnapshot.domNodes) return;
    MANAGED_DOM_IDS.forEach(function (id) {
      const previous = originalRootSnapshot.domNodes[id];
      const current = document.getElementById(id);
      const lastOwned = lastManagedDomNodes[id];
      if (!previous) {
        if (current && current === lastOwned) current.remove();
        return;
      }
      if (current && current !== previous.node && current !== lastOwned) return;
      if (current && current !== previous.node && current === lastOwned) current.remove();
      const node = previous.node;
      Array.from(node.attributes || []).forEach(function (attribute) { node.removeAttribute(attribute.name); });
      previous.attributes.forEach(function (entry) { node.setAttribute(entry[0], entry[1]); });
      if (node.textContent !== previous.textContent) node.textContent = previous.textContent;
      if (previous.disabled !== undefined && node.disabled !== previous.disabled) node.disabled = previous.disabled;
      if (previous.parent && previous.parent.isConnected) {
        const next = previous.nextSibling && previous.nextSibling.parentNode === previous.parent ? previous.nextSibling : null;
        if (node.parentNode !== previous.parent || node.nextSibling !== next) previous.parent.insertBefore(node, next);
      }
    });
  }
  function captureRootSnapshot() {
    const root = document.documentElement;
    if (!root || originalRootSnapshot) return;
    const body = document.body;
    const tokenNames = Object.keys(createDiscordThemeValues(getEffectiveProfile())).concat(['--md-wallpaper']);
    const tokens = Object.create(null);
    const bodyTokens = Object.create(null);
    tokenNames.forEach(function (name) {
      tokens[name] = { value: root.style.getPropertyValue(name), priority: root.style.getPropertyPriority(name) };
      if (body) bodyTokens[name] = { value: body.style.getPropertyValue(name), priority: body.style.getPropertyPriority(name) };
    });
    const attrs = Object.create(null);
    ['data-dt-performance', 'data-dt-theme-signature', 'data-dat-theme-legacy-cleanup', ROOT_OWNER_ATTR, ROOT_OWNER_INSTANCE_ATTR].forEach(function (name) { attrs[name] = root.hasAttribute(name) ? root.getAttribute(name) : null; });
    const marker = document.getElementById(OWNER_ID);
    originalRootSnapshot = { tokens: tokens, bodyNode: body, bodyTokens: bodyTokens, attrs: attrs, domNodes: captureManagedDomSnapshot(), markerExisted: !!marker, markerVersion: marker ? marker.getAttribute('data-version') : null, markerOwnerId: marker ? marker.getAttribute('data-owner-id') : null, markerParent: marker ? marker.parentNode : null };
  }
  function restoreRootSnapshot() {
    const root = document.documentElement;
    if (!root || !originalRootSnapshot) return;
    Object.keys(lastAppliedRootTokens).forEach(function (name) {
      const current = root.style.getPropertyValue(name);
      if (current !== lastAppliedRootTokens[name]) return;
      const previous = originalRootSnapshot.tokens[name];
      if (previous && previous.value) root.style.setProperty(name, previous.value, previous.priority || '');
      else root.style.removeProperty(name);
    });
    // The body mirror has its own ownership record. Discord can replace the
    // root's entire inline style after startup; in that case the root values no
    // longer match lastAppliedRootTokens, but the body values are still ours and
    // must not survive plugin stop(). Restore any pre-plugin body value when the
    // body node is unchanged, otherwise remove only the value we still own.
    const body = document.body;
    if (body) {
      Object.keys(lastAppliedBodyTokens).forEach(function (name) {
        if (body.style.getPropertyValue(name) !== lastAppliedBodyTokens[name]) return;
        const previous = originalRootSnapshot.bodyNode === body && originalRootSnapshot.bodyTokens ? originalRootSnapshot.bodyTokens[name] : null;
        if (previous && previous.value) body.style.setProperty(name, previous.value, previous.priority || '');
        else body.style.removeProperty(name);
      });
    }
    Object.keys(lastAppliedRootAttributes).forEach(function (name) {
      if (root.getAttribute(name) !== lastAppliedRootAttributes[name]) return;
      const previous = originalRootSnapshot.attrs[name];
      if (previous === null || previous === undefined) root.removeAttribute(name);
      else root.setAttribute(name, previous);
    });
    if (root.getAttribute(ROOT_OWNER_ATTR) === VERSION) {
      const previousOwner = originalRootSnapshot.attrs[ROOT_OWNER_ATTR];
      if (previousOwner === null || previousOwner === undefined) root.removeAttribute(ROOT_OWNER_ATTR);
      else root.setAttribute(ROOT_OWNER_ATTR, previousOwner);
    }
    const marker = document.getElementById(OWNER_ID);
    if (marker && marker.getAttribute('data-owner-id') === RUNTIME_INSTANCE_ID) {
      if (originalRootSnapshot.markerExisted) {
        if (originalRootSnapshot.markerVersion === null) marker.removeAttribute('data-version');
        else marker.setAttribute('data-version', originalRootSnapshot.markerVersion);
        if (originalRootSnapshot.markerOwnerId === null) marker.removeAttribute('data-owner-id');
        else marker.setAttribute('data-owner-id', originalRootSnapshot.markerOwnerId);
        if (originalRootSnapshot.markerParent && originalRootSnapshot.markerParent.isConnected && marker.parentNode !== originalRootSnapshot.markerParent) originalRootSnapshot.markerParent.appendChild(marker);
      } else marker.remove();
    }
    originalRootSnapshot = null;
  }
  function removeOwnedDom() {
    restoreManagedDomSnapshot();
    restoreRootSnapshot();
    Object.keys(lastManagedDomNodes).forEach(function (id) { delete lastManagedDomNodes[id]; });
  }
  function ownsRuntimeMarker() {
    const root = document.documentElement;
    const marker = document.getElementById(OWNER_ID);
    return !!(root && marker && marker.getAttribute('data-version') === VERSION && root.getAttribute(ROOT_OWNER_ATTR) === VERSION && marker.getAttribute('data-owner-id') === RUNTIME_INSTANCE_ID && root.getAttribute(ROOT_OWNER_INSTANCE_ATTR) === RUNTIME_INSTANCE_ID);
  }
  function rollbackRuntimeInitialization() {
    const root = document.documentElement;
    const marker = document.getElementById(OWNER_ID);
    const foreignOwner = !!((root && ((root.getAttribute(ROOT_OWNER_ATTR) && root.getAttribute(ROOT_OWNER_ATTR) !== VERSION) || (root.getAttribute(ROOT_OWNER_INSTANCE_ATTR) && root.getAttribute(ROOT_OWNER_INSTANCE_ATTR) !== RUNTIME_INSTANCE_ID))) || (marker && ((marker.getAttribute('data-version') && marker.getAttribute('data-version') !== VERSION) || (marker.getAttribute('data-owner-id') && marker.getAttribute('data-owner-id') !== RUNTIME_INSTANCE_ID))));
    const ownsMarker = ownsRuntimeMarker();
    runtimeInitialized = false;
    runtimeStartPending = false;
    surrenderRuntime();
    if (ownsMarker) removeOwnedDom();
    else if (!foreignOwner) { restoreManagedDomSnapshot(); restoreRootSnapshot(); }
  }
  function start() {
    if (safeModeAtStartup || runtimeSurrendered) return false;
    return initializeRuntime() === true;
  }
  function stop() {
    const ownsMarker = ownsRuntimeMarker();
    surrenderRuntime();
    runtimeInitialized = false;
    runtimeStartPending = false;
    if (ownsMarker) removeOwnedDom();
  }
  function onSwitch() {
    if (!isRuntimeOwner()) return;
    syncAppearanceController();
    scheduleRepair();
  }
  return {
    start: start, stop: stop, onSwitch: onSwitch, enterSafeMode: enterSafeMode,
    isSafeMode: false, version: VERSION,
    // The host asks the runtime to show a notice; without this the Alfred card was
    // unreachable and every theme message fell back to the plain Discord toast.
    notify: showAlfredToast,
    modules: Runtime.modules,
    isInitialized: function () { return runtimeInitialized; },
    isPending: function () { return runtimeStartPending; },
    isBlockedByOwner: function () { return runtimeBlockedByOwner; }
  };
}


module.exports = class DatThemePlugin {
  constructor(meta) {
    this.meta = meta || {};
    this.api = null;
    this.storage = null;
    this.runtime = null;
    this.started = false;
    this.safeModeActive = false;
    this.runtimeStartResult = false;
    this.safeModeKeyHandler = this.handleSafeModeShortcut.bind(this);
  }

  start() {
    if (this.started) return;
    this.started = true;

    try {
      this.api = new BdApi(DAT_THEME_PLUGIN_NAME);
      this.storage = createDatThemeStorage(this.api);
      this.safeModeActive = this.storage.getItem(DAT_THEME_SAFE_MODE_KEY) === '1';
      window.addEventListener('keydown', this.safeModeKeyHandler, true);
      this.createRuntime();
      if (this.safeModeActive) console.warn('[Batman Theme] Safe mode is active. Press Ctrl+Shift+F12 to leave safe mode.');
    } catch (error) {
      this.started = false;
      window.removeEventListener('keydown', this.safeModeKeyHandler, true);
      const detail = String(error && error.message || error || 'Unknown startup error');
      try {
        if (this.api && this.api.UI && typeof this.api.UI.showToast === 'function') {
          this.api.UI.showToast("Batman Theme could not start. Existing plugin data was not intentionally changed. Before repair, disable Batman Theme and back up the 'Dat Theme.config.json' file in BetterDiscord's plugins data folder (the folder varies by OS). Do not delete your only copy. Details: " + detail, { type: 'error', timeout: 15000 });
        }
      } catch (toastError) {
        console.warn('[Batman Theme] Could not display the startup recovery notice.', toastError);
      }
      console.error('[Batman Theme] Plugin startup failed. Stored data was not intentionally overwritten.', error);
      throw error;
    }
  }

  createRuntime() {
    if (!this.started || !this.storage || this.safeModeActive) return;
    const plugin = this;
    const host = {
      storage: this.storage,
      logger: {
        info: function () { console.info.apply(console, ['[Batman Theme]'].concat(Array.from(arguments))); },
        warn: function () { console.warn.apply(console, ['[Batman Theme]'].concat(Array.from(arguments))); }
      },
      httpRequest: function (options) {
        return createDesktopHttpRequest(options, typeof require === 'function' ? require : null);
      },
      useHistoryHooks: false,
      isBetterDiscord: true,
      disableDirectWallpaperFallback: true,
      isBlockedWallpaperHostname: isBlockedDesktopWallpaperHostname,
      notify: function (message, type, timeout) {
        try {
          if (plugin.runtime && typeof plugin.runtime.notify === 'function' && plugin.runtime.notify(message, type, timeout) === true) return true;
        } catch (error) {
          console.warn('[Batman Theme] Could not display an Alfred notice.', error);
        }
        return host.fallbackToast(message, type, timeout);
      },
      fallbackToast: function (message, type, timeout) {
        try {
          if (plugin.api && plugin.api.UI && typeof plugin.api.UI.showToast === 'function') {
            plugin.api.UI.showToast(String(message), { type: type || 'info', timeout: timeout || 9000 });
            return true;
          }
        } catch (error) {
          console.warn('[Batman Theme] Could not display a notification.', error);
        }
        console.warn('[Batman Theme] ' + String(message));
        return false;
      },
      enterSafeMode: function () { plugin.activateSafeMode(); }
    };
    this.runtime = createDatThemeRuntime(host);
    if (!this.runtime || this.runtime.isSafeMode || this.runtime.blockedByOwner) {
      if (this.runtime && this.runtime.blockedByOwner) console.warn('[Batman Theme] Another Batman Theme runtime already owns this view. Disable the other copy before enabling this plugin.');
      return;
    }
    this.runtimeStartResult = this.runtime.start() === true;
    if (!this.runtimeStartResult && this.runtime.isBlockedByOwner && this.runtime.isBlockedByOwner()) {
      console.warn('[Batman Theme] Runtime did not start because another Batman Theme owner is already active.');
    } else if (!this.runtimeStartResult && !(this.runtime.isPending && this.runtime.isPending())) {
      console.error('[Batman Theme] Plugin loaded, but the theme runtime did not initialize. See Diagnostics.');
    }
  }

  activateSafeMode() {
    this.safeModeActive = true;
    if (this.runtime) {
      try { this.runtime.stop(); } catch (error) { console.warn('[Batman Theme] Safe-mode cleanup failed.', error); }
      this.runtime = null;
    }
    console.warn('[Batman Theme] Safe mode enabled. Press Ctrl+Shift+F12 to resume the theme.');
  }

  handleSafeModeShortcut(event) {
    if (!event || event.repeat || !event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey || event.key !== 'F12') return;
    event.preventDefault();
    if (this.safeModeActive) {
      try { this.storage.removeItem(DAT_THEME_SAFE_MODE_KEY); }
      catch (error) { console.error('[Batman Theme] Could not clear the safe-mode flag.', error); return; }
      this.safeModeActive = false;
      this.createRuntime();
      console.info('[Batman Theme] Safe mode disabled. Theme startup requested.');
      return;
    }
    if (this.runtime && typeof this.runtime.enterSafeMode === 'function') this.runtime.enterSafeMode();
  }

  onSwitch() {
    if (!this.safeModeActive && this.runtime &&
        (!this.runtime.isInitialized || this.runtime.isInitialized()) &&
        typeof this.runtime.onSwitch === 'function') {
      this.runtime.onSwitch();
    }
  }

  get runtimeState() {
    if (!this.started) return 'stopped';
    if (this.safeModeActive) return 'safe-mode';
    if (!this.runtime) return 'unavailable';
    if (this.runtime.isInitialized && this.runtime.isInitialized()) return 'running';
    if (this.runtime.isPending && this.runtime.isPending()) return 'pending';
    if (this.runtime.isBlockedByOwner && this.runtime.isBlockedByOwner()) return 'blocked-by-owner';
    return this.runtimeStartResult ? 'running' : 'failed';
  }

  stop() {
    if (!this.started) return;
    this.started = false;
    window.removeEventListener('keydown', this.safeModeKeyHandler, true);
    if (this.runtime) {
      try { this.runtime.stop(); }
      catch (error) { console.error('[Batman Theme] Plugin shutdown failed.', error); }
      this.runtime = null;
    }
    this.api = null;
    this.storage = null;
    this.runtimeStartResult = false;
  }
};

// Exposed only to permit isolated Node tests of the desktop host boundary.
module.exports.__test = {
  createDatThemeStorage: createDatThemeStorage,
  createBetterDiscordHttpRequest: createBetterDiscordHttpRequest,
  createDesktopHttpRequest: createDesktopHttpRequest,
  discardWallpaperResponse: discardWallpaperResponse,
  createPublicDnsLookup: createPublicDnsLookup,
  isPublicWallpaperAddress: isPublicWallpaperAddress,
  readWallpaperDimensions: readWallpaperDimensions,
  validateWallpaperDimensions: validateWallpaperDimensions,
  getWallpaperDimensionError: getWallpaperDimensionError
};
