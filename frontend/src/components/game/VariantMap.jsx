import { useEffect, useId, useRef, useState } from "react";
import historicalOrderLabel from "./historicalOrderLabel";
import "./variantMap.css";

export default function VariantMap({ mapKey, mapInfo, focusMode, phaseType, units = [], myUnits = [], orders = [],
    historicalOrders = [], showHistoricalOrders, ordersLocked, supplyCenters = [], selectedUnit, selectedTarget,
    draftOrderType, coastSelection, buildableCenters = [], onSelectUnit, onProvinceClick, onOrderTypeSelect,
    onBuildTypeSelect, onSupportModeSelect, onCoastSelect }) {
    const [assets, setAssets] = useState(null);
    const [error, setError] = useState("");
    const [zoom, setZoom] = useState(100);
    const background = useRef(null);
    const arrowId = useId().replaceAll(":", "");
    useEffect(() => {
        const abort = new AbortController();
        Promise.all(["json", "svg"].map(async (extension) => {
            const response = await fetch(`/maps/variants/${encodeURIComponent(mapKey)}.${extension}`, {signal: abort.signal});
            if (!response.ok) throw new Error("Mapu se nepodařilo načíst.");
            return extension === "json" ? response.json() : response.text();
        })).then(([data, svg]) => setAssets({data, markup: {__html: svg}})).catch(cause => {
            if (cause.name !== "AbortError") setError("Mapu se nepodařilo načíst. Obnov stránku.");
        });
        return () => abort.abort();
    }, [mapKey]);
    useEffect(() => {
        if (!assets || !background.current) return;
        const owners = new Map(supplyCenters.map(center => [center.province_code, center.owner_country]));
        for (const path of background.current.querySelectorAll('path[data-province][data-terrain="coastal"], path[data-province][data-terrain="inland"]')) {
            const code = path.dataset.province;
            const owner = owners.has(code) ? owners.get(code) : assets.data.geometry.initial_control[code];
            const rgb = assets.data.geometry.country_colors[owner || "neutral"];
            if (rgb) path.setAttribute("fill", `rgb(${rgb.join(",")})`);
        }
    }, [assets, supplyCenters]);
    if (error) return <p role="alert">{error}</p>;
    if (!assets) return <p role="status">Načítám mapu…</p>;
    const {map, geometry} = assets.data;
    const [width, height] = geometry.map_size;
    const position = (code, coast) => geometry.positions[coast ? `${code}/${coast}` : code] ?? geometry.positions[code];
    const color = country => `rgb(${(geometry.country_colors[country || "neutral"] ?? [100, 100, 100]).join(",")})`;
    const active = units.filter(unit => !unit.is_dislodged);
    const selectProvince = (event) => {
        if (ordersLocked || phaseType === "finished") return;
        const node = event.target.closest("[data-province]");
        if (!node) return;
        const code = node.dataset.province;
        const unit = node.dataset.unitId ? units.find(item => String(item.id) === node.dataset.unitId)
            : active.find(item => item.province === code);
        if (unit && myUnits.some(item => item.id === unit.id) && !draftOrderType) onSelectUnit?.(unit);
        else onProvinceClick?.(code, unit);
    };
    const arrows = (rows, history = false) => rows.map((order, index) => {
        const from = position(order.origin, order.origin_coast_code);
        const to = position(order.target_code || order.support_target_code || order.convoy_target_code,
            order.saved_target_coast || order.saved_support_target_coast);
        if (!from) return null;
        const stroke = history ? "#6e5479" : "#7a2430";
        const distance = to ? Math.hypot(to[0] - from[0], to[1] - from[1]) : 0;
        const inset = distance ? Math.min(20, distance / 4) / distance : 0;
        return <g key={`${history}:${order.id ?? index}`} className="variant-map-order">
            <title>{historicalOrderLabel(order)}</title>
            {to && (to[0] !== from[0] || to[1] !== from[1])
                ? <line x1={from[0] + (to[0] - from[0]) * inset} y1={from[1] + (to[1] - from[1]) * inset}
                    x2={to[0] - (to[0] - from[0]) * inset} y2={to[1] - (to[1] - from[1]) * inset} stroke={stroke} strokeWidth="4"
                    strokeDasharray={history || order.order_type === "support" ? "10 5" : undefined} markerEnd={`url(#${arrowId})`} />
                : <circle cx={from[0]} cy={from[1]} r="17" fill="none" stroke={stroke} strokeWidth="3" />}
        </g>;
    });
    const selectedCenter = buildableCenters.find(center => center.code === selectedTarget);
    return <section className={`game-map variant-map${focusMode ? " game-map--focus" : ""}`} aria-label={mapInfo?.name ?? map.name}>
        <div className="variant-map-toolbar">
            <strong>{map.name}</strong>
            <label>Přiblížení <input aria-label="Přiblížení mapy" type="range" min="100" max="400" step="25"
                value={zoom} onChange={event => setZoom(Number(event.target.value))} /></label>
            <button type="button" onClick={() => setZoom(100)}>Celá mapa</button>
        </div>
        <div className="variant-map-viewport">
            <svg viewBox={`0 0 ${width} ${height}`} style={{width: `${zoom}%`}} aria-label={`Herní mapa ${map.name}`}
                onClick={selectProvince} onKeyDown={event => {
                    if (event.key === "Enter" || event.key === " ") {event.preventDefault(); selectProvince(event);}
                }}>
                <defs><marker id={arrowId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M0 0L10 5L0 10Z" fill="#7a2430" /></marker></defs>
                <g ref={background} dangerouslySetInnerHTML={assets.markup} />
                {showHistoricalOrders && arrows(historicalOrders, true)}
                {arrows(orders)}
                {units.map(unit => {
                    const point = position(unit.province, unit.coast);
                    if (!point) return null;
                    const mine = myUnits.some(item => item.id === unit.id);
                    return <g key={unit.id} data-province={unit.province} data-unit-id={unit.id} role="button" tabIndex={0}
                        aria-label={`${unit.unit_type_name ?? unit.unit_type} ${unit.province_name}, ${unit.country_name ?? "Neutrální armáda"}`}
                        className="variant-map-unit" transform={`translate(${point[0]},${point[1]})`} opacity={unit.is_dislodged ? .55 : 1}>
                        <circle r={selectedUnit?.id === unit.id ? 17 : 13} fill={color(unit.country)}
                            stroke={selectedUnit?.id === unit.id ? "#b12635" : mine ? "#fffaf3" : "#172332"} strokeWidth="3" />
                        <text textAnchor="middle" dy="4" fontSize="12" fontWeight="700" fill="#111820">{unit.unit_type === "army" ? "A" : "F"}</text>
                    </g>;
                })}
                {selectedTarget && position(selectedTarget) && <circle cx={position(selectedTarget)[0]} cy={position(selectedTarget)[1]}
                    r="22" fill="none" stroke="#aa8952" strokeWidth="4" pointerEvents="none" />}
            </svg>
        </div>
        {phaseType !== "finished" && <div className="variant-map-controls" aria-label="Rozkazy na mapě">
            {selectedUnit && <>
                <span>{selectedUnit.province_name ?? selectedUnit.province}</span>
                {(phaseType === "movement" ? ["hold", "move", "support", ...(selectedUnit.unit_type === "fleet" && selectedUnit.province_type === "sea" ? ["convoy"] : []),
                    ...(selectedUnit.unit_type === "army" && selectedUnit.province_type === "coastal" ? ["move-convoy"] : []),
                    ...(mapInfo?.transform_units && selectedUnit.province_type === "coastal" && map.provinces.some(row => row[0] === selectedUnit.province && row[3]) ? ["transform"] : [])]
                    : phaseType === "retreat" ? ["retreat", "disband"] : ["disband"]).map(kind =>
                        <button key={kind} type="button" disabled={ordersLocked} onClick={() => onOrderTypeSelect?.(kind)}>
                            {{hold: "HOLD", move: "MOVE", support: "SUPPORT", convoy: "CONVOY", "move-convoy": "MOVE přes konvoj", transform: "Přeměnit A/F", retreat: "RETREAT", disband: "DISBAND"}[kind]}</button>)}
            </>}
            {draftOrderType === "support-mode" && <><button type="button" disabled={ordersLocked} onClick={() => onSupportModeSelect?.("hold")}>Podpořit držení</button>
                <button type="button" disabled={ordersLocked} onClick={() => onSupportModeSelect?.("move")}>Podpořit pohyb</button></>}
            {selectedCenter && <><button type="button" disabled={ordersLocked} onClick={() => onBuildTypeSelect?.("army")}>Postavit armádu</button>
                {selectedCenter.province_type === "coastal" && <button type="button" disabled={ordersLocked} onClick={() => onBuildTypeSelect?.("fleet")}>Postavit flotilu</button>}</>}
            {coastSelection && coastSelection.options.map(coast => <button key={coast} type="button" disabled={ordersLocked}
                onClick={() => onCoastSelect?.(coast)}>Pobřeží {coast.toUpperCase()}</button>)}
            {!selectedUnit && !selectedCenter && <span>Vyber svou jednotku{phaseType === "adjustment" ? " nebo centrum pro stavbu" : " a rozkaz"}.</span>}
        </div>}
    </section>;
}
