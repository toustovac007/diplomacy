import { formatFeedback, useTranslation } from "../../i18n";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { COUNTRY_COLORS } from "./countryColors";
import { orderTargets } from "./orderTargets";
import { phaseColors } from "./historicalOrderLabel";
import useMapViewport from "./useMapViewport";
import { addMapSheet } from "./mapSheet";




const SVG_NS = "http://www.w3.org/2000/svg";
const EMPTY_LIST = [];
const UNIT_RADIUS = 22;
const UNIT_STROKE_WIDTH = 3;
const SAVED_UNIT_STROKE_WIDTH = 5;
const SELECTION_RING_RADIUS = 29;
const SELECTION_RING_STROKE_WIDTH = 5;
const ACTION_RADIUS = 23;
const ACTION_ACTIVE_STROKE_WIDTH = 5;
const MAX_ACTION_RADIUS = 1.2 * (UNIT_RADIUS + UNIT_STROKE_WIDTH / 2);
const MAX_ACTION_SCALE = MAX_ACTION_RADIUS / (ACTION_RADIUS + ACTION_ACTIVE_STROKE_WIDTH / 2);
const ACTION_MARKER_GAP = 3;
const ACTION_ROTATIONS = [0, -15, 15, -30, 30, -45, 45].map((degrees) => {
    const radians = degrees * Math.PI / 180;
    return [Math.cos(radians), Math.sin(radians)];
});
const ACTION_SPREADS = [1, 1.25, 1.5, 1.75, 2];
const COAST_BUTTON_SPACING = 52;
const COAST_BUTTON_DIRECTIONS = { nc: [0, -1], wc: [-1, 0], ec: [1, 0], sc: [0, 1] };
const COAST_BUTTON_ORDER = Object.keys(COAST_BUTTON_DIRECTIONS);

const PROVINCE_CODES = [
    "ADR", "AEG", "ALB", "ANK", "APU", "ARM", "BAL", "BAR", "BEL", "BER",
    "BLA", "BOH", "BOT", "BRE", "BUD", "BUL", "BUR", "CLY", "CON", "DEN",
    "EAS", "EDI", "ENG", "FIN", "GAL", "GAS", "LYO", "GRE", "HEL", "HOL",
    "ION", "IRI", "KIE", "LON", "LVN", "LVP", "MAO", "MAR", "MOS", "MUN",
    "NAF", "NAP", "NAO", "NTH", "NWG", "NWY", "PAR", "PIC", "PIE", "POR",
    "PRU", "ROM", "RUH", "RUM", "SER", "SEV", "SIL", "SKA", "SMY", "SPA",
    "STP", "SWE", "SYR", "TRI", "TUN", "TUS", "TYR", "TYS", "UKR", "VEN",
    "VIE", "WAL", "WAR", "WES", "YOR",
];

const PROVINCE_CODE_SET = new Set(PROVINCE_CODES);

const SVG_BASE_IDS = {
    LYO: ["lyo", "gol"],
    MAO: ["mao", "mid"],
    NAO: ["nao", "nat"],
    NWG: ["nwg", "nrg"],
    TYS: ["tys", "tyn"],
};

const SVG_ID_TO_GAME_CODE = {
    lyo: "LYO",
    gol: "LYO",
    mid: "MAO",
    mao: "MAO",
    nat: "NAO",
    nao: "NAO",
    nrg: "NWG",
    nwg: "NWG",
    tyn: "TYS",
    tys: "TYS",
};



const SUPPLY_CENTER_COLORS = {
    AUS: "#e0b7b0",
    ENG: "#c8aff0",
    FRA: "#9db9ff",
    GER: "#cbbcab",
    ITA: "#9bd49b",
    RUS: "#bcc3d1",
    TUR: "#e3d56f",
};

const NEUTRAL_SUPPLY_CENTER_COLOR =
    "#e6dfb3";

function createSvgElement(name) {
    return document.createElementNS(SVG_NS, name);
}

function getSvgBaseIds(gameCode) {
    if (!gameCode) {
        return [];
    }

    const upper = gameCode.toUpperCase();

    return SVG_BASE_IDS[upper] ?? [
        upper.toLowerCase(),
    ];
}

function normalizeSvgProvinceId(rawId) {
    if (!rawId) {
        return null;
    }

    const normalized = rawId
        .toLowerCase()
        .replace(/^_/, "");

    if (SVG_ID_TO_GAME_CODE[normalized]) {
        return SVG_ID_TO_GAME_CODE[normalized];
    }

    const baseId = normalized.split("-")[0];

    if (SVG_ID_TO_GAME_CODE[baseId]) {
        return SVG_ID_TO_GAME_CODE[baseId];
    }

    const gameCode = baseId.toUpperCase();

    if (PROVINCE_CODE_SET.has(gameCode)) {
        return gameCode;
    }

    return null;
}

function getVisibleProvinceElement(svg, gameCode, variant) {
    if (variant) {
        return svg.querySelector(`#_${gameCode.toLowerCase()}`);
    }
    for (const baseId of getSvgBaseIds(gameCode)) {
        const element = svg.querySelector(
            `#_${baseId}`
        );

        if (element) {
            return element;
        }
    }

    return null;
}

function shortenLine(from, to, startOffset = 28, endOffset = 30) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.hypot(dx, dy);

    if (!length || length <= startOffset + endOffset) {
        return {
            x1: from.x,
            y1: from.y,
            x2: to.x,
            y2: to.y,
        };
    }

    const ux = dx / length;
    const uy = dy / length;

    return {
        x1: from.x + ux * startOffset,
        y1: from.y + uy * startOffset,
        x2: to.x - ux * endOffset,
        y2: to.y - uy * endOffset,
    };
}

function addArrowMarker(defs, id, fill) {
    const marker = createSvgElement("marker");

    marker.setAttribute("id", id);
    marker.setAttribute("viewBox", "0 0 10 10");
    marker.setAttribute("refX", "8");
    marker.setAttribute("refY", "5");
    marker.setAttribute("markerWidth", "8");
    marker.setAttribute("markerHeight", "8");
    marker.setAttribute("orient", "auto-start-reverse");

    const path = createSvgElement("path");

    path.setAttribute("d", "M 0 0 L 10 5 L 0 10 z");
    path.setAttribute("fill", fill);

    marker.appendChild(path);
    defs.appendChild(marker);
}

