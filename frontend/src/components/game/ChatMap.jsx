import { useEffect, useRef, useState } from "react";
import { useTranslation } from "../../i18n";
import GameBoard from "./GameBoard";

const limit = 12;

// Plain text keeps plans readable in older clients. Never interpret arbitrary markup.
function parsePlan(value, provinces) {
    const parts = value.slice(2, -2).split(",").map(pair => pair.split(">"));
    if (parts.length > limit || !parts.flat().every(code => Object.hasOwn(provinces, code))) return null;
    if (parts.length === 1 && parts[0].length === 1) return { point: parts[0][0], arrows: [] };
    if (!parts.every(([a, b, ...rest]) => b && a !== b && !rest.length)) return null;
    return { point: "", arrows: parts };
}

export function ChatText({ text, provinces, onView }) {
    const { t } = useTranslation("game");
    if (!provinces) return text;
    return text.split(/(\[\[[A-Z0-9_,>.-]+\]\])/g).map((part, i) => {
        const plan = i % 2 && parsePlan(part, provinces);
        if (!plan) return part;
        return <button key={i} type="button" className="chat-map-link" onClick={() => onView(plan)}>
            {plan.point ? provinces[plan.point].name || plan.point :
                t("chat.plan") + " · " + plan.arrows.map(pair => pair.join(" → ")).join(", ")}
        </button>;
    });
}

export function ChatMap({ game, plan, onClose, onInsert, remaining }) {
    const { t } = useTranslation("game");
    const dialog = useRef(null);
    const [point, setPoint] = useState(plan.point);
    const [arrows, setArrows] = useState(plan.arrows);
    const provinces = game.geography.provinces;
    const editing = plan.editing && game.status === "active";
    const name = code => provinces[code]?.name || code;
    const token = "[[" + (point || arrows.map(pair => pair.join(">")).join(",")) + "]]";
    useEffect(() => {
        const node = dialog.current;
        node.showModal();
        return () => node.close();
    }, []);
    function pick(code) {
        if (!editing || !Object.hasOwn(provinces, code) || arrows.length >= limit) return;
        if (!point) setPoint(code);
        else {
            if (point !== code) setArrows([...arrows, [point, code]]);
            setPoint("");
        }
    }
    const orders = arrows.map(([origin, target_code], id) => ({ id, order_type: "move", origin, target_code }));
    return <dialog ref={dialog} className="chat-map-dialog" aria-label={t("chat.plan")}
        onCancel={onClose}>
        <header><strong>{t("chat.plan")}</strong>
            <button type="button" onClick={onClose}>{t("chat.closeMap")} ×</button>
        </header>
        <p>{t(editing ? "chat.drawHint" : "chat.previewHint")}</p>
        <GameBoard mapKey={game.map_key} mapInfo={game.map_info} geography={game.geography}
            units={game.units} supplyCenters={game.supply_centers} orders={orders}
            selectedTarget={point} ordersLocked={!editing} draftOrderType={editing ? "plan" : null}
            onProvinceClick={pick} />
        <footer>
            <div>{arrows.map(([a,b]) => name(a) + " → " + name(b)).join(", ")}
                {point && <strong> {name(point)}</strong>}</div>
            {editing && <>
                <button type="button" disabled={!point && !arrows.length}
                    onClick={() => point ? setPoint("") : setArrows(arrows.slice(0,-1))}>{t("chat.undo")}</button>
                <button type="button" disabled={Boolean(point) === Boolean(arrows.length) || token.length > remaining}
                    onClick={() => onInsert(token)}>{t("chat.insert")}</button>
                {token.length > remaining && <span role="alert">{t("chat.tooLong")}</span>}
            </>}
        </footer>
    </dialog>;
}
