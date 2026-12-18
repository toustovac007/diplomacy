"""Generate the playable SVGs from the pinned province-boundary references.

Run from backend with Pillow: python -m apps.maps.prepare_variant_assets
"""
import json
from array import array
from collections import defaultdict
from html import escape
from math import cos, radians, sin
from pathlib import Path
from textwrap import wrap

from .definitions.catalog import DATA_ROOT, MAP_CHOICES, map_document
from .experimental.loader import variant_directory
from .variant_geometry import join_raster_gaps, province_paths


SEA = "#c5dfea"
LAND = "#f8ebd7"
NEUTRAL_CENTER = "#e6dfb3"
# Start with hues from the standard board and add colors for larger variants.
POWER_COLORS = (
    "#4169e1", "#a8665b", "#287a49", "#7d45ac", "#987c63", "#606e8c", "#8d7a11",
    "#25747d", "#ac426d", "#a55f2a", "#5a7130", "#98494b", "#445997", "#80603d", "#3f6e5f",
)
COLD_WAR_POWER_COLORS = {"NATO": POWER_COLORS[0], "USSR": POWER_COLORS[1]}
ARTWORK_SCALE = {
    "ancient_mediterranean": 1.65,
    "cold_war": 1.85,
    "empire4": 2.15,
    "known_world_901": 2.25,
    "modern2": 1.95,
}


def soften(color):
    channels = bytes.fromhex(color[1:])
    paper = bytes.fromhex("f7efcf")
    return "#" + "".join(f"{round(c * .36 + base * .64):02x}" for c, base in zip(channels, paper))


def label_pixels(image, provinces, positions, impassable_color=None):
    """Use province sample points to identify regions in the offline reference."""
    from PIL import Image, ImageChops, ImageDraw, ImageFilter

    width, height = image.size
    colors = {image.getpixel(tuple(positions[code][:2])) for code, _, terrain, *_ in provinces if terrain == "sea"}
    used_colors = {color for _, color in image.getcolors(width * height)}
    water = Image.new("L", image.size)
    read_pixels = getattr(image, "get_flattened_data", image.getdata)
    water.putdata([255 if rgb in colors else 0 for rgb in read_pixels()])
    traced = image.copy()
    # Close one-pixel gaps in hand-drawn sea boundaries before seeding waters.
    traced.paste((0, 0, 0), mask=ImageChops.subtract(water, water.filter(ImageFilter.MinFilter(3))))
    for index, (code, _, terrain, *_) in enumerate(provinces):
        if terrain == "sea":
            marker = (254, 253, index % 256)
            if marker in used_colors:
                raise ValueError(f"{code}: tracing color already used")
            ImageDraw.floodfill(traced, tuple(positions[code][:2]), marker)

    samples = defaultdict(list)
    for index, (code, *_) in enumerate(provinces, 1):
        samples[traced.getpixel(tuple(positions[code][:2]))].append(index)

    ordinary = {color: ids[0] for color, ids in samples.items() if len(ids) == 1}
    if impassable_color is not None:
        ordinary[impassable_color] = len(provinces) + 1
    shared = {color: ids for color, ids in samples.items() if len(ids) > 1}
    # The Modern II reference leaves the Lyon/Ligurian line open. Divide the
    # shared water at the perpendicular bisector of its two official anchors.
    if shared:
        if len(shared) != 1 or {
            provinces[index - 1][0] for ids in shared.values() for index in ids
        } != {"GULF_OF_LYON", "LIGURIAN_SEA"}:
            raise ValueError("Unexpected shared province geometry")
    anchors = {index: positions[row[0]][:2] for index, row in enumerate(provinces, 1)}
    labels = array("H")
    read_traced = getattr(traced, "get_flattened_data", traced.getdata)
    for offset, color in enumerate(read_traced()):
        if color in shared:
            x, y = offset % width, offset // width
            labels.append(min(shared[color], key=lambda index: (x - anchors[index][0]) ** 2 + (y - anchors[index][1]) ** 2))
        else:
            labels.append(ordinary.get(color, 0))
    return labels


