"""Asset availability and format checks for the hosted Batman Theme artwork.

The default run is deterministic and checks the files that are actually published
from this repository. Pass --live to additionally fetch the exact URLs used by
the plugin and verify that they return valid, non-animated WebP images.
"""
from __future__ import annotations

import argparse
import hashlib
import os
import subprocess
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)

ASSETS = {
    "joker-gotham-cinematic.webp": {
        "url": "https://raw.githubusercontent.com/vk56de2019tt-create/batman-theme/main/assets/joker-gotham-cinematic.webp",
        "minimum": (1280, 720),
        "maximum_pixels": 16_000_000,
    },
    "alfred-pennyworth-comic-portrait.webp": {
        "url": "https://raw.githubusercontent.com/vk56de2019tt-create/batman-theme/main/assets/alfred-pennyworth-comic-portrait.webp",
        "minimum": (256, 256),
        "maximum_pixels": 16_000_000,
    },
}
REMOTE_ASSETS = {
    "batman-moon.webp": {
        "url": "https://raw.githubusercontent.com/vk56de2019tt-create/discord-bg/d4d028b5f04e0ca1b3c7f6ef30c8772ee18e6ffc/batman-moon.webp",
        "content_type": "image/webp",
        "magic": b"RIFF",
        "maximum_bytes": 8 * 1024 * 1024,
    },
    "desktop.jpeg": {
        "url": "https://raw.githubusercontent.com/vk56de2019tt-create/discord-bg/main/desktop.jpeg",
        "content_type": "image/jpeg",
        "magic": b"\xff\xd8",
        "maximum_bytes": 8 * 1024 * 1024,
    },
    "bat-signal-flash-16x9.svg": {
        "url": "https://raw.githubusercontent.com/vk56de2019tt-create/discord-bg/main/bat-signal-flash-16x9.svg",
        "content_type": "image/svg+xml",
        "magic": b"<svg",
        "maximum_bytes": 1024 * 1024,
    },
}
MAX_DOWNLOAD_BYTES = 8 * 1024 * 1024
MAX_DIMENSION = 8192

results: list[tuple[str, bool, str]] = []


def check(name: str, condition: bool, detail: str = "") -> None:
    results.append((name, bool(condition), detail))
    print(("PASS " if condition else "FAIL ") + name + (f"  [{detail}]" if detail else ""))


def webp_dimensions(data: bytes) -> tuple[int, int] | None:
    """Return dimensions from a static WebP without decoding the whole image."""
    if len(data) < 30 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        return None
    offset = 12
    while offset + 8 <= len(data):
        chunk_type = data[offset:offset + 4]
        chunk_size = int.from_bytes(data[offset + 4:offset + 8], "little")
        payload_start = offset + 8
        payload_end = payload_start + chunk_size
        if payload_end > len(data):
            return None
        payload = data[payload_start:payload_end]
        if chunk_type == b"VP8X" and len(payload) >= 10:
            width = 1 + int.from_bytes(payload[4:7], "little")
            height = 1 + int.from_bytes(payload[7:10], "little")
            return width, height
        if chunk_type == b"VP8 " and len(payload) >= 10 and payload[3:6] == b"\x9d\x01\x2a":
            width = int.from_bytes(payload[6:8], "little") & 0x3FFF
            height = int.from_bytes(payload[8:10], "little") & 0x3FFF
            return width, height
        if chunk_type == b"VP8L" and len(payload) >= 5 and payload[0] == 0x2F:
            bits = int.from_bytes(payload[1:5], "little")
            return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
        offset = payload_end + (chunk_size & 1)
    return None


def is_animated_webp(data: bytes) -> bool:
    offset = 12
    while offset + 8 <= len(data):
        chunk_type = data[offset:offset + 4]
        chunk_size = int.from_bytes(data[offset + 4:offset + 8], "little")
        payload_end = offset + 8 + chunk_size
        if payload_end > len(data):
            break
        if chunk_type in (b"ANIM", b"ANMF"):
            return True
        offset = payload_end + (chunk_size & 1)
    return False


