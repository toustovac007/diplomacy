const SVG_NS = "http://www.w3.org/2000/svg";

export function readMapViewBox(value) {
    const [x, y, width, height] = value.trim().split(/[ ,]+/).map(Number);
    return { x, y, width, height };
}

export function addMapSheet(svg, { clipArtwork, id }) {
    const { x, y, width, height } = readMapViewBox(svg.getAttribute("viewBox"));
    const edge = Math.min(width, height) * .014;
    const sheetWidth = width + edge * 2;
    const sheetHeight = height + edge * 2;
    const tableX = sheetWidth * .045;
    const tableY = sheetHeight * .045;
    const fullWidth = sheetWidth + tableX * 2;
    const fullHeight = sheetHeight + tableY * 2;

    const create = (tag, attributes) => {
        const node = svg.ownerDocument.createElementNS(SVG_NS, tag);
        for (const [attribute, value] of Object.entries(attributes)) node.setAttribute(attribute, value);
        return node;
    };
    const rect = (inset, extra) => create("rect", {
        x: x - edge + inset, y: y - edge + inset,
        width: sheetWidth - inset * 2, height: sheetHeight - inset * 2,
        rx: Math.max(0, edge * .3 - inset / 2),
        ...extra,
    });

    const paper = create("g", { "data-map-sheet": "", "pointer-events": "none", "aria-hidden": "true" });
    paper.append(
        rect(0, { fill: "#f6ead3" }),
        rect(edge * .13, { fill: "none", stroke: "#7e4c28", "stroke-width": edge * .12 }),
        rect(edge * .37, { fill: "none", stroke: "#cb8840", "stroke-width": edge * .19 }),
        rect(edge * .71, { fill: "none", stroke: "#aa7037", "stroke-width": edge * .055 }),
    );

    if (clipArtwork) {
        // Preserve the standard SVG's original viewport, including its legacy hit areas.
        const clip = create("clipPath", { id });
        clip.append(create("rect", { x, y, width, height }));
        const artwork = create("g", { "clip-path": `url(#${id})` });
        artwork.append(...svg.children);
        svg.append(clip, artwork);
    }
    svg.prepend(paper);

    const fullView = [x - edge - tableX, y - edge - tableY, fullWidth, fullHeight].join(" ");
    svg.setAttribute("data-full-view", fullView);
    svg.setAttribute("viewBox", fullView);
    svg.setAttribute("style", `aspect-ratio: ${fullWidth} / ${fullHeight}`);
}