def remove_printed_legends(key, image):
    """Cover the fixed title boxes on the pinned reference artwork."""
    from PIL import ImageDraw

    drawing = ImageDraw.Draw(image)
    if key == "ancient_mediterranean":
        drawing.rectangle((18, 729, 230, 822), fill=image.getpixel((16, 728)))
    if key == "cold_war":
        drawing.rectangle((1, 1, 207, 48), fill=image.getpixel((215, 50)))
    if key == "empire4":
        left, top, right, bottom = 1079, 13, 1385, 84
        land = image.getpixel((left - 3, top))
        sea = image.getpixel((right + 5, top))
        # The credit box interrupts Greenland's coast. Join the visible ends
        # of that coast through the space previously hidden under the box.
        top_shore = max(x for x in range(left - 5, left + 55) if image.getpixel((x, top - 1)) == land)
        bottom_shore = max(x for x in range(left, left + 70) if image.getpixel((x, bottom + 1)) == land)
        drawing.rectangle((left, top, right, bottom), fill=sea)
        drawing.polygon(((left, top), (top_shore, top), (bottom_shore, bottom), (left, bottom)), fill=land)
        drawing.line(((top_shore + 1, top), (bottom_shore + 1, bottom)), fill=(0, 0, 0))


def cold_war_lake_pixels(image):
    """Keep the original Great Lakes through border cleanup, including Lake Ontario."""
    from PIL import ImageDraw

    reference = image.copy()
    marker = (254, 254, 254)
    for seed in ((277, 399), (266, 409), (275, 419)):
        ImageDraw.floodfill(reference, seed, marker)
    pixels = getattr(reference, "get_flattened_data", reference.getdata)
    return (offset for offset, pixel in enumerate(pixels()) if pixel == marker)


def open_malacca_strait(labels, width, provinces, lakes):
    """Keep the two playable seas connected after the reference borders expand."""
    regions = {row[0]: index for index, row in enumerate(provinces, 1)}
    # Reference pixels. Trim the peninsula, leaving the Indonesian islands intact.
    # Assign the trapped water at the southern end to the bay as well.
    for y in range(218, 270):
        shore = 1174 - max(0, y - 236) // 4
        sea = regions["SOUTH_CHINA_SEA" if y < 242 else "BAY_OF_BENGAL"]
        for x in range(shore, 1190):
            offset = y * width + x
            if labels[offset] in (regions["SOUTH_EAST_ASIA"], lakes):
                labels[offset] = sea


