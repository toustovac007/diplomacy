"""Development command: derive production SVG geometry from pinned original artwork.

Run with Pillow installed from backend: python -m apps.maps.prepare_variant_assets
The experimental source bundles remain offline; only derived map assets are published.
"""
import json
from collections import defaultdict
from html import escape
from pathlib import Path

from .definitions.catalog import DATA_ROOT, MAP_CHOICES, map_document
from .experimental.loader import variant_directory
from .experimental.render import pixel_regions, png_uri


def prepare(key):
    from PIL import Image, ImageDraw, ImageChops, ImageFilter

    document = map_document(key)
    board, geometry = document["map"], document["geometry"]
    source = variant_directory(key) / "upstream"
    with Image.open(source / "resources/map.png") as original:
        image = original.convert("RGB")
    width, height = image.size
    # Water shares a palette color; black borders delimit its connected regions.
    # Flood fill only exact source pixels, keeping original geography and borders.
    original_colors = {rgb for _, rgb in image.getcolors(width * height)}
    traced = image.copy()
    water_colors = {image.getpixel(tuple(geometry["positions"][code][:2]))
                    for code, _, terrain, *_rest in board["provinces"] if terrain == "sea"}
    water = Image.new("L", image.size)
    read_pixels = getattr(image, "get_flattened_data", image.getdata)
    water.putdata([255 if rgb in water_colors else 0 for rgb in read_pixels()])
    # One-pixel gaps in hand-drawn borders must not merge neighboring seas.
    inset_water = water.filter(ImageFilter.MinFilter(3))
    traced.paste((0, 0, 0), mask=ImageChops.subtract(water, inset_water))
    for index, (code, _, terrain, *_rest) in enumerate(board["provinces"]):
        if terrain != "sea":
            continue
        sentinel = (254, 253, index % 256)
        if sentinel in original_colors:
            raise ValueError("Tracing sentinel conflicts with source artwork.")
        ImageDraw.floodfill(traced, tuple(geometry["positions"][code][:2]), sentinel)
    samples = defaultdict(list)
    terrain_by_code = {row[0]: row[2] for row in board["provinces"]}
    for code, *_ in board["provinces"]:
        samples[traced.getpixel(tuple(geometry["positions"][code][:2]))].append(code)
    colors = {rgb: codes[0] for rgb, codes in samples.items() if len(codes) == 1}
    # Modern II leaves the Lyon/Ligurian sea border open in the original artwork.
    # Keep both official label targets instead of inventing a geographic boundary.
    label_targets = {code for codes in samples.values() if len(codes) > 1 for code in codes}
    if any(terrain_by_code[code] != "sea" for code in label_targets):
        raise ValueError(f"{key}: ambiguous land geometry.")
    decorations = geometry.get("decorations", [])
    for index, decoration in enumerate(decorations):
        colors[image.getpixel(tuple(decoration["position"][:2]))] = f"legend-{index}"
    rectangles = pixel_regions(traced, colors)
    legend_codes = {f"legend-{index}" for index in range(len(decorations))}
    if set(rectangles) | label_targets != {row[0] for row in board["provinces"]} | legend_codes:
        raise ValueError(f"{key}: incomplete province geometry.")
    lines = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}">',
             f'<title>{escape(board["name"])}</title>',
             '<metadata>' + escape(json.dumps(document["provenance"])) + '</metadata>',
             '<defs><filter id="variant-label-inversion" color-interpolation-filters="sRGB">'
             '<feColorMatrix type="matrix" values="-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0"/>'
             '</filter>',
             f'<mask id="variant-labels" maskUnits="userSpaceOnUse" x="0" y="0" width="{width}" height="{height}">',
             f'<image width="{width}" height="{height}" href="{png_uri(source / "resources/mapNames.png")}" filter="url(#variant-label-inversion)"/>',
             '</mask></defs>',
             f'<image width="{width}" height="{height}" href="{png_uri(source / "resources/map.png")}" pointer-events="none"/>']
    for code, name, terrain, center, _ in board["provinces"]:
        if code in label_targets:
            x, y = geometry["positions"][code][:2]
            lines.append(f'<circle data-province="{escape(code)}" data-terrain="sea" data-hit-target="label" '
                f'cx="{x}" cy="{y}" r="18" fill="#fffcf7" fill-opacity=".35" stroke="#345c76" '
                f'tabindex="0" role="button" aria-label="{escape(name)}"><title>{escape(name)}</title></circle>')
            continue
        path = "".join(f"M{x},{y}h{w}v{h}h{-w}z" for x, y, w, h in sorted(rectangles[code]))
        rgb = image.getpixel(tuple(geometry["positions"][code][:2]))
        fill = "#" + "".join(f"{channel:02x}" for channel in rgb) if terrain == "sea" else "#e8dfc4"
        lines.append(f'<path data-province="{escape(code)}" data-terrain="{terrain}" data-center="{str(center).lower()}" '
                     f'fill="{fill}" d="{path}" tabindex="0" role="button" aria-label="{escape(name)}"><title>{escape(name)}</title></path>')
    for index, decoration in enumerate(decorations):
        path = "".join(f"M{x},{y}h{w}v{h}h{-w}z" for x, y, w, h in sorted(rectangles[f"legend-{index}"]))
        owner = decoration["country"].upper() if decoration["country"] else "neutral"
        rgb = geometry["country_colors"][owner]
        lines.append(f'<path fill="rgb({",".join(str(channel) for channel in rgb)})" d="{path}" pointer-events="none"/>')
    lines += [f'<rect width="{width}" height="{height}" fill="#000" mask="url(#variant-labels)" pointer-events="none"/>', '</svg>']
    output = Path(__file__).resolve().parents[3] / "frontend/public/maps/variants"
    output.mkdir(parents=True, exist_ok=True)
    (output / f"{key}.svg").write_text("\n".join(lines) + "\n", encoding="utf-8")
    (output / f"{key}.json").write_text(json.dumps({"map": board, "geometry": geometry}, ensure_ascii=False), encoding="utf-8")
    rules = (source / "rules.html").read_text(encoding="utf-8")
    (output / f"{key}-rules.html").write_text('<!doctype html><html lang="en"><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1"><style>'
        'body{max-width:70ch;margin:32px auto;padding:0 20px;background:#f8f5ef;color:#202d3b;font:18px/1.6 system-ui}'
        'a{color:#7a2430}</style><h1>' + escape(board["name"]) + '</h1>' + rules
        + '<p>Original webDiplomacy/vDiplomacy variant. Source and authors: '
        + '<a href="https://github.com/toustovac007/diplomacy/tree/master/backend/apps/maps/experimental/data/'
        + key + '/upstream">source bundle</a>. <a href="AGPL-3.0.txt">AGPL-3.0</a>.</p></html>', encoding="utf-8")
    license_text = (variant_directory(key) / "AGPL-3.0.txt").read_text(encoding="utf-8")
    (output / "AGPL-3.0.txt").write_text(license_text, encoding="utf-8")
    (DATA_ROOT / "AGPL-3.0.txt").write_text(license_text, encoding="utf-8")
    print(key, len(board["provinces"]), 'interactive provinces')


if __name__ == "__main__":
    for key, _ in MAP_CHOICES:
        if key != "standard":
            prepare(key)
