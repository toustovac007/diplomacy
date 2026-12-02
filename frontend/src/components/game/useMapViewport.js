import { useCallback, useEffect, useRef, useState } from "react";

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export default function useMapViewport(containerRef, svgMarkup) {
    const camera = useRef(null);
    const [zoom, setZoom] = useState(MIN_ZOOM);

    const showView = useCallback((scale, center) => {
        const current = camera.current;
        if (!current) return;

        const { bounds, svg, container } = current;
        const width = bounds.width / scale;
        const height = bounds.height / scale;
        const x = scale === MIN_ZOOM ? bounds.x
            : clamp(center.x, bounds.x, bounds.x + bounds.width) - width / 2;
        const y = scale === MIN_ZOOM ? bounds.y
            : clamp(center.y, bounds.y, bounds.y + bounds.height) - height / 2;
        current.view = { x, y, width, height, scale };
        svg.setAttribute("viewBox", [x, y, width, height].join(" "));
        container.toggleAttribute("data-zoomed", scale > MIN_ZOOM);
        setZoom(scale);
    }, []);

    useEffect(() => {
        const container = containerRef.current;
        const svg = svgMarkup && container?.querySelector("svg");
        if (!svg) return;

        const [x, y, width, height] = svg.getAttribute("viewBox").trim().split(/[ ,]+/).map(Number);
        const bounds = { x, y, width, height };
        camera.current = { svg, container, bounds, view: { ...bounds, scale: MIN_ZOOM } };

        let drag = null;
        let suppressClick = false;

        const pixelsPerUnit = (view, rect) => Math.min(rect.width / view.width, rect.height / view.height);
        function wheel(event) {
            if (event.ctrlKey || !event.deltaY) return;
            const { view } = camera.current;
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
            showView(scale, {
                x: view.x + view.width / 2 + dx * factor,
                y: view.y + view.height / 2 + dy * factor,
            });
        }

        function pointerDown(event) {
            suppressClick = false;
            const { view } = camera.current;
            if (event.button !== 0 || !event.isPrimary || view.scale === MIN_ZOOM) return;
            const pixels = pixelsPerUnit(view, svg.getBoundingClientRect());
            if (!pixels) return;
            drag = { id: event.pointerId, x: event.clientX, y: event.clientY, pixels, view };
        }

        function pointerMove(event) {
            if (drag?.id !== event.pointerId) return;
            const dx = event.clientX - drag.x;
            const dy = event.clientY - drag.y;
            if (!suppressClick && Math.hypot(dx, dy) < 6) return;
            if (!suppressClick) {
                suppressClick = true;
                container.setPointerCapture(event.pointerId);
                container.setAttribute("data-panning", "");
            }
            showView(drag.view.scale, {
                x: drag.view.x + drag.view.width / 2 - dx / drag.pixels,
                y: drag.view.y + drag.view.height / 2 - dy / drag.pixels,
            });
        }

        function cancelUncapturedDrag() {
            if (!suppressClick) drag = null;
        }

        function endDrag(event) {
            if (drag?.id !== event.pointerId) return;
            drag = null;
            container.removeAttribute("data-panning");
        }

        function stopDragClick(event) {
            if (!suppressClick) return;
            suppressClick = false;
            event.stopPropagation();
        }

        container.addEventListener("wheel", wheel, { passive: false });
        container.addEventListener("pointerdown", pointerDown);
        container.addEventListener("pointermove", pointerMove);
        container.addEventListener("pointerup", endDrag);
        container.addEventListener("pointerleave", cancelUncapturedDrag);
        container.addEventListener("pointercancel", endDrag);
        container.addEventListener("lostpointercapture", endDrag);
        container.addEventListener("click", stopDragClick, true);
        return () => {
            container.removeEventListener("wheel", wheel);
            container.removeEventListener("pointerdown", pointerDown);
            container.removeEventListener("pointermove", pointerMove);
            container.removeEventListener("pointerup", endDrag);
            container.removeEventListener("pointerleave", cancelUncapturedDrag);
            container.removeEventListener("pointercancel", endDrag);
            container.removeEventListener("lostpointercapture", endDrag);
            container.removeEventListener("click", stopDragClick, true);
            container.removeAttribute("data-zoomed");
            container.removeAttribute("data-panning");
            camera.current = null;
        };
    }, [containerRef, showView, svgMarkup]);

    function setSliderZoom(percent, position) {
        const bounds = camera.current?.bounds;
        if (!bounds) return;
        showView(percent / 100, position ?? { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 });
    }

    return { zoom: Math.round(zoom * 100), setSliderZoom };
}
