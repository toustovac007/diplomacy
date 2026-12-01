# Experimental map sources and attribution

This directory is an offline development bundle. It is not served by Django,
registered in the production map catalog, or included in backend Docker images.

The original variant files are retained unchanged under each map's `upstream/`.
`upstream-engine-install.php` retains the source used to interpret coast/border
semantics. Each map includes `AGPL-3.0.txt` and a SHA-256 manifest in `board.json`.
These upstream materials are distributed under AGPL-3.0-or-later as stated in
their original notices. The generated JSON and SVG maps are derived from them;
original map credits and notices remain included.

| Variant | Original designer | Adaptation | Source |
| --- | --- | --- | --- |
| Ancient Mediterranean | Don Hessong | Oliver Auth | kestasjk/webDiplomacy |
| Cold War | See original variant files | Firehawk & Safari | kestasjk/webDiplomacy |
| Fall of the American Empire IV | Vincent Mous | Carey Jensen / Oliver Auth | kestasjk/webDiplomacy |
| Known World 901 | David E. Cohen | Kaner406 & Oliver Auth | Sleepcap/vDiplomacy |
| Modern Diplomacy II | Vincent Mous | Carey Jensen / Oliver Auth | kestasjk/webDiplomacy |

Pinned source repositories:

- <https://github.com/kestasjk/webDiplomacy/tree/25fdcc7068510cef7e0a1ed4f3c9baaf9c86ba58>
- <https://github.com/Sleepcap/vDiplomacy/tree/72c81f0dd73bedccc11f13a750dfcc62f580549a>

`board.json` is the authoritative geography/initial-state data. Normalization
collapses coast-child records into explicit coast locations, combines duplicate
border permissions, and decodes installer SQL escaping in territory names.
The sixteen isolated Known World color-legend cells are retained as artwork
decorations rather than playable territories. Original source IDs are preserved.
Neutral standing armies have owner `null` and do not become a sixteenth player.

`initial.svg` is a generated, self-contained view of the initial state, with
original background/labels, traced land outlines and A/F unit markers. It is a
static preview, not a replacement for the application's interactive GameMap.
`index.html` displays all five previews locally without a server or API calls.

To validate: from `backend`, run
`python -m unittest apps.maps.experimental.test_variants apps.maps.test_definitions`.
To regenerate artwork, use `python -m apps.maps.experimental.render` with Pillow
available in the development Python environment. No PHP source is executed.
