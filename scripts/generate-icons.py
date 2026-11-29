#!/usr/bin/env python3
"""Renders every icon and splash image (web, iOS) from one vector mark.

Requires `rsvg-convert` (librsvg: `brew install librsvg`). On macOS, `sips`
is also used to strip the alpha channel from the iOS App Store icon.
Run from the repo root after changing the design:

    python3 scripts/generate-icons.py
"""
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

BG = "#17171a"
LIGHT_BG = "#f6f5f1"
DARK_BG = "#121214"

# The mark, in a 100x100 box: a word between RSVP guide lines, with the
# highlighted pivot letter sitting on the center notch.
MARK = """
  <g stroke="#4a4a54" stroke-width="2.2" stroke-linecap="round">
    <path d="M12 28H88M12 72H88M50 28v6.5M50 65.5V72"/>
  </g>
  <rect x="27" y="44.5" width="16.5" height="11" rx="5.5" fill="#e9e9ee"/>
  <rect x="45.5" y="44.5" width="9" height="11" rx="3" fill="#ff4d6d"/>
  <rect x="56.5" y="44.5" width="25.5" height="11" rx="5.5" fill="#e9e9ee"/>
"""


def mark(size: float, scale: float, cx: float, cy: float) -> str:
    """The mark drawn `scale` x `size` wide (in its 100-unit box), centered at cx, cy."""
    s = size * scale / 100
    return f'<g transform="translate({cx} {cy}) scale({s}) translate(-50 -50)">{MARK}</g>'


def svg(w: float, h: float, body: str) -> str:
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{body}</svg>'


def full_bleed(size: int, scale: float = 1.0) -> str:
    return svg(size, size, f'<rect width="{size}" height="{size}" fill="{BG}"/>' + mark(size, scale, size / 2, size / 2))


def rounded(size: int) -> str:
    return svg(size, size, f'<rect width="{size}" height="{size}" rx="{size * 0.22}" fill="{BG}"/>' + mark(size, 1.0, size / 2, size / 2))


def splash(bg: str, w: int, h: int) -> str:
    icon = round(min(w, h) * 0.28)
    x, y = (w - icon) / 2, (h - icon) / 2
    return svg(
        w,
        h,
        f'<rect width="{w}" height="{h}" fill="{bg}"/>'
        f'<rect x="{x}" y="{y}" width="{icon}" height="{icon}" rx="{icon * 0.22}" fill="{BG}"/>'
        + mark(icon, 1.0, w / 2, h / 2),
    )


def outputs() -> dict:
    out = {
        # Web app
        "public/icons/icon-192.png": rounded(192),
        "public/icons/icon-512.png": rounded(512),
        "public/icons/icon-maskable-512.png": full_bleed(512, 0.62),
        "public/icons/apple-touch-icon.png": full_bleed(180),
        # iOS
        "ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png": full_bleed(1024),
        "ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732.png": splash(LIGHT_BG, 2732, 2732),
        "ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732-dark.png": splash(DARK_BG, 2732, 2732),
    }
    return out


def render(path: str, source: str) -> None:
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["rsvg-convert", "-o", path], input=source.encode(), check=True)


def strip_alpha(path: str) -> None:
    """The App Store rejects app icons that have an alpha channel."""
    if not shutil.which("sips"):
        print("  (sips not found; leaving alpha channel in", path, ")")
        return
    with tempfile.TemporaryDirectory() as tmp:
        jpg = f"{tmp}/icon.jpg"
        subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "100", path, "--out", jpg], check=True, capture_output=True)
        subprocess.run(["sips", "-s", "format", "png", jpg, "--out", path], check=True, capture_output=True)


def ios_splash_contents() -> None:
    images = []
    for scale in ("1x", "2x", "3x"):
        images.append({"idiom": "universal", "filename": "splash-2732x2732.png", "scale": scale})
        images.append({
            "idiom": "universal",
            "filename": "splash-2732x2732-dark.png",
            "scale": scale,
            "appearances": [{"appearance": "luminosity", "value": "dark"}],
        })
    folder = Path("ios/App/App/Assets.xcassets/Splash.imageset")
    for old in folder.glob("splash-2732x2732-[12].png"):
        old.unlink()
    (folder / "Contents.json").write_text(json.dumps({"images": images, "info": {"author": "xcode", "version": 1}}, indent=2) + "\n")


def main() -> None:
    Path("assets").mkdir(exist_ok=True)
    Path("assets/logo.svg").write_text(rounded(1024) + "\n")
    Path("public/favicon.svg").write_text(rounded(64) + "\n")
    for path, source in outputs().items():
        render(path, source)
    strip_alpha("ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png")
    ios_splash_contents()
    print(f"rendered {len(outputs())} images")


if __name__ == "__main__":
    main()
