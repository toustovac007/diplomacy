import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { readMapViewBox } from "./mapSheet";

const MIN_ZOOM = 1;
const INITIAL_ZOOM = 1.08;
const MAX_ZOOM = 4;
const PAN_OVERHANG = .065;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const centerOf = ({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 });

function drawView(camera, scale, center) {
    const { bounds, svg, container } = camera;
    // Fit the camera to the actual viewport, including wide focus mode.
    const aspect = svg.clientWidth && svg.clientHeight
        ? svg.clientWidth / svg.clientHeight
        : bounds.width / bounds.height;
    const width = Math.max(bounds.width, bounds.height * aspect) / scale;
    const height = width / aspect;
    const x = clamp(center.x, bounds.x, bounds.x + bounds.width) - width / 2;
    const y = clamp(center.y, bounds.y, bounds.y + bounds.height) - height / 2;
    camera.view = { x, y, width, height, scale };
    svg.setAttribute("viewBox", [x, y, width, height].join(" "));
    // Keep a 46-unit action circle about 36 CSS pixels in every viewport.
    const actionScale = svg.clientWidth ? (36 * width) / (46 * svg.clientWidth) : 1 / scale;
    container.style.setProperty("--map-action-scale", actionScale);
    // Reserve the compact size for the actual zoom limit, even during a pinch.
    const percent = Math.min(399, scale * 100);
    const unitScale = scale === MAX_ZOOM ? 0.4 : 1 - 0.5 * Math.max(0, percent - 200) / 199;
    container.style.setProperty("--map-unit-scale", String(unitScale));
    container.toggleAttribute("data-map-overview", scale === MIN_ZOOM);
    container.toggleAttribute("data-zoomed", scale > INITIAL_ZOOM);
}

