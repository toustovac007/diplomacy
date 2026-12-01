"""Build self-contained, initial-state SVG previews from original map artwork.

Pillow is a development-only dependency for reading the source PNG pixels.
Land outlines are traced exactly as merged pixel runs; names/water retain the
original artwork. No geography is inferred from the image: board.json is authoritative.
Run with a Python environment containing Pillow from backend:
    python -m apps.maps.experimental.render
"""
import base64
from collections import defaultdict
from html import escape
import json

from apps.maps.definitions.prototypes import PROFILES
from .loader import load_variant, variant_directory, variant_document, verify_bundle


def pixel_regions(image, color_to_region):
    """Merge consecutive equal runs vertically, preserving disconnected islands."""
    width, height = image.size
    read_pixels = getattr(image, "get_flattened_data", image.getdata)
    pixels = iter(read_pixels())
    rectangles, active = defaultdict(list), {}
    for y in range(height):
        runs, start, previous = set(), 0, None
        for x in range(width + 1):
            region = color_to_region.get(next(pixels)) if x < width else None
            if region != previous:
                if previous is not None:
                    runs.add((previous, start, x - start))
                start, previous = x, region
        next_active = {}
        for key in runs:
            top, count = active.get(key, (y, 0))
            next_active[key] = (top, count + 1)
        for (region, x, run_width), (top, count) in active.items():
            if (region, x, run_width) not in runs:
                rectangles[region].append((x, top, run_width, count))
        active = next_active
    for (region, x, run_width), (top, count) in active.items():
        rectangles[region].append((x, top, run_width, count))
    return rectangles


def png_uri(path):
    return "data:image/png;base64," + base64.b64encode(path.read_bytes()).decode("ascii")


def color(rgb):
    return "#" + "".join(f"{channel:02x}" for channel in rgb)


def render_variant(key):
    from PIL import Image

    verify_bundle(key)
    board, document, directory = load_variant(key), variant_document(key), variant_directory(key)
    geometry = document["geometry"]
    base_file, names_file = (directory / "upstream/resources" / name for name in ("map.png", "mapNames.png"))
    with Image.open(base_file) as original:
        image = original.convert("RGB")
    width, height = image.size
    if [width, height] != geometry["map_size"]:
        raise ValueError("Artwork dimensions do not match the map.")
    colors, positions = geometry["country_colors"], geometry["positions"]
    regions = {code: (name, geometry["initial_control"][code], positions[code])
               for code, name, terrain, _, _ in board.provinces if terrain != "sea"}
    for index, decoration in enumerate(geometry.get("decorations", [])):
        regions[f"legend-{index}"] = (decoration["name"], decoration["country"], decoration["position"])
    sampled = {image.getpixel(tuple(position[:2])): code for code, (_, _, position) in regions.items()}
    if len(sampled) != len(regions):
        raise ValueError("Source artwork does not identify each land/legend region uniquely.")
    for code, _, terrain, _, _ in board.provinces:
        if terrain == "sea" and image.getpixel(tuple(positions[code][:2])) in sampled:
            raise ValueError("A source sea color would be recolored as land.")
    rectangles = pixel_regions(image, sampled)
    if set(rectangles) != set(regions):
        raise ValueError("A province is missing from the source artwork.")
    # Invert the label image in a luminance mask, preserving its original alpha.
    # Upstream label files sometimes have an opaque white background.
    lines = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">',
        f'<title>{escape(board.name)} – initial setup, offline prototype</title>',
        '<metadata>' + escape(json.dumps(dict(source=document["provenance"]["repository"],
            revision=document["provenance"]["revision"], license="AGPL-3.0-or-later"))) + '</metadata>',
        '<defs><filter id="invert-labels" color-interpolation-filters="sRGB">'
        '<feColorMatrix type="matrix" values="-1 0 0 0 1 0 -1 0 0 1 0 0 -1 0 1 0 0 0 1 0"/>'
        '</filter>',
        f'<mask id="names" maskUnits="userSpaceOnUse" x="0" y="0" width="{width}" height="{height}">',
        f'<image width="{width}" height="{height}" href="{png_uri(names_file)}" filter="url(#invert-labels)"/>',
        '</mask></defs>',
        f'<image width="{width}" height="{height}" href="{png_uri(base_file)}"/>', '<g id="land-regions">']
    for code, (name, owner, _) in regions.items():
        path = "".join(f"M{x},{y}h{w}v{h}h{-w}z" for x, y, w, h in sorted(rectangles[code]))
        attribute = f' data-province="{escape(code)}"' if not code.startswith("legend-") else ''
        lines.append(f'<path id="region-{escape(code)}"{attribute} fill="{color(colors[owner or "neutral"])}" '
                     f'd="{path}"><title>{escape(name)}</title></path>')
    lines += ['</g>', f'<rect width="{width}" height="{height}" fill="#000" mask="url(#names)"/>',
              '<g id="initial-units" font-family="sans-serif" font-size="10" font-weight="bold" text-anchor="middle">']
    for country, kind, province, coast in board.starting_units:
        location = f"{province}/{coast}" if coast else province
        x, y = positions[location][:2]
        fill = color(colors[country or "neutral"])
        lines.append(f'<g data-unit="{kind}" data-country="{country or "neutral"}" data-province="{province}">'
            f'<circle cx="{x}" cy="{y}" r="10" fill="{fill}" stroke="#111" stroke-width="2"/>'
            f'<text x="{x}" y="{y + 3.5}" fill="#111">{"A" if kind == "army" else "F"}</text></g>')
    lines += ['</g>', '</svg>']
    output = directory / "initial.svg"
    output.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return output