def known_world_red_sea(labels, width, provinces):
    """Keep Alexandria on both seas and separate Al-Qatta'i from Mecca."""
    regions = {row[0]: index for index, row in enumerate(provinces, 1)}
    alexandria = regions["ALEXANDRIA"]
    # The narrow spur in the reference splits Alexandria into two polygons.
    # Keep a continuous land bridge between the two distinct seas.
    for y in range(977, 1008):
        for x in range(888, 901):
            if labels[y * width + x] == regions["EGYPTIAN_SEA"]:
                labels[y * width + x] = alexandria

    # Widen the western arm of the gulf in reference pixels, tapering back
    # into the existing shoreline before the two arms join.
    for y in range(1017, 1044):
        west = 896 + max((1026 - y) // 2, 0, y - 1028)
        east = 905 + (y - 1017) * 14 // 26
        for x in range(west, east):
            labels[y * width + x] = regions["NORTH_RED_SEA"]


def province_label(code, name, terrain, label, positions, labels, size, occupied):
    """Place a readable vector label beside the piece's anchor."""
    width, height = size
    x, y = positions[code][:2]
    lines = wrap(name, width=19, break_long_words=False, break_on_hyphens=False)
    font = 15 if terrain == "sea" else 13
    candidates = ((x, y + 18), (x, y - 18 - 12 * (len(lines) - 1)),
                  (x - 30, y), (x + 30, y), (x, y + 29), (x, y - 30))
    for font, text in ((font, lines), (10, lines), (10, [code.replace("_", " ")])):
        box_width = max(map(len, text)) * font * .57
        line_height = font + 1
        for cx, cy in candidates:
            left, right = round(cx - box_width / 2), round(cx + box_width / 2)
            top, bottom = cy - font, cy + (len(text) - 1) * line_height + 2
            box = (left, top, right, bottom)
            if not (0 <= left < right < width and 0 <= top < bottom < height):
                continue
            if any(labels[py * width + px] != label for px in (left, cx, right) for py in (top, cy, bottom)):
                continue
            if any(left < r + 2 and right > l - 2 and top < b + 2 and bottom > t - 2 for l, t, r, b in occupied):
                continue
            occupied.append(box)
            break
        else:
            continue
        break
    else:
        text = ["".join(word[0] for word in name.split()) if " " in name else name[:5]]
        cx, cy = min(max(x, 15), width - 15), min(y + 17, height - 3)
        line_height = 11
    spans = "".join(f'<tspan x="{cx}" dy="{line_height if index else 0}">{escape(line)}</tspan>'
                    for index, line in enumerate(text))
    water_style = ' fill="#2b5266" font-style="italic"' if terrain == "sea" else ""
    return f'<text x="{cx}" y="{cy}" font-size="{font}"{water_style}>{spans}</text>'


def atlas_decorations(labels, width, height):
    """Populate only the paper in the two cut-out corners of Known World."""
    compass_x, compass_y = width - 179, 187
    title_x, title_y = 140, height - 79
    for left, top, right, bottom in (
        (compass_x - 120, compass_y - 120, compass_x + 120, compass_y + 120),
        (title_x - 120, title_y - 36, title_x + 120, title_y + 15),
    ):
        if any(any(labels[y * width + left:y * width + right]) for y in range(top, bottom)):
            raise ValueError("Atlas decoration intersects a playable region")

    ink, bronze = "#4d2d1f", "#9d6633"
    lines = [
        '<g data-map-decoration="known-world" aria-hidden="true" pointer-events="none">',
        f'<g data-compass-rose="" transform="translate({compass_x} {compass_y})">',
        f'<circle r="116" fill="#fffdf5" stroke="{ink}" stroke-width="2.5"/>',
        f'<circle r="110" fill="none" stroke="#c28a4b" stroke-width="4"/>',
        f'<circle r="101" fill="none" stroke="{bronze}" stroke-width="1"/>',
        f'<circle r="71" fill="none" stroke="{bronze}" opacity=".55"/>',
    ]
    for angle in range(0, 360, 10):
        tick = 7 if angle % 30 == 0 else 3
        lines.append(f'<path d="M0 -100v{tick}" transform="rotate({angle})" stroke="{bronze}"/>')
    for angle in range(0, 360, 45):
        if angle % 90:
            lines.append(f'<path d="M0 -54 8 0 0 9 -8 0Z" fill="#d4ae77" stroke="{bronze}" transform="rotate({angle})"/>')
        else:
            lines.append(f'<g transform="rotate({angle})"><path d="M0 -74 -13 0 0 14Z" fill="#b46c37"/>'
                         f'<path d="M0 -74 13 0 0 14Z" fill="{ink}"/></g>')
    lines.append(f'<circle r="5" fill="#fffdf5" stroke="{ink}" stroke-width="2"/>')
    for index, direction in enumerate("NESW"):
        angle = radians(index * 90)
        x, y = round(86 * sin(angle)), round(-86 * cos(angle))
        lines.append(f'<text x="{x}" y="{y + 6}" text-anchor="middle" fill="{ink}" '
                     f'font-family="Georgia, serif" font-weight="bold" font-size="16">{direction}</text>')
    lines += [
        '</g>',
        f'<g data-map-wordmark="" transform="translate({title_x} {title_y})">',
        f'<text fill="{ink}" text-anchor="middle" font-family="Georgia, serif" font-weight="bold" '
        'font-size="29" letter-spacing="2.3">DIPLOMACY</text>',
        f'<path d="M-110 -28H-8m16 0H110M-110 12H-8m16 0H110" fill="none" stroke="{bronze}" stroke-width="1.5"/>',
        f'<path d="M0 -32l5 4-5 4-5-4zM0 8l5 4-5 4-5-4z" fill="{bronze}"/>',
        '</g>',
        '</g>',
    ]
    return lines


def write_svg(key, document, destination, source):
    from PIL import Image

    board, geometry = document["map"], document["geometry"]
    provinces, positions = board["provinces"], geometry["positions"]
    with Image.open(source / "resources/map.png") as original:
        image = original.convert("RGB")
    width, height = image.size
    if [width, height] != geometry["map_size"]:
        raise ValueError(f"{key}: reference size differs from the board")
    remove_printed_legends(key, image)
    impassable_color = (170, 170, 170) if key == "modern2" else None
    labels = label_pixels(image, provinces, positions, impassable_color)
    lake_pixels = cold_war_lake_pixels(image) if key == "cold_war" else ()
    lakes = join_raster_gaps(labels, width, height, lake_pixels=lake_pixels)
    if key == "cold_war":
        open_malacca_strait(labels, width, provinces, lakes)
    elif key == "known_world_901":
        known_world_red_sea(labels, width, provinces)
    paths, borders = province_paths(labels, width, height)
    if not set(range(1, len(provinces) + 1)).issubset(paths):
        raise ValueError(f"{key}: incomplete province geometry")

    scale = ARTWORK_SCALE[key]
    colors = COLD_WAR_POWER_COLORS if key == "cold_war" else {
        code: color for (code, _), color in zip(board["countries"], POWER_COLORS, strict=False)
    }
    if len(colors) != len(board["countries"]):
        raise ValueError(f"{key}: insufficient distinct power colors")
    lines = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width * scale:g} {height * scale:g}">',
        f'<title>{escape(board["name"])}</title>',
        '<metadata>',
        '<desc>' + escape(json.dumps(document["provenance"])) + '</desc>',
        '<PROVINCE_DATA>',
    ]
    for location, (x, y, *_) in positions.items():
        lines.append(f'<PROVINCE name="{escape(location)}"><UNIT x="{x * scale:g}" y="{y * scale:g}"/></PROVINCE>')
    lines += ['</PROVINCE_DATA>', '<POWER_COLORS>']
    for code, color in colors.items():
        lines.append(f'<POWER code="{escape(code)}" color="{color}" supply="{soften(color)}"/>')
    hatch_id = f"{key}-outside-playable-area"
    lines += ['</POWER_COLORS>', '</metadata>',
              '<defs>',
              f'<pattern id="{hatch_id}" width="12" height="12" patternUnits="userSpaceOnUse">',
              f'<rect width="12" height="12" fill="{NEUTRAL_CENTER}"/>',
              '<path d="M-1 1L1 -1M0 12L12 0M11 13L13 11" fill="none" stroke="#95844e" stroke-opacity=".3"/>',
              '</pattern>', '</defs>',
              f'<g transform="scale({scale})">',
              f'<rect data-map-parchment="" width="{width}" height="{height}" '
              f'fill="url(#{hatch_id})" aria-hidden="true" pointer-events="none"/>']
    for region, d in paths.items():
        if region > len(provinces):
            fill = SEA if region == lakes else "#49443e"
            lines.append(f'<path d="{d}" fill="{fill}" fill-rule="evenodd" pointer-events="none"/>')
    lines.append('<g id="ProvinceLayer" fill-rule="evenodd">')
    water_regions = {i for i, row in enumerate(provinces, 1) if row[2] == "sea"} | {lakes}
    for index, (code, name, terrain, center, _) in enumerate(provinces, 1):
        owner = geometry["initial_control"].get(code)
        if terrain == "sea":
            fill = SEA
        elif center:
            fill = soften(colors[owner]) if owner in colors else NEUTRAL_CENTER
        else:
            fill = LAND
        lines.append(f'<path id="_{code.lower()}" data-province="{escape(code)}" data-terrain="{terrain}" '
                     f'data-center="{str(center).lower()}" d="{paths[index]}" fill="{fill}"><title>{escape(name)}</title></path>')

    lines += ['</g>', '<g id="BorderLayer" fill="none" stroke="#181411" stroke-linecap="round" '
              'stroke-linejoin="round" pointer-events="none">']
    sea_lines, land_lines, rim = [], [], []
    for (first, second), d in borders.items():
        if not first:
            rim.append(d)
        elif first in water_regions and second in water_regions:
            sea_lines.append(d)
        else:
            land_lines.append(d)
    for paths_of_kind, stroke_width, kind in ((sea_lines, 1.65, "sea"), (land_lines, 2.3, "land"), (rim, 2.6, "rim")):
        if paths_of_kind:
            lines.append(f'<path data-border="{kind}" stroke-width="{stroke_width}" d="' + "".join(paths_of_kind) + '"/>')

    if key == "ancient_mediterranean":
        # The Nile is navigable along the western edge of Thebes. Reuse the
        # actual boundaries so the banks stay aligned with province highlights.
        regions = {row[0]: i for i, row in enumerate(provinces, 1)}
        nile = "".join(borders[tuple(sorted((regions["THEBES"], regions[bank])))]
                       for bank in ("ALEXANDRIA", "MEMPHIS", "BAYUDA"))
        lines += [
            '<g data-river="nile" pointer-events="none">',
            f'<path d="{nile}" stroke="#225977" stroke-width="5.6"/>',
            f'<path d="{nile}" stroke="#65c6ea" stroke-width="3.5"/>',
            '<path d="M1045 614Q1040 606 1038 603T1029 590 M1045 614Q1048 602 1043 597L1042 587 '
            'M1046 605Q1054 598 1056 592" stroke="#2888b6" stroke-width="2.2"/>',
            '</g>',
        ]
    lines += ['</g>', '<g id="SupplyCenterLayer" pointer-events="none">']
    for region, (code, _, _, center, _) in enumerate(provinces, 1):
        if not center:
            continue
        x, y = positions[code][:2]
        offsets = ((0, -16), (0, 16), (-16, 0), (16, 0), (0, 0))
        dx, dy = next(((dx, dy) for dx, dy in offsets
                       if 0 <= x + dx < width and 0 <= y + dy < height
                       and labels[(y + dy) * width + x + dx] == region), (0, 0))
        lines.append(f'<g data-center-marker="{escape(code)}" transform="translate({x + dx} {y + dy})">'
                     '<circle r="2.7" fill="#14110f"/><circle r="4.75" fill="none" stroke="#14110f" stroke-width="1"/></g>')
    lines += ['</g>', '<g id="BriefLabelLayer" pointer-events="none" text-anchor="middle" '
              'font-family="Arial, sans-serif" font-weight="600" fill="#243541" stroke="#f7efcf" '
              'stroke-opacity=".8" stroke-width="1.5" stroke-linejoin="round" paint-order="stroke">']
    occupied = []
    for index, (code, name, terrain, _, _) in enumerate(provinces, 1):
        lines.append(province_label(code, name, terrain, index, positions, labels, image.size, occupied))
    lines.append('</g>')
    if key == "known_world_901":
        lines.extend(atlas_decorations(labels, width, height))
    lines += ['</g>', '</svg>']
    destination.write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")


def prepare(key):
    document = map_document(key)
    board, geometry = document["map"], document["geometry"]
    source = variant_directory(key) / "upstream"
    output = Path(__file__).resolve().parents[3] / "frontend/public/maps/variants"
    output.mkdir(parents=True, exist_ok=True)
    write_svg(key, document, output / f"{key}.svg", source)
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
    print(key, len(board["provinces"]), "interactive provinces")


if __name__ == "__main__":
    for key, _ in MAP_CHOICES:
        if key != "standard":
            prepare(key)