export default function useMapViewport(containerRef, svgMarkup) {
    const camera = useRef(null);
    const [zoom, setZoom] = useState(INITIAL_ZOOM);

    const showView = useCallback((scale, center) => {
        if (!camera.current) return;
        drawView(camera.current, scale, center);
        setZoom(scale);
    }, []);

    useLayoutEffect(() => {
        const container = containerRef.current;
        const svg = svgMarkup && container?.querySelector("svg");
        if (!svg) return;

        const bounds = readMapViewBox(svg.getAttribute("data-full-view"));
        const activeCamera = { svg, container, bounds };
        camera.current = activeCamera;
        drawView(activeCamera, INITIAL_ZOOM, centerOf(bounds));
        const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
            const { view } = activeCamera;
            drawView(activeCamera, view.scale, centerOf(view));
        }) : null;
        observer?.observe(svg);

        let drag = null;
        let suppressClick = false;

        const pixelsPerUnit = (view, rect) => Math.min(rect.width / view.width, rect.height / view.height);
        function wheel(event) {
            if (event.ctrlKey || !event.deltaY) return;
            const { view, bounds } = camera.current;
            const rect = svg.getBoundingClientRect();
            const pixels = pixelsPerUnit(view, rect);
            if (!pixels) return;
            const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1);
            const scale = clamp(view.scale * Math.exp(-delta * .002), MIN_ZOOM, MAX_ZOOM);
            if (scale === view.scale) return;
            const dx = (event.clientX - rect.left - rect.width / 2) / pixels;
            const dy = (event.clientY - rect.top - rect.height / 2) / pixels;
            const factor = 1 - view.scale / scale;
            event.preventDefault();
            showView(scale, scale === MIN_ZOOM
                ? centerOf(bounds)
                : { x: view.x + view.width / 2 + dx * factor, y: view.y + view.height / 2 + dy * factor });

        }

        const fingers = new Map();
        let pinch = null;
        function gesture() {
            const [a, b] = fingers.values();
            const rect = svg.getBoundingClientRect();
            return {
                x: (a.x + b.x - rect.left * 2 - rect.width) / 2,
                y: (a.y + b.y - rect.top * 2 - rect.height) / 2,
                distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
            };
        }

        function pointerDown(event) {
            if (event.pointerType === "touch") {
                if (fingers.size >= 2) return;
                fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
                if (fingers.size === 2) {
                    const { view } = activeCamera;
                    const pixels = pixelsPerUnit(view, svg.getBoundingClientRect());
                    if (!pixels) return;
                    const start = gesture();
                    const center = centerOf(view);
                    pinch = { scale: view.scale, distance: start.distance, pixels,
                        x: center.x + start.x / pixels, y: center.y + start.y / pixels };
                    drag = null;
                    suppressClick = true;
                    for (const id of fingers.keys()) container.setPointerCapture(id);
                    return;
                }
            }
            suppressClick = false;
            const { view } = camera.current;
            const touch = event.pointerType === "touch";
            const canPan = touch ? event.button === 0 && view.scale > INITIAL_ZOOM : event.button === 2;
            if (!event.isPrimary || !canPan) return;
            const pixels = pixelsPerUnit(view, svg.getBoundingClientRect());
            if (!pixels) return;
            drag = { id: event.pointerId, x: event.clientX, y: event.clientY, pixels, view, touch };

        }

        function pointerMove(event) {
            if (fingers.has(event.pointerId)) {
                fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
                if (pinch) {
                    // Anchor the map point under the moving midpoint, including diagonal pans.
                    const current = gesture();
                    const scale = clamp(pinch.scale * current.distance / pinch.distance, MIN_ZOOM, MAX_ZOOM);
                    const pixels = pinch.pixels * scale / pinch.scale;
                    showView(scale, scale === MIN_ZOOM ? centerOf(bounds) : {
                        x: pinch.x - current.x / pixels, y: pinch.y - current.y / pixels,
                    });
                    return;
                }
            }
            if (drag?.id !== event.pointerId) return;
            if (!drag.touch && !(event.buttons & 2)) {
                endDrag(event);
                return;
            }
            const dx = event.clientX - drag.x;
            const dy = event.clientY - drag.y;
            if (!suppressClick && Math.hypot(dx, dy) < 6) return;
            if (!suppressClick) {
                suppressClick = true;
                container.setPointerCapture(event.pointerId);
                container.setAttribute("data-panning", "");
            }
            const { bounds } = camera.current;
            const { view, pixels } = drag;
            const limit = (start, delta, size, boardStart, boardSize) => {
                // A zoom focused on an edge may already show some wood. Pan
                // back from there without snapping or opening a larger gap.
                const overhang = Math.min(boardSize * PAN_OVERHANG, size * .17);
                const min = Math.min(start, boardStart - overhang);
                const max = Math.max(start, boardStart + boardSize - size + overhang);
                return clamp(start - delta / pixels, min, max) + size / 2;
            };
            showView(view.scale, {
                x: limit(view.x, dx, view.width, bounds.x, bounds.width),
                y: limit(view.y, dy, view.height, bounds.y, bounds.height),
            });
        }

        function cancelUncapturedDrag() {
            if (!suppressClick) drag = null;
        }

        function endDrag(event) {
            // Moving implicit touch capture from an SVG child to the canvas
            // also bubbles a lostpointercapture event from that child.
            if (event.type === "lostpointercapture" && event.target !== container) return;
            if (fingers.delete(event.pointerId) && pinch) {
                pinch = null;
                container.removeAttribute("data-panning");
                const { view } = activeCamera;
                const pixels = pixelsPerUnit(view, svg.getBoundingClientRect());
                if (fingers.size && pixels && view.scale > MIN_ZOOM) {
                    const [[id, point]] = fingers;
                    drag = { id, ...point, pixels, view, touch: true };
                }
            }
            if (drag?.id !== event.pointerId) return;
            if (!drag.touch) suppressClick = false;
            drag = null;
            container.removeAttribute("data-panning");
        }

        function stopDragClick(event) {
            if (!suppressClick || event.detail === 0) return;
            event.stopPropagation();
        }

        function onContextMenu(event) {
            if (event.button === 2) event.preventDefault();
        }

        container.addEventListener("wheel", wheel, { passive: false });
        container.addEventListener("contextmenu", onContextMenu);
        container.addEventListener("pointerdown", pointerDown);
        container.addEventListener("pointermove", pointerMove);
        container.addEventListener("pointerup", endDrag);
        container.addEventListener("pointerleave", cancelUncapturedDrag);
        container.addEventListener("pointercancel", endDrag);
        container.addEventListener("lostpointercapture", endDrag);
        container.addEventListener("click", stopDragClick, true);
        return () => {
            observer?.disconnect();
            container.removeEventListener("wheel", wheel);
            container.removeEventListener("contextmenu", onContextMenu);
            container.removeEventListener("pointerdown", pointerDown);
            container.removeEventListener("pointermove", pointerMove);
            container.removeEventListener("pointerup", endDrag);
            container.removeEventListener("pointerleave", cancelUncapturedDrag);
            container.removeEventListener("pointercancel", endDrag);
            container.removeEventListener("lostpointercapture", endDrag);
            container.removeEventListener("click", stopDragClick, true);
            container.removeAttribute("data-map-overview");
            container.removeAttribute("data-zoomed");
            container.removeAttribute("data-panning");
            container.style.removeProperty("--map-action-scale");
            container.style.removeProperty("--map-unit-scale");
            camera.current = null;
        };
    }, [containerRef, showView, svgMarkup]);

    function setSliderZoom(percent, position) {
        const bounds = camera.current?.bounds;
        if (!bounds) return;
        const center = centerOf(bounds);
        showView(percent / 100, percent === 100 ? center : position ?? center);
    }

    const displayedZoom = zoom === MAX_ZOOM ? 400 : Math.min(399, Math.round(zoom * 100));
    return { zoom: displayedZoom, setSliderZoom };
}
