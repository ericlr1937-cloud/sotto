from pathlib import Path
import subprocess
import sys
from xml.etree import ElementTree as ET


def build_icon(brand_path: Path, stage: Path, destination: Path) -> None:
    svg_namespace = "http://www.w3.org/2000/svg"
    ET.register_namespace("", svg_namespace)
    brand = ET.parse(brand_path).getroot()
    mark = "".join(ET.tostring(path, encoding="unicode") for path in brand.findall(f"{{{svg_namespace}}}path"))
    if not mark:
        raise ValueError(f"No paths found in the Sotto brand mark: {brand_path}")

    # Use the original glyph on a native-sized, neutral tile.
    vector = stage / "Sotto-icon.svg"
    vector.write_text(f"""<svg xmlns="{svg_namespace}" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="tile" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop stop-color="#38383b"/>
      <stop offset="100%" stop-color="#171719"/>
    </linearGradient>
  </defs>
  <rect x="100" y="100" width="824" height="824" rx="184" fill="url(#tile)"
        stroke="#525257" stroke-width="3"/>
  <svg x="206" y="206" width="612" height="612" viewBox="{brand.attrib['viewBox']}" fill="#faf9f6">
    {mark}
  </svg>
</svg>
""", encoding="utf-8")

    raster = stage / "Sotto-icon.png"
    subprocess.run(["/usr/bin/sips", "-s", "format", "png", vector, "--out", raster],
                   stdout=subprocess.DEVNULL, check=True)
    iconset = stage / "Sotto.iconset"
    iconset.mkdir()
    for points in (16, 32, 128, 256, 512):
        for scale, suffix in ((1, ""), (2, "@2x")):
            pixels = str(points * scale)
            image = iconset / f"icon_{points}x{points}{suffix}.png"
            subprocess.run(["/usr/bin/sips", "-z", pixels, pixels, raster, "--out", image],
                           stdout=subprocess.DEVNULL, check=True)
    subprocess.run(["/usr/bin/iconutil", "-c", "icns", "-o", destination, iconset], check=True)


if __name__ == "__main__":
    build_icon(*(Path(value) for value in sys.argv[1:]))