def validate_local(path: str, spec: dict[str, object]) -> bytes | None:
    try:
        with open(path, "rb") as handle:
            data = handle.read(MAX_DOWNLOAD_BYTES + 1)
    except OSError as error:
        check(f"{os.path.basename(path)} exists", False, repr(error))
        return None
    check(f"{os.path.basename(path)} exists", True, f"{len(data)} bytes")
    check(f"{os.path.basename(path)} is a RIFF/WEBP file", len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP")
    check(f"{os.path.basename(path)} is within the 8 MiB download limit", 0 < len(data) <= MAX_DOWNLOAD_BYTES)
    check(f"{os.path.basename(path)} is static (not animated WebP)", not is_animated_webp(data))
    dimensions = webp_dimensions(data)
    minimum = tuple(spec["minimum"])
    maximum_pixels = int(spec["maximum_pixels"])
    check(
        f"{os.path.basename(path)} has usable dimensions",
        dimensions is not None
        and dimensions[0] >= minimum[0]
        and dimensions[1] >= minimum[1]
        and dimensions[0] <= MAX_DIMENSION
        and dimensions[1] <= MAX_DIMENSION
        and dimensions[0] * dimensions[1] <= maximum_pixels,
        f"{dimensions[0]}x{dimensions[1]}" if dimensions else "unreadable",
    )
    return data


def validate_live(name: str, url: str, local: bytes) -> None:
    request = urllib.request.Request(url, headers={"User-Agent": "Batman-Theme-asset-check/1.0"})
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            data = response.read(MAX_DOWNLOAD_BYTES + 1)
            status = getattr(response, "status", response.getcode())
            content_type = response.headers.get_content_type()
    except Exception as error:  # network failures are actionable release failures
        check(f"{name} live URL returns the image", False, repr(error))
        return
    check(f"{name} live URL returns HTTP 200", status == 200, f"status={status}")
    check(f"{name} live URL returns image/webp", content_type == "image/webp", f"content-type={content_type}")
    check(f"{name} live response is a complete static WebP", data == local, f"{len(data)} bytes sha256={hashlib.sha256(data).hexdigest()[:12]}")


def validate_remote_only(name: str, spec: dict[str, object]) -> None:
    url = str(spec["url"])
    request = urllib.request.Request(url, headers={"User-Agent": "Batman-Theme-asset-check/1.0"})
    maximum_bytes = int(spec["maximum_bytes"])
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            data = response.read(maximum_bytes + 1)
            status = getattr(response, "status", response.getcode())
            content_type = response.headers.get_content_type()
    except Exception as error:
        check(f"{name} live URL is reachable", False, repr(error))
        return
    check(f"{name} live URL returns HTTP 200", status == 200, f"status={status}")
    check(f"{name} live URL has the expected content type", content_type == spec["content_type"], f"content-type={content_type}")
    check(f"{name} live response is non-empty and within its size limit", 0 < len(data) <= maximum_bytes, f"{len(data)} bytes")
    magic = bytes(spec["magic"])
    has_signature = data.startswith(magic) or (name.endswith(".svg") and magic in data[:1024])
    check(f"{name} live response has the expected file signature", has_signature, f"prefix={data[:12].hex()}")
    if name.endswith(".webp"):
        dimensions = webp_dimensions(data)
        check(f"{name} live response is a valid static WebP", dimensions is not None and not is_animated_webp(data), f"{dimensions[0]}x{dimensions[1]}" if dimensions else "unreadable")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--live", action="store_true", help="also fetch the exact production URLs")
    args = parser.parse_args()

    plugin = open("src/dat-theme-batman.js", encoding="utf-8").read()
    for name, spec in ASSETS.items():
        path = os.path.join("assets", name)
        check(f"plugin references the published {name} URL", str(spec["url"]) in plugin)
        tracked = subprocess.run(
            ["git", "ls-files", "--error-unmatch", path],
            capture_output=True,
            text=True,
            encoding="utf-8",
        ).returncode == 0
        check(f"{path} is tracked by git", tracked)
        data = validate_local(path, spec)
        if args.live and data is not None:
            validate_live(name, str(spec["url"]), data)
    if args.live:
        for name, spec in REMOTE_ASSETS.items():
            check(f"plugin references the hosted {name} URL", str(spec["url"]) in plugin)
            validate_remote_only(name, spec)

    failed = [name for name, passed, _ in results if not passed]
    print(f"\n{len(results) - len(failed)}/{len(results)} checks passed")
    if failed:
        print("FAILED: " + "; ".join(failed))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