function drawArrow(
    layer,
    from,
    to,
    {
        bend = false,
        dash = "",
        markerId,
        innerStroke = "#111827",
        outerStroke = "#ffffff",
    }
) {
    const line = shortenLine(from, to);

    let midpoint;
    function segment() {
        const { x1, y1, x2, y2 } = line;
        if (!bend) {
            const node = createSvgElement("line");
            for (const [key, value] of Object.entries({ x1, y1, x2, y2 })) {
                node.setAttribute(key, String(value));
            }
            return node;
        }
        // Keep support visible alongside the supported move.
        const dx = x2 - x1;
        const dy = y2 - y1;
        const offset = bend * Math.min(0.38, 64 / (Math.hypot(dx, dy) || 1));
        const cx = (x1 + x2) / 2 - dy * offset;
        const cy = (y1 + y2) / 2 + dx * offset;
        midpoint = { x: (x1 + 2 * cx + x2) / 4, y: (y1 + 2 * cy + y2) / 4 };
        const path = createSvgElement("path");
        path.setAttribute("d", `M${x1} ${y1} Q${cx} ${cy} ${x2} ${y2}`);
        path.setAttribute("fill", "none");
        return path;
    }

    const outer = segment();
    outer.setAttribute("stroke", outerStroke);
    outer.setAttribute("stroke-width", "8");
    outer.setAttribute("stroke-linecap", "round");
    outer.setAttribute("opacity", "0.9");

    if (dash) {
        outer.setAttribute("stroke-dasharray", dash);
    }

    const inner = segment();
    inner.setAttribute("stroke", innerStroke);
    inner.setAttribute("stroke-width", "4");
    inner.setAttribute("stroke-linecap", "round");
    if (markerId) inner.setAttribute("marker-end", `url(#${markerId})`);
    if (dash) {
        inner.setAttribute("stroke-dasharray", dash);
    }

    layer.appendChild(outer);
    layer.appendChild(inner);
    return midpoint;
}

function drawSupportCount(layer, point, color, names, interactive) {
    const badge = createSvgElement("g");
    badge.setAttribute("transform", `translate(${point.x} ${point.y})`);
    badge.setAttribute("pointer-events", interactive ? "all" : "none");
    const title = createSvgElement("title");
    title.textContent = names.join("\n");
    const box = createSvgElement("rect");
    const width = names.length > 9 ? 50 : 38;
    box.setAttribute("x", String(-width / 2));
    box.setAttribute("y", "-14");
    box.setAttribute("width", String(width));
    box.setAttribute("height", "28");
    box.setAttribute("rx", "14");
    box.setAttribute("fill", color);
    box.setAttribute("stroke", "white");
    box.setAttribute("stroke-width", "2");
    const text = createSvgElement("text");
    text.setAttribute("text-anchor", "middle");
    text.setAttribute("y", "6");
    text.setAttribute("font-size", "18");
    text.setAttribute("font-weight", "bold");
    text.setAttribute("fill", "white");
    text.textContent = `×${names.length}`;
    badge.append(title, box, text);
    layer.appendChild(badge);
}

function drawHold(layer, position, color = "#111827", radius = 31, width = 5) {
    const ring = createSvgElement("circle");

    ring.setAttribute("cx", String(position.x));
    ring.setAttribute("cy", String(position.y));
    ring.setAttribute("r", String(radius));
    ring.setAttribute("fill", "none");
    ring.setAttribute("stroke", color);
    ring.setAttribute("stroke-width", String(width));
    ring.style.transformOrigin = `${position.x}px ${position.y}px`;
    ring.style.transform = "scale(var(--map-unit-scale, 1))";

    layer.appendChild(ring);
}

function locationOf(positions, code, coast) {
    if (!code) return undefined;
    const province = code.toUpperCase();
    return (coast && positions[`${province}/${coast.toLowerCase()}`]) || positions[province];
}

function unitPosition(positions, unit, offsetDislodged) {
    const position = locationOf(positions, unit?.province_code, unit?.coast);
    return position && offsetDislodged && unit.is_dislodged
        ? { x: position.x + 64, y: position.y + 40 }
        : position;
}

function bindMapAction(element, action) {
    element.setAttribute("role", "button");
    element.setAttribute("tabindex", "0");
    element.addEventListener("click", action);
    element.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            action(event);
        }
    });
}

function positionActionButton(button, x, y) {
    const scale = `min(var(--map-action-scale, 1), ${MAX_ACTION_SCALE})`;
    button.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
}

function placeMapActions(anchor, offsets, markers) {
    // Place at the maximum button size so zoom changes keep the same clearances.
    // Rotate and spread the wheel together to preserve the order of its buttons.
    let bestOffsets = offsets;
    let bestCrowding = Infinity;
    for (const spread of ACTION_SPREADS) {
        for (const [cos, sin] of ACTION_ROTATIONS) {
            const candidate = offsets.map(([x, y]) => [
                spread * (x * cos - y * sin),
                spread * (x * sin + y * cos),
            ]);
            let crowding = 0;
            for (const [x, y] of candidate) {
                for (const marker of markers) {
                    const distance = Math.hypot(anchor.x + x - marker.x, anchor.y + y - marker.y);
                    const clearance = MAX_ACTION_RADIUS + marker.radius + ACTION_MARKER_GAP;
                    crowding += Math.max(0, clearance - distance) ** 2;
                }
            }
            if (crowding === 0) return candidate;
            if (crowding < bestCrowding) {
                bestOffsets = candidate;
                bestCrowding = crowding;
            }
        }
    }
    return bestOffsets;
}

function drawOrderBadge(layer, position, label, color, cancelBuild) {
    const group = createSvgElement("g");
    group.setAttribute("transform", `translate(${position.x + 26} ${position.y - 26})`);
    const badge = createSvgElement("g");
    const circle = createSvgElement("circle");
    circle.setAttribute("r", "16");
    circle.setAttribute("fill", "#ffffff");
    circle.setAttribute("stroke", color);
    circle.setAttribute("stroke-width", "3");
    const text = createSvgElement("text");
    text.setAttribute("y", "6");
    text.setAttribute("text-anchor", "middle");
    text.setAttribute("font-size", "18");
    text.setAttribute("font-weight", "700");
    text.setAttribute("fill", color);
    text.textContent = label;
    badge.append(circle, text);
    if (cancelBuild) {
        const cancel = createSvgElement("g");
        cancel.setAttribute("transform", "translate(14 -14)");
        cancel.setAttribute("pointer-events", "all");
        cancel.setAttribute("aria-label", cancelBuild.label);
        cancel.style.cursor = "pointer";
        const title = createSvgElement("title");
        title.textContent = cancelBuild.label;
        const background = createSvgElement("circle");
        background.setAttribute("r", "12");
        background.setAttribute("fill", "#b91c1c");
        background.setAttribute("stroke", "#fff");
        background.setAttribute("stroke-width", "2");
        const cross = createSvgElement("path");
        cross.setAttribute("d", "M-4 -4L4 4M4 -4L-4 4");
        cross.setAttribute("stroke", "#fff");
        cross.setAttribute("stroke-width", "2");
        cross.setAttribute("stroke-linecap", "round");
        cancel.append(title, background, cross);
        bindMapAction(cancel, (event) => {
            event.stopPropagation();
            cancelBuild.action();
        });
        badge.style.transform = "scale(var(--map-action-scale, 1))";
        badge.appendChild(cancel);
    }
    group.appendChild(badge);
    layer.appendChild(group);
}

