import { useEffect, useRef, useState } from "react";
import { useTranslation } from "../../i18n";
import historicalOrderLabel from "./historicalOrderLabel";

const ship = "M3 13h18l-3 5H6z M8 13V9h8v4 M12 9V7 M2 21q2.5-2 5 0t5 0 5 0 5 0";
const paths = {
    convoy: ship,
    viaConvoy: ship + " M3 8Q10 -3 21 6 M20 1l1 5-5 .5",
    transform: "M3 7h18l-4-4 M21 17H3l4 4",
    game: "M9 5H5v16h14V5h-4 M9 3h6v4H9z M8 12h8 M8 16h6",
    diplomacy: "M2 5h20v14H2z M2 6l10 8L22 6",
    overview: "M3 21v-7h4v7z M10 21V9h4v12z M17 21V3h4v18z",
    history: "M3 10a9 9 0 1 1 1 7 M3 4v6h6 M12 7v6l4 2",
    enter: "M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6",
    exit: "M9 3v6H3 M15 3v6h6 M15 21v-6h6 M9 21v-6H3",
    trash: "M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
    hold: "M12 2l8 3v6q0 7-8 11Q4 18 4 11V5z",
    move: "M2 12h19 M14 5l7 7-7 7",
    support: "M3 18L15 6 M8 6h7v7 M10 20L21 9 M17 9h4v4",
    clock: "M12 7v5l4 2 M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0",
};

export function DeskIcon({ name }) {
    return <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={paths[name]} />
    </svg>;
}

export function TurnClock({ deadline }) {
    const { t, i18n } = useTranslation("game");
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 15000);
        return () => clearInterval(timer);
    }, []);
    const date = new Date(deadline);
    const minutes = Math.ceil((date.getTime() - now) / 60000);
    if (!deadline || !Number.isFinite(minutes)) return null;
    const locale = i18n.resolvedLanguage;
    return <div className="desk-clock" data-urgent={minutes <= 60}>
        <DeskIcon name="clock" />
        <time dateTime={deadline} title={date.toLocaleString(locale)}>
            {date.toLocaleString(locale, { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })}
        </time>
        <b title={t("desk.remaining")}>{minutes <= 0 ? t("desk.expired") : t("desk.left", { hours: Math.floor(minutes / 60), minutes: minutes % 60 })}</b>
    </div>;
}

export function UnitOrders({ units, allUnits, transformUnits, orders, selected, locked, saving, compact, onPick, onCancelOrder, onCollapse, onType }) {
    const { t } = useTranslation("game");
    const [pendingOnly, setPendingOnly] = useState(false);
    const saved = new Map(orders.map(order => [order.saved_unit_id, order]));
    const pending = units.filter(unit => !saved.has(unit.id));
    const showPending = pendingOnly && pending.length > 0;
    const next = pending.length ? pending[(pending.findIndex(unit => unit.id === selected?.id) + 1) % pending.length] : null;
    if (!units.length) return <p>{t("units.none")}</p>;
    return <div className="desk-orders">
        <h2>{t("desk.units")} <span>{units.length - pending.length} / {units.length}</span></h2>
        <progress value={units.length - pending.length} max={units.length} aria-label={t("desk.orders")} />
        <div className="desk-filter">
            <button aria-pressed={!showPending} onClick={() => setPendingOnly(false)}>{t("desk.all")}</button>
            <button aria-pressed={showPending} disabled={!pending.length} onClick={() => setPendingOnly(true)}>
                {t("desk.missing")} · {pending.length}
            </button>
        </div>
        {!locked && next && <button className="desk-next" aria-label={t("desk.next")} title={t("desk.next")} disabled={saving} onClick={() => onPick(next)}>
            {t(compact ? "desk.nextShort" : "desk.next")} →
        </button>}
        {(showPending ? pending : units).map(unit => {
            const order = saved.get(unit.id);
            const open = selected?.id === unit.id && !locked;
            return <div key={unit.id} className="desk-unit" data-open={open} data-signal={order?.result_reason === "gunboat_signal"}>
                <button disabled={saving} onClick={() => open ? onCollapse() : onPick(unit)} aria-expanded={open}>
                    <b>{unit.unit_type === "army" ? "A" : "F"}</b>
                    <span>{unit.province_name || unit.province_code}{unit.coast && " / " + unit.coast.toUpperCase()}
                        {order && <small>{historicalOrderLabel({ ...order, unit_type: unit.unit_type,
                            origin: unit.province_code, origin_coast_code: unit.coast,
                            supported_unit_type: order.supported_unit_type ?? allUnits.find(other =>
                                other.province_code === order.supported_origin)?.unit_type }, t)}</small>}
                        {order?.result_reason === "gunboat_signal" && <small>{t("orders:signal")}</small>}
                    </span>
                    <i data-saved={!!order} aria-label={order ? t("desk.saved") : t("desk.missing")}>{order ? "✓" : "○"}</i>
                    {open ? "⌄" : "›"}
                </button>
                {order && !locked && <button className="desk-remove" disabled={saving}
                    title={t("orders:remove")} aria-label={t("orders:remove") + " · " + unit.province_name}
                    onClick={() => onCancelOrder(order.id)}>
                    <DeskIcon name="trash" />
                </button>}
                {open && <div className="desk-types">
                    {["hold", "move", "support"].map(type => <button key={type} disabled={saving}
                        onClick={() => onType(type)}><DeskIcon name={type} />{t("desk." + type)}</button>)}
                    {unit.unit_type === "fleet" && unit.province_type === "sea" &&
                        <button disabled={saving} onClick={() => onType("convoy")}><DeskIcon name="convoy" />{t("desk.convoy")}</button>}
                    {unit.unit_type === "army" && unit.province_type === "coastal" &&
                        <button disabled={saving} onClick={() => onType("move-convoy")}>
                            <DeskIcon name="viaConvoy" />
                            <span className="desk-via-convoy">{t("desk.viaConvoy")}</span>
                        </button>}
                    {transformUnits && unit.province_type === "coastal" && unit.is_supply_center &&
                        <button disabled={saving} onClick={() => onType("transform")}><DeskIcon name="transform" />{t("desk.transform")}</button>}
                </div>}
            </div>;
        })}
    </div>;
}

export function PanelTools({ title, expanded, onExpand, onClose, floating, panelRef }) {
    const { t } = useTranslation("game");
    const drag = useRef(null);
    function start(event) {
        if (!floating || event.button !== 0) return;
        const rect = panelRef.current.getBoundingClientRect();
        drag.current = { x: event.clientX - rect.x, y: event.clientY - rect.y };
        event.currentTarget.setPointerCapture(event.pointerId);
    }
    function move(event) {
        if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const panel = panelRef.current;
        const area = panel.parentElement.getBoundingClientRect();
        const x = Math.max(0, Math.min(event.clientX - area.x - drag.current.x, area.width - panel.offsetWidth));
        const y = Math.max(0, Math.min(event.clientY - area.y - drag.current.y, area.height - panel.offsetHeight));
        panel.style.setProperty("--panel-x", x + "px");
        panel.style.setProperty("--panel-y", y + "px");
    }
    return <div className="desk-tools">
        <strong onPointerDown={start} onPointerMove={move} data-draggable={floating}>{title}</strong>
        <button title={t(expanded ? "desk.shrink" : "desk.expand")} onClick={onExpand}>
            <DeskIcon name={expanded ? "exit" : "enter"} />
        </button>
        <button title={t("desk.close")} onClick={onClose}>×</button>
    </div>;
}
