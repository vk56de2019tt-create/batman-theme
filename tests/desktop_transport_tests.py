"""Regression tests for BetterDiscord's real Electron get()-only HTTPS transport.

The desktop renderer does not expose Node's request()/dns modules. These tests
exercise the adapter that keeps the existing verified-DNS, redirect, size and
image-validation policy while using BetterDiscord's observed get() transport.
"""
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
JS = r"""
'use strict';
const fs = require('fs');
const { EventEmitter } = require('events');
const source = fs.readFileSync('src/dat-theme-batman.js', 'utf8');
const marker = 'module.exports = class DatThemePlugin';
const prefix = source.slice(0, source.indexOf(marker));
(0, eval)(prefix + `
globalThis.__createDesktopHttpRequest = createDesktopHttpRequest;
globalThis.__queryWallpaperDnsOverHttps = queryWallpaperDnsOverHttps;
`);

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+XwWjJwAAAABJRU5ErkJggg==', 'base64');
const PUBLIC_A = '93.184.216.34';
const PUBLIC_AAAA = '2606:2800:220:1:248:1893:25c8:1946';

function dnsJson(type, address) {
  const answers = type === 1 ? [{ type: 1, data: address }] : [{ type: 28, data: address }];
  return new Response(JSON.stringify({ Status: 0, Answer: answers }), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
}

function installDnsFetch(a = PUBLIC_A, aaaa = PUBLIC_AAAA) {
  globalThis.fetch = async function (url) {
    return /type=1$/.test(url) ? dnsJson(1, a) : dnsJson(28, aaaa);
  };
}

function transport(statusCode, headers, body = PNG) {
  return {
    get(url, options, callback) {
      const emitter = new EventEmitter();
      callback(emitter);
      setTimeout(() => {
        options.lookup(new URL(url).hostname, { all: true, family: 0 }, (error) => {
          if (error) { emitter.emit('error', error); return; }
          if (body && body.length) emitter.emit('data', new Uint8Array(body));
          emitter.emit('end', { statusCode, statusMessage: statusCode === 200 ? 'OK' : 'Found', headers });
        });
      }, 0);
      return emitter;
    }
  };
}

function automaticRedirectTransport(secondHostname) {
  return {
    get(url, options, callback) {
      const emitter = new EventEmitter();
      callback(emitter);
      setTimeout(() => {
        options.lookup(new URL(url).hostname, { all: true, family: 0 }, (firstError) => {
          if (firstError) { emitter.emit('error', firstError); return; }
          options.lookup(secondHostname || new URL(url).hostname, { all: true, family: 0 }, (redirectError) => {
            if (redirectError) { emitter.emit('error', redirectError); return; }
            emitter.emit('data', new Uint8Array(PNG));
            emitter.emit('end', { statusCode: 200, statusMessage: 'OK', headers: { 'content-type': 'image/png' } });
          });
        });
      }, 0);
      return emitter;
    }
  };
}

function request(https, options, requireImpl) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (kind, value) => {
      if (settled) return;
      settled = true;
      resolve({ kind, value });
    };
    const nodeRequire = requireImpl || ((name) => {
      if (name === 'https') return https;
      if (name === 'dns') throw new Error('The renderer path must not require Node dns.');
      throw new Error('Unexpected require: ' + name);
    });
    globalThis.__createDesktopHttpRequest(Object.assign({
      url: 'https://example.com/image.png', method: 'GET', timeout: 5000,
      onload: (response) => finish('load', response),
      onerror: (error) => finish('error', error)
    }, options || {}), nodeRequire);
  });
}

function check(name, condition, detail) {
  if (!condition) {
    console.error('FAIL ' + name + (detail === undefined ? '' : '  [' + detail + ']'));
    process.exitCode = 1;
  } else {
    console.log('PASS ' + name);
  }
}

(async () => {
  installDnsFetch();
  let lookupCalls = 0;
  let observedOptions = null;
  const https = {
    get(url, options, callback) {
      observedOptions = options;
      const emitter = new EventEmitter();
      callback(emitter);
      setTimeout(() => {
        options.lookup(new URL(url).hostname, { all: true, family: 0 }, (error, addresses) => {
          if (error) { emitter.emit('error', error); return; }
          lookupCalls++;
          check('verified lookup returns IPv4 and IPv6 addresses', Array.isArray(addresses) && addresses.length === 2);
          emitter.emit('data', new Uint8Array(PNG));
          emitter.emit('end', { statusCode: 200, statusMessage: 'OK', headers: { 'content-type': 'image/png', 'content-length': String(PNG.length) } });
        });
      }, 0);
      return emitter;
    }
  };
  const success = await request(https);
  check('get()-only transport completes successfully', success.kind === 'load' && success.value.status === 200, success.kind);
  const blob = success.kind === 'load' && success.value.response;
  const bytes = blob ? Buffer.from(await blob.arrayBuffer()) : Buffer.alloc(0);
  check('verified image bytes and MIME reach the caller', blob && blob.type === 'image/png' && bytes.equals(PNG), blob && blob.type);
  check('Node dns is never required in the renderer path', lookupCalls === 1, lookupCalls);
  check('renderer requests disable pooled sockets and close each connection', observedOptions && observedOptions.agent === false && String(observedOptions.headers && observedOptions.headers.Connection || '').toLowerCase() === 'close', observedOptions && observedOptions.agent);

  const hybrid = {
    request() { throw new Error('The Node request path must not be used without dns.'); },
    get(url, options, callback) { return https.get(url, options, callback); }
  };
  const hybridResult = await request(hybrid, undefined, (name) => {
    if (name === 'https') return hybrid;
    if (name === 'dns') throw new Error('dns is unavailable in this hybrid renderer.');
    throw new Error('Unexpected require: ' + name);
  });
  check('a renderer exposing request() but no dns falls back to the verified get() path', hybridResult.kind === 'load' && hybridResult.value.status === 200, hybridResult.kind);

  const stalled = {
    get(url, options, callback) {
      const emitter = new EventEmitter();
      callback(emitter);
      return emitter;
    }
  };
  const timedOut = await request(stalled, { timeout: 100 });
  check('a stalled renderer transport reaches the request timeout', timedOut.kind === 'error' && /timed out/i.test(String(timedOut.value && timedOut.value.message || '')), timedOut.kind);

  installDnsFetch('127.0.0.1', '::1');
  const privateResult = await request(transport(200, { 'content-type': 'image/png' }));
  check('private DNS answers fail closed', privateResult.kind === 'error' && /non-public|unverifiable/.test(String(privateResult.value && privateResult.value.message || '')), privateResult.kind);

  installDnsFetch();
  const redirect = await request(transport(302, { location: 'https://images.example.com/final.png', 'content-type': 'text/plain' }, Buffer.from('redirect')));
  check('redirect status and Location remain visible to the redirect policy', redirect.kind === 'load' && redirect.value.status === 302 && /location:\s*https:\/\/images\.example\.com\/final\.png/i.test(redirect.value.responseHeaders), redirect.kind);

  const concealedSameHostRedirect = await request(automaticRedirectTransport());
  check('automatic same-host redirects fail closed when their hop is concealed', concealedSameHostRedirect.kind === 'error' && /redirect.*verif/i.test(String(concealedSameHostRedirect.value && concealedSameHostRedirect.value.message || '')), concealedSameHostRedirect.kind);

  const concealedCrossHostRedirect = await request(automaticRedirectTransport('redirect.example.com'));
  check('automatic cross-host redirects fail closed before resolving the new host', concealedCrossHostRedirect.kind === 'error' && /redirect hostname.*verif/i.test(String(concealedCrossHostRedirect.value && concealedCrossHostRedirect.value.message || '')), concealedCrossHostRedirect.kind);

  const oversized = await request(transport(200, { 'content-type': 'image/png', 'content-length': String(8 * 1024 * 1024 + 1) }));
  check('declared downloads above 8 MiB are rejected', oversized.kind === 'error' && /8 MB limit/.test(String(oversized.value && oversized.value.message || '')), oversized.kind);

  const oversizedBody = await request(transport(200, { 'content-type': 'image/png' }, Buffer.alloc(8 * 1024 * 1024 + 1)));
  check('transferred bodies above 8 MiB are rejected', oversizedBody.kind === 'error' && /8 MB limit/.test(String(oversizedBody.value && oversizedBody.value.message || '')), oversizedBody.kind);

  let calls = 0;
  globalThis.fetch = async function () {
    calls++;
    if (calls === 1) throw new Error('temporary resolver failure');
    return dnsJson(1, PUBLIC_A);
  };
  const fallback = await globalThis.__queryWallpaperDnsOverHttps('example.com', 1);
  check('DNS-over-HTTPS falls back to the second trusted resolver', calls === 2 && fallback.length === 1 && fallback[0].address === PUBLIC_A, calls);
})().catch((error) => {
  console.error('FAIL unexpected exception  [' + String(error && error.stack || error) + ']');
  process.exitCode = 1;
});
"""


def main() -> int:
    run = subprocess.run(
        ["node", "-e", JS],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if run.stdout:
        print(run.stdout, end="")
    if run.stderr:
        print(run.stderr, end="", file=sys.stderr)
    return run.returncode


if __name__ == "__main__":
    raise SystemExit(main())