function GameMap({
    mapKey = "standard",
    mapInfo,
    focusMode = false,
    locate,
    geography,
    toolbarActions,
    phaseType = "movement",
    buildableCenters = EMPTY_LIST,
    units = EMPTY_LIST,
    myUnits = EMPTY_LIST,
    orders = EMPTY_LIST,
    historicalOrders = EMPTY_LIST,
    showHistoricalOrders = false,
    ordersLocked = false,
    supplyCenters = EMPTY_LIST,
    changedCenters = EMPTY_LIST,

    selectedUnit = null,
    supportedUnit = null,
    convoyedUnit = null,
    selectedTarget = "",
    targetFeedback = null,
    draftOrderType = null,

    coastSelection = null,

    onSelectUnit,
    onProvinceClick,
    onOrderTypeSelect,
    onBuildTypeSelect,
    onCancelBuild,
    onSupportModeSelect,
    onCoastSelect,
}) {
    const { t } = useTranslation("maps");
    const containerRef = useRef(null);
    const variant = mapKey !== "standard";
    const mapUrl = variant ? `/maps/variants/${encodeURIComponent(mapKey)}.svg` : "/maps/standard.svg";
    const markerPrefix = useId();
    const transformUnits = mapInfo?.transform_units;

    const [svgMarkup, setSvgMarkup] = useState("");
    // Presentation-only renders must not replace the imperative SVG subtree.
    const svgContent = useMemo(() => ({ __html: svgMarkup }), [svgMarkup]);
    const [mapData, setMapData] = useState({ positions: {}, colors: {} });
    const { positions: unitPositions, colors: powerColors } = mapData;
    const { zoom, setSliderZoom } = useMapViewport(containerRef, svgMarkup);
    const lastLocate = useRef(null);
    useEffect(() => {
        if (!locate || locate === lastLocate.current) return;
        const position = unitPosition(unitPositions, locate.unit, phaseType === "retreat");
        if (!position) return;
        lastLocate.current = locate;
        setSliderZoom(Math.max(160, zoom), position);
    }, [locate, phaseType, unitPositions, zoom, setSliderZoom]);
    const selectedPosition = showHistoricalOrders ? null
        : locationOf(unitPositions, coastSelection?.provinceCode ?? selectedTarget)
            ?? unitPosition(unitPositions, selectedUnit, phaseType === "retreat");
    const [loadError, setLoadError] = useState("");

    const myUnitIds = useMemo(
        () => new Set(myUnits.map((unit) => unit.id)),
        [myUnits]
    );

    // Province clicks refer to the occupant. Dislodged markers select their
    // exact unit through their own listener, even when sharing a province.
    const activeUnitByProvince = useMemo(() => {
        const result = new Map();

        for (const unit of units) {
            if (unit.province_code && !unit.is_dislodged) {
                result.set(
                    unit.province_code.toUpperCase(),
                    unit
                );
            }
        }

        return result;
    }, [units]);

    const ordersByUnitId = useMemo(() => {
        const result = new Map();

        for (const order of orders) {
            if (order.saved_unit_id != null) {
                result.set(
                    Number(order.saved_unit_id),
                    order
                );
            }
        }

        return result;
    }, [orders]);



    useEffect(() => {
        const controller = new AbortController();

        async function loadSvg() {
            try {
                const response = await fetch(`${mapUrl}?v=${import.meta.env.MAP_ASSET_REVISION}`, { signal: controller.signal, cache: "no-cache" });

                if (!response.ok) {
                    if (!controller.signal.aborted) setLoadError({ key: "load.httpError", values: { status: response.status } });
                    return;
                }

                const text = await response.text();

                const parser = new DOMParser();

                const documentSvg = parser.parseFromString(
                    text,
                    "image/svg+xml"
                );

                const parseError =
                    documentSvg.querySelector(
                        "parsererror"
                    );

                if (parseError) {
                    if (!controller.signal.aborted) setLoadError({ key: "load.invalidSvg" });
                    return;
                }

                const root =
                    documentSvg.documentElement;

                root.removeAttribute("width");
                root.removeAttribute("height");

                addMapSheet(root, { clipArtwork: !variant, id: `map-artwork-${markerPrefix}` });
                root.setAttribute("preserveAspectRatio", "xMidYMid meet");

                const positions = {};
                const colors = {};

                const allElements =
                    Array.from(
                        documentSvg.getElementsByTagName("*")
                    );

                for (const element of allElements) {
                    if (element.localName === "POWER") {
                        colors[element.getAttribute("code")] = {
                            unit: element.getAttribute("color"),
                            supply: element.getAttribute("supply"),
                        };
                    }
                    if (
                        element.localName !== "PROVINCE"
                    ) {
                        continue;
                    }

                    const [sourceProvinceName, coast] = (element.getAttribute("name") ?? "").split("/");
                    const code = sourceProvinceName.toUpperCase();
                    const province = variant ? code : normalizeSvgProvinceId(code);
                    const normalizedProvinceName = coast ? `${province}/${coast.toLowerCase()}` : province;

                    if (!normalizedProvinceName) {
                        continue;
                    }

                    const unitElement =
                        Array.from(
                            element.children
                        ).find(
                            (child) =>
                                child.localName === "UNIT"
                        );

                    if (!unitElement) {
                        continue;
                    }

                    const x = Number(
                        unitElement.getAttribute("x")
                    );

                    const y = Number(
                        unitElement.getAttribute("y")
                    );

                    if (
                        !Number.isFinite(x) ||
                        !Number.isFinite(y)
                    ) {
                        continue;
                    }

                    const sourceIsCanonical =
                        code === normalizedProvinceName;

                    if (
                        !positions[
                            normalizedProvinceName
                        ] ||
                        sourceIsCanonical
                    ) {
                        positions[
                            normalizedProvinceName
                        ] = { x, y };
                    }
                }

                const serializer =
                    new XMLSerializer();

                const serialized =
                    serializer.serializeToString(
                        root
                    );

                if (!controller.signal.aborted) {
                    setMapData({ positions, colors });
                    setSvgMarkup(serialized);
                }

            } catch (error) {
                if (!controller.signal.aborted) {
                    setLoadError(error.message || { key: "load.failed" });
                }
            }
        }

        loadSvg();

        return () => controller.abort();
    }, [mapUrl, markerPrefix, variant]);





    useEffect(() => {
        const container =
            containerRef.current;

        if (!container || !svgMarkup) {
            return;
        }

        const svg =
            container.querySelector("svg");

        if (!svg) {
            return;
        }

        for (const center of supplyCenters) {
            const provinceCode =
                center.province_code?.toUpperCase();

            if (!provinceCode) {
                continue;
            }

            const province =
                getVisibleProvinceElement(
                    svg,
                    provinceCode,
                    variant
                );

            if (!province || (variant && province.dataset.center !== "true")) {
                continue;
            }

            const owner =
                center.owner_country;

            province.style.fill =
                owner
                    ? (
                        powerColors[owner]?.supply ?? SUPPLY_CENTER_COLORS[owner] ??
                        "#dddddd"
                    )
                    : NEUTRAL_SUPPLY_CENTER_COLOR;
        }


        const oldUiLayer =
            svg.querySelector("#ReactUiLayer");

        if (oldUiLayer) {
            oldUiLayer.remove();
        }

        const uiLayer =
            createSvgElement("g");

        uiLayer.setAttribute(
            "id",
            "ReactUiLayer"
        );

        svg.appendChild(uiLayer);

        const defs =
            createSvgElement("defs");

        uiLayer.appendChild(defs);

        const markerId = (kind) => `${kind}-arrow-${markerPrefix}`;
        const ink = { move: phaseColors.movement, support: "#166534", convoy: "#075985",
            pastRetreat: phaseColors.retreat, failed: "#dc2626" };
        for (const kind of Object.keys(ink)) {
            addArrowMarker(defs, markerId(kind), ink[kind]);
        }

        const orderLayer =
            createSvgElement("g");

        orderLayer.setAttribute(
            "id",
            "ReactOrderLayer"
        );

        orderLayer.setAttribute(
            "pointer-events",
            "none"
        );

        uiLayer.appendChild(orderLayer);
        for (const change of changedCenters) {
            const shape = getVisibleProvinceElement(svg, change.code, variant);
            if (!shape) continue;
            const outline = shape.cloneNode(false);
            outline.removeAttribute("id");
            outline.style.fill = "none";
            outline.style.stroke = "#e69500";
            outline.style.strokeWidth = "5";
            outline.style.pointerEvents = "none";
            orderLayer.appendChild(outline);
        }

        const positionForUnit = (unit) => unitPosition(unitPositions, unit, phaseType === "retreat" || showHistoricalOrders);
        const interactive = !showHistoricalOrders && !ordersLocked && phaseType !== "finished";

        function activateProvince(provinceCode, unit) {
            if (phaseType === "adjustment") {
                if (unit && myUnitIds.has(unit.id) && !unit.is_dislodged) {
                    onSelectUnit?.(unit);
                } else if (buildableCenters.some((center) => center.code === provinceCode)) {
                    onProvinceClick?.(provinceCode, unit);
                }
            } else if (draftOrderType === "support-mode" && unit && myUnitIds.has(unit.id)) {
                onSelectUnit?.(unit);
            } else if (draftOrderType) {
                onProvinceClick?.(provinceCode, unit);
            } else if (phaseType === "retreat") {
                if (unit?.is_dislodged && myUnitIds.has(unit.id)) onSelectUnit?.(unit);
            } else if (unit && myUnitIds.has(unit.id)) {
                onSelectUnit?.(unit);
            } else if (selectedUnit) {
                onProvinceClick?.(provinceCode, unit);
            }
        }

        /*
         * Draw saved orders first so unit markers and the wheel remain
         * visually above them.
         */
        const supports = new Map();
        for (const order of (showHistoricalOrders ? historicalOrders : orders)) {
            const failed = order.result === "failed";
            const retreat = order.historyPhase === "retreat";
            const moveKind = failed ? "failed" : retreat ? "pastRetreat" : order.via_convoy ? "convoy" : "move";
            const color = failed ? ink.failed : retreat ? ink.pastRetreat
                : order.historyPhase === "adjustment" ? phaseColors.adjustment
                : ink[order.via_convoy ? "convoy" : order.order_type] ?? ink.move;
            const orderedUnit = order.saved_unit_id == null ? null
                : units.find((unit) => unit.id === order.saved_unit_id);
            const origin = (!showHistoricalOrders && order.order_type === "retreat" && positionForUnit(orderedUnit))
                || locationOf(unitPositions, order.origin ?? order.province_code, order.origin_coast_code ?? order.saved_coast_code)
                || positionForUnit(orderedUnit);

            if (!origin) {
                continue;
            }

            if (order.order_type === "transform" || order.order_type === "build" || order.order_type === "disband") {
                const isBuild = order.order_type === "build";
                const buildLabel = order.unit_type === "army" ? "A" : order.unit_type === "fleet" ? "F" : "+";
                const label = isBuild ? buildLabel : order.order_type === "transform" ? "T" : "×";
                const cancelBuild = isBuild && interactive && phaseType === "adjustment" && onCancelBuild
                    ? { label: t("orders.cancelBuild", { unit: buildLabel, province: order.province_code }), action: () => onCancelBuild(order.id) }
                    : null;
                drawOrderBadge(orderLayer, origin, label, color, cancelBuild);
                continue;
            }

            if (order.order_type === "hold") {
                drawHold(
                    orderLayer,
                    origin,
                    color
                );

                continue;
            }

            if (order.order_type === "move" || order.order_type === "retreat") {
                const targetCode =
                    order.target_code
                        ?.toUpperCase();

                const target =
                    locationOf(unitPositions, targetCode, order.saved_target_coast);

                if (!target) {
                    continue;
                }

                drawArrow(
                    orderLayer,
                    origin,
                    target,
                    {
                        markerId: markerId(moveKind),
                        innerStroke: color,
                        dash: retreat ? "9 6" : order.via_convoy ? "14 6 3 6" : "",
                    }
                );

                continue;
            }

            if (order.order_type === "support") {
                const targetCode = (
                    order.support_target_code ||
                    order.supported_origin
                )?.toUpperCase();

                const targetCoast = !order.support_target_code || order.support_target_code === order.supported_origin
                    ? order.supported_origin_coast_code : order.saved_support_target_coast;
                const target = locationOf(unitPositions, targetCode, targetCoast);

                if (!target) {
                    continue;
                }

                const source = locationOf(unitPositions, order.supported_origin, order.supported_origin_coast_code);
                const holding = order.supported_origin?.toUpperCase() === targetCode;
                drawArrow(orderLayer, origin, source ?? target, {
                    dash: "3 8", innerStroke: color,
                    markerId: source && !holding ? undefined : markerId(failed ? "failed" : "support"),
                });
                if (!source) continue;

                // Group by both endpoints, including split coasts, within the displayed phase only.
                const key = [source.x, source.y, target.x, target.y].join(",");
                if (!supports.has(key)) supports.set(key, { source, target, holding, good: [], bad: [] });
                const group = supports.get(key);
                const code = order.origin ?? order.province_code;
                const name = geography?.provinces?.[code]?.name ?? code;
                (failed ? group.bad : group.good).push([order.unit_type?.[0]?.toUpperCase(), name].filter(Boolean).join(" "));

                continue;
            }

            if (order.order_type === "convoy") {
                const targetCode = order.convoy_target_code?.toUpperCase();

                const target =
                    unitPositions[targetCode];

                if (!target) {
                    continue;
                }

                const passenger = locationOf(unitPositions, order.convoyed_origin);
                if (passenger) drawArrow(orderLayer, passenger, origin, { dash: "14 6 3 6", innerStroke: color });
                drawArrow(
                    orderLayer,
                    origin,
                    target,
                    {
                        dash: "14 6 3 6",
                        markerId: markerId(failed ? "failed" : "convoy"),
                        innerStroke: color,
                    }
                );
            }
        }

        const counts = createSvgElement("g");
        for (const { source, target, holding, good, bad } of supports.values()) {
            const mixed = good.length && bad.length;
            for (const names of [good, bad]) {
                if (!names.length) continue;
                const kind = names === bad ? "failed" : "support";
                const direction = mixed && names === bad ? -1 : 1;
                let point;
                if (holding) {
                    // The unit border ends at 24.5 and the HOLD ring starts at 28.5.
                    const radius = mixed ? 26.5 - direction : 26.5;
                    drawHold(orderLayer, target, ink[kind], radius, mixed ? 1.5 : 3);
                    point = { x: target.x + 36 * direction, y: target.y - 36 };
                } else {
                    point = drawArrow(orderLayer, source, target, {
                        bend: direction, dash: "3 8", markerId: markerId(kind), innerStroke: ink[kind],
                    });
                }
                if (good.length + bad.length > 1) {
                    drawSupportCount(counts, point, ink[kind], names, !draftOrderType);
                }
            }
        }
        orderLayer.appendChild(counts);

        const unitLayer =
            createSvgElement("g");

        unitLayer.setAttribute(
            "id",
            "ReactUnitLayer"
        );

        unitLayer.setAttribute(
            "pointer-events",
            "none"
        );

        uiLayer.appendChild(unitLayer);

        const unitMarkers = [];
        for (const unit of units) {
            const provinceCode =
                unit.province_code
                    ?.toUpperCase();

            const position = positionForUnit(unit);

            if (
                !provinceCode ||
                !position
            ) {
                continue;
            }

            const hasSavedOrder =
                !showHistoricalOrders && ordersByUnitId.has(
                    Number(unit.id)
                );
            const hasSelectionRing = !showHistoricalOrders &&
                (selectedUnit?.id === unit.id || convoyedUnit?.id === unit.id);
            unitMarkers.push({
                ...position,
                radius: hasSelectionRing
                    ? SELECTION_RING_RADIUS + SELECTION_RING_STROKE_WIDTH / 2
                    : UNIT_RADIUS + (hasSavedOrder ? SAVED_UNIT_STROKE_WIDTH : UNIT_STROKE_WIDTH) / 2,
            });

            const group =
                createSvgElement("g");

            group.style.transform = `translate(${position.x}px, ${position.y}px) scale(var(--map-unit-scale, 1))`;

            group.dataset.unitId = unit.id;
            group.dataset.province = provinceCode;
            const unitType = t(`unitTypes.${unit.unit_type}`, { defaultValue: unit.unit_type_name ?? unit.unit_type ?? "" });
            group.setAttribute("aria-label", `${unitType} ${unit.province_name ?? provinceCode}`);

            const circle =
                createSvgElement("circle");

            circle.setAttribute(
                "cx",
                "0"
            );

            circle.setAttribute(
                "cy",
                "0"
            );

            circle.setAttribute(
                "r",
                String(UNIT_RADIUS)
            );

            circle.setAttribute(
                "fill",
                powerColors[unit.country]?.unit ?? COUNTRY_COLORS[unit.country] ?? "#333333"
            );

            /*
             * White border + slight brightening = a valid saved order.
             * This is deliberately separate from selection.
             */
            if (hasSavedOrder) {
                circle.setAttribute(
                    "stroke",
                    "#ffffff"
                );

                circle.setAttribute(
                    "stroke-width",
                    String(SAVED_UNIT_STROKE_WIDTH)
                );

                circle.style.filter =
                    "brightness(1.14)";
            } else {
                circle.setAttribute(
                    "stroke",
                    "#111111"
                );

                circle.setAttribute(
                    "stroke-width",
                    String(UNIT_STROKE_WIDTH)
                );
            }

            group.appendChild(circle);
            const unitTitle = createSvgElement("title");
            unitTitle.textContent = geography?.provinces?.[provinceCode]?.name ?? unit.province_name ?? provinceCode;
            group.prepend(unitTitle);

            if ((phaseType === "retreat" || showHistoricalOrders) && unit.is_dislodged) {
                circle.setAttribute("stroke-dasharray", "5 4");
                unitTitle.textContent += " · " + t("orders.dislodged");
            }

            if (interactive && (variant || phaseType === "retreat")) {
                const canSelect = myUnitIds.has(unit.id) && (phaseType !== "retreat" || unit.is_dislodged);
                group.setAttribute("pointer-events", "all");
                group.style.cursor = canSelect || draftOrderType ? "pointer" : "default";
                const select = (event) => {
                    event.stopPropagation();
                    activateProvince(provinceCode, unit);
                };
                if (canSelect || draftOrderType) bindMapAction(group, select);
                else group.addEventListener("click", select);
            }

            if (hasSelectionRing) {
                const selectionRing =
                    createSvgElement(
                        "circle"
                    );

                selectionRing.setAttribute(
                    "cx",
                    "0"
                );

                selectionRing.setAttribute(
                    "cy",
                    "0"
                );

                selectionRing.setAttribute(
                    "r",
                    String(SELECTION_RING_RADIUS)
                );

                selectionRing.setAttribute(
                    "fill",
                    "none"
                );

                selectionRing.setAttribute(
                    "stroke",
                    convoyedUnit?.id === unit.id ? "#06b6d4" : "#f59e0b"
                );

                selectionRing.setAttribute(
                    "stroke-width",
                    String(SELECTION_RING_STROKE_WIDTH)
                );

                group.appendChild(
                    selectionRing
                );
            }

            const text =
                createSvgElement("text");

            text.setAttribute(
                "x",
                "0"
            );

            text.setAttribute(
                "y",
                "7"
            );

            text.setAttribute(
                "text-anchor",
                "middle"
            );

            text.setAttribute(
                "font-size",
                "23"
            );

            text.setAttribute(
                "font-weight",
                "700"
            );

            text.setAttribute(
                "fill",
                "#ffffff"
            );

            text.setAttribute(
                "font-family",
                "Arial, sans-serif"
            );

            text.textContent =
                unit.unit_type === "army"
                    ? "A"
                    : "F";

            group.appendChild(text);
            unitLayer.appendChild(group);
        }

        /*
         * Radial actions for a selected own unit or an authorized build center.
         *
         * Coastal Army: H / M / S / V
         * Fleet: H / M / S / C
         *
         * Convoy eligibility comes from the unit's province metadata.
         */
        const buildCenter = phaseType === "adjustment"
            ? buildableCenters.find((center) => center.code === selectedTarget)
            : null;
        if (
            interactive && !coastSelection && draftOrderType !== "support-mode" && (buildCenter ||
                (selectedUnit && (phaseType !== "retreat" || selectedUnit.is_dislodged)
                    && myUnitIds.has(selectedUnit.id)))
        ) {
            const selectedPosition = buildCenter
                ? unitPositions[buildCenter.code]
                : positionForUnit(selectedUnit);

            if (selectedPosition) {
                const wheel =
                    createSvgElement("g");

                wheel.setAttribute(
                    "id",
                    buildCenter ? "ReactBuildWheel" : "ReactOrderWheel"
                );

                wheel.setAttribute(
                    "transform",
                    `translate(${selectedPosition.x} ${selectedPosition.y})`
                );

                wheel.setAttribute(
                    "pointer-events",
                    "all"
                );

                uiLayer.appendChild(
                    wheel
                );

                const isFleet =
                    selectedUnit?.unit_type ===
                    "fleet";

                const options = buildCenter
                    ? [
                        ...(buildCenter.army_allowed
                            ? [{ type: "army", label: "A", title: t("orders.buildArmy"), angle: 180 }]
                            : []),
                        ...(buildCenter.fleet_allowed
                            ? [{ type: "fleet", label: "F", title: t("orders.buildFleet"), angle: 0 }]
                            : []),
                    ]
                    : phaseType === "retreat"
                    ? [
                        { type: "retreat", label: "R", title: t("orders.retreat"), angle: -90 },
                        { type: "disband", label: "D", title: t("orders.disband"), angle: 90 },
                    ]
                    : phaseType === "adjustment"
                    ? [{ type: "disband", label: "D", title: t("orders.disband"), angle: -90 }]
                    : isFleet
                    ? [
                        {
                            type: "hold",
                            label: "H",
                            title: "HOLD",
                            angle: -90,
                        },
                        {
                            type: "move",
                            label: "M",
                            title: "MOVE",
                            angle: 0,
                        },
                        {
                            type: "support",
                            label: "S",
                            title: "SUPPORT",
                            angle: 90,
                        },
                        {
                            type: "convoy",
                            label: "C",
                            title: t("orders.convoy"),
                            angle: 180,
                            disabled: phaseType !== "movement" || selectedUnit.province_type !== "sea",
                        },
                    ]
                    : [
                        {
                            type: "hold",
                            label: "H",
                            title: "HOLD",
                            angle: -90,
                        },
                        {
                            type: "move",
                            label: "M",
                            title: "MOVE",
                            angle: selectedUnit.province_type === "coastal" ? 0 : 30,
                        },
                        {
                            type: "support",
                            label: "S",
                            title: "SUPPORT",
                            angle: selectedUnit.province_type === "coastal" ? 90 : 150,
                        },
                        ...(phaseType === "movement" && selectedUnit.province_type === "coastal"
                            ? [{ type: "move-convoy", label: "V", title: t("orders.moveViaConvoy"), angle: 180 }]
                            : []),
                    ];

                if (phaseType === "movement" && transformUnits &&
                    selectedUnit.province_type === "coastal" && selectedUnit.is_supply_center) {
                    options.push({ type: "transform", label: "T", title: t("orders.transform"), angle: -41 });
                }

                const orbitRadius = options.length > 4 ? 65 : 60;

                const actionOffsets = options.map((option, index) => {
                    const angle = options.length > 4 ? -90 + index * 72 : option.angle;
                    const radians = angle * Math.PI / 180;
                    return [Math.cos(radians) * orbitRadius, Math.sin(radians) * orbitRadius];
                });
                const positions = placeMapActions(selectedPosition, actionOffsets, unitMarkers);

                for (const [index, option] of options.entries()) {
                    const button =
                        createSvgElement("g");

                    positionActionButton(button, ...positions[index]);

                    button.setAttribute(
                        "pointer-events",
                        "all"
                    );

                    button.style.cursor =
                        option.disabled
                            ? "not-allowed"
                            : "pointer";

                    const active =
                        draftOrderType ===
                            option.type ||
                        (option.type === "convoy" && draftOrderType?.startsWith("convoy-")) ||
                        (
                            option.type ===
                                "support" &&
                            draftOrderType
                                ?.startsWith(
                                    "support"
                                )
                        );

                    const buttonCircle =
                        createSvgElement(
                            "circle"
                        );

                    buttonCircle.setAttribute(
                        "cx",
                        "0"
                    );

                    buttonCircle.setAttribute(
                        "cy",
                        "0"
                    );

                    buttonCircle.setAttribute(
                        "r",
                        String(ACTION_RADIUS)
                    );

                    buttonCircle.setAttribute(
                        "fill",
                        option.disabled
                            ? "#9ca3af"
                            : active
                                ? "#f59e0b"
                                : "#ffffff"
                    );

                    buttonCircle.setAttribute(
                        "stroke",
                        "#111827"
                    );

                    buttonCircle.setAttribute(
                        "stroke-width",
                        active
                            ? String(ACTION_ACTIVE_STROKE_WIDTH)
                            : "3"
                    );

                    const label =
                        createSvgElement(
                            "text"
                        );

                    label.setAttribute(
                        "x",
                        "0"
                    );

                    label.setAttribute(
                        "y",
                        "7"
                    );

                    label.setAttribute(
                        "text-anchor",
                        "middle"
                    );

                    label.setAttribute(
                        "font-size",
                        "20"
                    );

                    label.setAttribute(
                        "font-weight",
                        "800"
                    );

                    label.setAttribute(
                        "fill",
                        option.disabled
                            ? "#4b5563"
                            : "#111827"
                    );

                    label.setAttribute(
                        "pointer-events",
                        "none"
                    );

                    label.textContent =
                        option.label;

                    const title =
                        createSvgElement(
                            "title"
                        );

                    title.textContent =
                        option.title;

                    button.appendChild(
                        title
                    );

                    button.appendChild(
                        buttonCircle
                    );

                    button.appendChild(
                        label
                    );

                    if (!option.disabled) {
                        button.setAttribute("aria-label", option.title);
                        bindMapAction(button, (event) => {
                            event.stopPropagation();
                            if (buildCenter) onBuildTypeSelect?.(option.type);
                            else onOrderTypeSelect?.(option.type);
                        });
                    }

                    wheel.appendChild(
                        button
                    );
                }
            }
        }






if (
    !showHistoricalOrders && !ordersLocked && draftOrderType === "support-mode" &&
    supportedUnit
) {
    const position =
        positionForUnit(supportedUnit);

    if (position) {
        const supportWheel =
            createSvgElement("g");

        supportWheel.setAttribute(
            "id",
            "ReactSupportModeWheel"
        );

        supportWheel.setAttribute(
            "transform",
            `translate(${position.x} ${position.y})`
        );

        supportWheel.setAttribute(
            "pointer-events",
            "all"
        );

        uiLayer.appendChild(
            supportWheel
        );

        const options = [
            {
                mode: "hold",
                label: "H",
                title: "SUPPORT HOLD",
                x: -48,
                y: -48,
            },
            {
                mode: "move",
                label: "M",
                title: "SUPPORT MOVE",
                x: 48,
                y: -48,
            },
        ];

        const positions = placeMapActions(position, options.map(({ x, y }) => [x, y]), unitMarkers);
        for (const [index, option] of options.entries()) {
            const button =
                createSvgElement("g");

            positionActionButton(button, ...positions[index]);

            button.style.cursor =
                "pointer";

            button.setAttribute(
                "pointer-events",
                "all"
            );

            const circle =
                createSvgElement("circle");

            circle.setAttribute(
                "r",
                "22"
            );

            circle.setAttribute(
                "fill",
                "#ffffff"
            );

            circle.setAttribute(
                "stroke",
                "#2563eb"
            );

            circle.setAttribute(
                "stroke-width",
                "4"
            );

            const text =
                createSvgElement("text");

            text.setAttribute(
                "x",
                "0"
            );

            text.setAttribute(
                "y",
                "7"
            );

            text.setAttribute(
                "text-anchor",
                "middle"
            );

            text.setAttribute(
                "font-size",
                "19"
            );

            text.setAttribute(
                "font-weight",
                "800"
            );

            text.setAttribute(
                "fill",
                "#111827"
            );

            text.setAttribute(
                "pointer-events",
                "none"
            );

            text.textContent =
                option.label;

            const title =
                createSvgElement("title");

            title.textContent =
                option.title;

            button.appendChild(title);
            button.appendChild(circle);
            button.appendChild(text);

            button.setAttribute("aria-label", option.title);
            bindMapAction(button, (event) => {
                event.stopPropagation();
                onSupportModeSelect?.(option.mode);
            });

            supportWheel.appendChild(
                button
            );
        }
    }
}


if (coastSelection && !showHistoricalOrders && !ordersLocked) {
    const position =
        unitPositions[
            coastSelection
                .provinceCode
                ?.toUpperCase()
        ];

    if (position) {
        const coastWheel =
            createSvgElement("g");

        coastWheel.setAttribute(
            "id",
            "ReactCoastSelector"
        );

        coastWheel.setAttribute(
            "transform",
            `translate(${position.x} ${position.y})`
        );

        coastWheel.setAttribute(
            "pointer-events",
            "all"
        );

        uiLayer.appendChild(
            coastWheel
        );

        const options = coastSelection.options.toSorted((a, b) =>
            COAST_BUTTON_ORDER.indexOf(a) - COAST_BUTTON_ORDER.indexOf(b));
        const offsets = options.map((coastCode, index) => {
            const [x, y] = COAST_BUTTON_DIRECTIONS[coastCode]
                ?? [index - (options.length - 1) / 2, 1];
            return [x * COAST_BUTTON_SPACING, y * COAST_BUTTON_SPACING];
        });
        const positions = placeMapActions(position, offsets, unitMarkers);

        options.forEach(
            (coastCode, index) => {
                const button =
                    createSvgElement("g");

                positionActionButton(button, ...positions[index]);

                button.setAttribute(
                    "pointer-events",
                    "all"
                );

                button.style.cursor =
                    "pointer";

                const circle =
                    createSvgElement("circle");

                circle.setAttribute(
                    "r",
                    String(ACTION_RADIUS)
                );

                circle.setAttribute(
                    "fill",
                    "#ffffff"
                );

                circle.setAttribute(
                    "stroke",
                    "#ef4444"
                );

                circle.setAttribute(
                    "stroke-width",
                    "4"
                );

                const text =
                    createSvgElement("text");

                text.setAttribute(
                    "x",
                    "0"
                );

                text.setAttribute(
                    "y",
                    "6"
                );

                text.setAttribute(
                    "text-anchor",
                    "middle"
                );

                text.setAttribute(
                    "font-size",
                    "15"
                );

                text.setAttribute(
                    "font-weight",
                    "800"
                );

                text.setAttribute(
                    "fill",
                    "#111827"
                );

                text.setAttribute(
                    "pointer-events",
                    "none"
                );

                text.textContent =
                    coastCode.toUpperCase();

                const title =
                    createSvgElement("title");

                title.textContent = t(`orders.coastNames.${coastCode}`, {
                    defaultValue: t("orders.coast", { code: coastCode.toUpperCase() }),
                });

                button.appendChild(
                    title
                );

                button.appendChild(
                    circle
                );

                button.appendChild(
                    text
                );

                button.setAttribute("aria-label", title.textContent);
                bindMapAction(button, (event) => {
                    event.stopPropagation();
                    onCoastSelect?.(coastCode);
                });

                coastWheel.appendChild(
                    button
                );
            }
        );
    }
}


        // Visual target highlight.
        const codes = variant ? Object.keys(unitPositions).filter((code) => !code.includes("/")) : PROVINCE_CODES;
        for (const code of codes) {
            const visibleProvince =
                getVisibleProvinceElement(
                    svg,
                    code,
                    variant
                );

            if (!visibleProvince) {
                continue;
            }

            visibleProvince.style.removeProperty(
                "stroke"
            );

            visibleProvince.style.removeProperty(
                "stroke-width"
            );

            visibleProvince.style.removeProperty(
                "filter"
            );
        }

        const highlightProvince = (
            code,
            stroke,
            strokeWidth,
            filter
        ) => {
            if (!code) {
                return;
            }

            const visibleProvince =
                getVisibleProvinceElement(
                    svg,
                    code,
                    variant
                );

            if (!visibleProvince) {
                return;
            }

            visibleProvince.style.stroke =
                stroke;

            visibleProvince.style.strokeWidth =
                strokeWidth;

            visibleProvince.style.filter =
                filter;
        };

        if (interactive && !coastSelection) {
            for (const code of orderTargets(geography, draftOrderType, selectedUnit, supportedUnit, convoyedUnit, units)) {
                highlightProvince(code, "#059669", "5", "brightness(1.09)");
            }
        }

        highlightProvince(
            showHistoricalOrders ? null : selectedUnit?.province_code,
            "#f59e0b",
            "7",
            "brightness(1.12)"
        );

        highlightProvince(
            showHistoricalOrders ? null : selectedTarget,
            "#ef4444",
            "7",
            "brightness(1.10)"
        );

        if (phaseType === "adjustment" && !showHistoricalOrders) {
            for (const center of buildableCenters) {
                if (center.code !== selectedTarget) {
                    highlightProvince(center.code, "#22c55e", "7", "brightness(1.12)");
                }
            }
        }

        if (targetFeedback && !showHistoricalOrders) {
            highlightProvince(targetFeedback.code, targetFeedback.accepted ? "#f59e0b" : "#ef4444",
                "7", "brightness(1.10)");
        }

        const mouseLayer = svg.querySelector(variant ? "#ProvinceLayer" : "#MouseLayer");
        const hitShapes = mouseLayer?.querySelectorAll(variant ? "[data-province]" : "path, polygon, rect, circle, ellipse, g");
        for (const shape of hitShapes ?? []) {
            const code = variant ? shape.dataset.province : normalizeSvgProvinceId(shape.id);
            const name = geography?.provinces?.[code]?.name;
            if (name) {
                const title = shape.querySelector(":scope > title") ?? createSvgElement("title");
                if (!title.parentNode) shape.prepend(title);
                if (title.textContent !== name) title.textContent = name;
                shape.setAttribute("aria-label", name);
            }
            shape.style.pointerEvents = "all";
            shape.style.cursor = interactive ? "pointer" : "default";
            if (variant) {
                shape.setAttribute("role", "button");
                shape.setAttribute("tabindex", interactive ? "0" : "-1");
            }
        }

        function onMapAction(event) {
            if (!interactive || (event.type === "keydown" && event.key !== "Enter" && event.key !== " ")) return;
            let current = event.target;
            while (current && current !== mouseLayer) {
                const code = variant ? current.dataset?.province : normalizeSvgProvinceId(current.id);
                if (code) {
                    if (event.type === "keydown") event.preventDefault();
                    activateProvince(code, activeUnitByProvince.get(code) ?? null);
                    return;
                }
                current = current.parentElement;
            }
        }

        function keepProvinceFocusForKeyboard(event) {
            if (event.button === 0 && event.target.closest("path[data-province]")) event.preventDefault();
        }

        if (variant) mouseLayer?.addEventListener("mousedown", keepProvinceFocusForKeyboard);
        mouseLayer?.addEventListener("click", onMapAction);
        mouseLayer?.addEventListener("keydown", onMapAction);
        return () => {
            if (variant) mouseLayer?.removeEventListener("mousedown", keepProvinceFocusForKeyboard);
            mouseLayer?.removeEventListener("click", onMapAction);
            mouseLayer?.removeEventListener("keydown", onMapAction);
            uiLayer.remove();
        };
    }, [
        variant,
        geography,
        transformUnits,
        powerColors,
        markerPrefix,
        phaseType,
        historicalOrders,
        showHistoricalOrders,
        ordersLocked,
        buildableCenters,
        svgMarkup,
        unitPositions,
        units,
        supplyCenters,
        changedCenters,
        supportedUnit,
        convoyedUnit,
        onSupportModeSelect,
        activeUnitByProvince,
        myUnitIds,
        orders,
        coastSelection,
        onCoastSelect,
        ordersByUnitId,
        selectedUnit,
        selectedTarget,
        targetFeedback,
        draftOrderType,
        onSelectUnit,
        onProvinceClick,
        onOrderTypeSelect,
        onBuildTypeSelect,
        onCancelBuild,
        t,
    ]);

    const zoomLabel = t("zoom.percent", { zoom });
    return (
        <section className={`game-map${focusMode ? " game-map--focus" : ""}`} aria-label={mapInfo?.name ?? t("label")}>
            {loadError && <p role="alert">{formatFeedback(loadError, t)}</p>}
            {!svgMarkup && !loadError && <p role="status">{t("load.loading")}</p>}
            <div ref={containerRef} className="game-map-canvas" hidden={!svgMarkup}
                dangerouslySetInnerHTML={svgContent} />
            {svgMarkup && <div className="game-map-toolbar">
                {toolbarActions && <div className="game-map-actions">{toolbarActions}</div>}
                <div className="game-map-zoom">
                    <label>{t("zoom.label")}{" "}<input type="range" min="100" max="400" step="1" value={zoom}
                        aria-label={t("zoom.ariaLabel")} aria-valuetext={zoomLabel}
                        onChange={(event) => setSliderZoom(Number(event.target.value), selectedPosition)} /></label>
                    <span className="game-map-zoom-value" aria-hidden="true">{zoomLabel}</span>
                    <button type="button" onClick={() => setSliderZoom(100)}>{t("zoom.reset")}</button>
                </div>
            </div>}
        </section>
    );
}

export default GameMap;
