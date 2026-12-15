#!/usr/bin/env python3
"""Generate all binary image assets from assets/icon.png.b64.

The repository is text-only (it is pushed through an interface that cannot
transfer binary files), so every PNG is a generated file, listed in
.gitignore. The single source of truth is assets/icon.png.b64, a Base64
encoding of the 1024x1024 master icon. Run this before `npm run build`
and before any Android build:

    pip install pillow
    python3 scripts/generate-assets.py
"""

import base64
import io
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
NAVY = (20, 21, 84)  # #141554, adaptive-icon background / splash background

# Android launcher icon sizes per density: (legacy/round, adaptive foreground)
DENSITIES = {
    "mdpi": (48, 108),
    "hdpi": (72, 162),
    "xhdpi": (96, 216),
    "xxhdpi": (144, 324),
    "xxxhdpi": (192, 432),
}

# Splash screen sizes per drawable variant
SPLASHES = {
    "drawable": (480, 320),
    "drawable-land-mdpi": (480, 320),
    "drawable-land-hdpi": (800, 480),
    "drawable-land-xhdpi": (1280, 720),
    "drawable-land-xxhdpi": (1600, 960),
    "drawable-land-xxxhdpi": (1920, 1280),
    "drawable-port-mdpi": (320, 480),
    "drawable-port-hdpi": (480, 800),
    "drawable-port-xhdpi": (720, 1280),
    "drawable-port-xxhdpi": (960, 1600),
    "drawable-port-xxxhdpi": (1280, 1920),
}


def load_master() -> Image.Image:
    b64 = (ROOT / "assets" / "icon.png.b64").read_text(encoding="ascii")
    data = base64.b64decode("".join(b64.split()))
    img = Image.open(io.BytesIO(data)).convert("RGB")
    if img.size != (1024, 1024):
        raise SystemExit(f"master icon must be 1024x1024, got {img.size}")
    return img


def save(img: Image.Image, rel: str) -> None:
    path = ROOT / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "PNG")
    print(f"  {rel} ({img.width}x{img.height})")


def round_icon(master: Image.Image, size: int) -> Image.Image:
    """Legacy round launcher icon: icon clipped to a circle, transparent corners."""
    icon = master.resize((size, size), Image.LANCZOS).convert("RGBA")
    mask = Image.new("L", (size * 4, size * 4), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size * 4, size * 4), fill=255)
    icon.putalpha(mask.resize((size, size), Image.LANCZOS))
    return icon


def foreground_icon(master: Image.Image, size: int) -> Image.Image:
    """Adaptive-icon foreground: icon at 80% centred on transparency
    (the navy background comes from ic_launcher_background.xml)."""
    inner = round(size * 0.8)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(master.resize((inner, inner), Image.LANCZOS),
                 ((size - inner) // 2, (size - inner) // 2))
    return canvas


def splash(master: Image.Image, width: int, height: int) -> Image.Image:
    """Splash screen: navy background, icon centred at 64% of the short side."""
    canvas = Image.new("RGB", (width, height), NAVY)
    side = round(min(width, height) * 0.64)
    canvas.paste(master.resize((side, side), Image.LANCZOS),
                 ((width - side) // 2, (height - side) // 2))
    return canvas


def main() -> None:
    master = load_master()
    print("Generating image assets from assets/icon.png.b64:")

    # Master copy (gitignored) plus web favicon and README icon
    save(master, "assets/icon.png")
    save(master.resize((512, 512), Image.LANCZOS), "public/icon.png")
    save(master.resize((256, 256), Image.LANCZOS), "docs/icon.png")

    # Android launcher icons
    res = "android/app/src/main/res"
    for density, (legacy, foreground) in DENSITIES.items():
        save(master.resize((legacy, legacy), Image.LANCZOS),
             f"{res}/mipmap-{density}/ic_launcher.png")
        save(round_icon(master, legacy),
             f"{res}/mipmap-{density}/ic_launcher_round.png")
        save(foreground_icon(master, foreground),
             f"{res}/mipmap-{density}/ic_launcher_foreground.png")

    # Splash screens
    for variant, (width, height) in SPLASHES.items():
        save(splash(master, width, height), f"{res}/{variant}/splash.png")

    print("Done.")


if __name__ == "__main__":
    main()