def render_gallery():
    cards = []
    for profile in PROFILES:
        board = load_variant(profile.key)
        neutral = f", {len(board.neutral_centers)} neutrálních armád" if board.neutral_centers else ""
        cards.append(f'<section><h2>{escape(profile.name)}</h2>'
            f'<p>{profile.players} hráčů · {len(board.provinces)} provincií · '
            f'{len(board.supply_centers)} center · sólo od {board.rules.solo_centers} center{neutral}</p>'
            f'<a href="data/{profile.key}/initial.svg">'
            f'<img src="data/{profile.key}/initial.svg" alt="{escape(profile.name)}" loading="lazy"></a>'
            '<p class="hint">Kliknutím otevřeš samostatné SVG v plné velikosti.</p></section>')
    html = '''<!doctype html>
<html lang="cs"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Diplomacie – lokální náhledy map</title>
<style>
body{margin:0;background:#e8e1d5;color:#202b35;font:16px/1.5 system-ui,sans-serif}
main{max-width:1180px;margin:auto;padding:28px}h1,h2{font-family:Georgia,serif}
section{margin:28px 0;padding:24px;background:#fffaf0;border:1px solid #c9b894;border-radius:8px}
img{display:block;width:100%;height:auto;border:1px solid #283442}a{color:#763442}
.hint{font-size:.85rem;color:#59616a}h2{margin-top:0}
</style><main><h1>Mapové varianty</h1>
<p>Samostatné náhledy počátečního stavu. Armády jsou označené A, flotily F.
Tento soubor je lokální přehled; varianty nejsou dostupné ve veřejné aplikaci.</p>
''' + "\n".join(cards) + '''
<p class="hint">Původní mapy: Don Hessong, Vincent Mous a David E. Cohen;
adaptace webDiplomacy/vDiplomacy: Oliver Auth, Carey Jensen, Firehawk, Safari a Kaner406.
Podrobné zdroje, licence a revize jsou přiložené u každé mapy.</p></main></html>
'''
    output = variant_directory(PROFILES[0].key).parents[1] / "index.html"
    output.write_text(html, encoding="utf-8")
    return output


if __name__ == "__main__":
    for profile in PROFILES:
        output = render_variant(profile.key)
        print(f"{profile.key}: {output.stat().st_size} bytes")
    print(render_gallery())
