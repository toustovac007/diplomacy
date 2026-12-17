import { formatFeedback, useTranslation } from "../../i18n";
import { useEffect, useState } from "react";
import { getGameHistory, getGameHistoryPhase } from "../../services/history";
import GameMap from "./GameBoard";
import historicalOrderLabel, { historicalOrderReason } from "./historicalOrderLabel";
import formatCountryName from "./formatCountryName";
import formatPhaseLabel from "./formatPhaseLabel";

function HistoryPhase({ gameId, phaseId, mapKey, geography, mapInfo }) {
    const { t, i18n } = useTranslation("game");
    const locale = i18n.resolvedLanguage;
    const [data, setData] = useState(null);
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        getGameHistoryPhase(gameId, phaseId, controller.signal)
            .then((result) => {
                if (!controller.signal.aborted) { setData(result); setError(""); }
            })
            .catch((err) => {
                if (!controller.signal.aborted) setError(err.response?.data?.detail || { key: "history.phaseFailed" });
            });
        return () => controller.abort();
    }, [gameId, phaseId, attempt]);
    if (error) return <p role="alert">{formatFeedback(error, t)} <button onClick={() => setAttempt(attempt + 1)}>{t("common:retry")}</button></p>;
    if (!data) return <p>{t("history.loadingPhase")}</p>;
    return <>
        {data.state_available
            ? <GameMap mapKey={mapKey} mapInfo={mapInfo} geography={geography} phaseType="finished" units={data.state.units}
                supplyCenters={data.state.supply_centers} showHistoricalOrders
                historicalOrders={data.orders ?? []} />
            : <p>{t("history.mapUnavailable")}</p>}
        <div className="history-results">
            <h3>{formatPhaseLabel(data.phase, t)}</h3>
            <p>{t("history.resolvedAt", { date: data.phase.resolved_at ? new Date(data.phase.resolved_at).toLocaleString(locale) : "—" })}</p>
            {!data.orders_available ? <p>{t("history.ordersUnavailable")}</p>
                : data.orders.length === 0 ? <p>{t("history.noOrders")}</p>
                    : <ul>{data.orders.map((order, index) => {
                        const reason = historicalOrderReason(order, t, locale);
                        return <li key={`${order.id}-${index}`} style={{ color: order.result === "failed" ? "#b91c1c" : undefined }}>
                            {order.result === "failed" ? "✗" : "✓"} {formatCountryName(order.country, order.country_name, t, locale)}: {historicalOrderLabel(order, t)}
                            {reason && ` (${reason})`}
                        </li>;
                    })}</ul>}
        </div>
    </>;
}

function HistoryBrowser({ gameId, mapKey, geography, mapInfo, timeline }) {
    const { t } = useTranslation("game");
    const [phases, setPhases] = useState(null);
    const [selectedId, setSelectedId] = useState(null);
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        getGameHistory(gameId, controller.signal).then((data) => {
            if (controller.signal.aborted) return;
            setPhases(data.phases);
            setSelectedId(data.phases.at(-1)?.id ?? null);
            setError("");
        }).catch((err) => {
            if (!controller.signal.aborted) setError(err.response?.data?.detail || { key: "history.loadFailed" });
        });
        return () => controller.abort();
    }, [gameId, attempt]);
    if (error) return <p role="alert">{formatFeedback(error, t)} <button onClick={() => setAttempt(attempt + 1)}>{t("common:retry")}</button></p>;
    if (!phases) return <p>{t("history.loading")}</p>;
    if (!phases.length) return <p>{t("history.noPhases")}</p>;
    const index = phases.findIndex((phase) => phase.id === selectedId);
    return <>
        <div className="history-switch">
            <label>{t("history.phaseField")}
                <select value={selectedId} onChange={(event) => setSelectedId(Number(event.target.value))}>
                    {phases.map((phase) => <option key={phase.id} value={phase.id}>{formatPhaseLabel(phase, t)}</option>)}
                </select>
            </label>{" "}
            <button disabled={index <= 0} onClick={() => setSelectedId(phases[index - 1].id)}>{t("history.previous")}</button>{" "}
            <button disabled={index >= phases.length - 1} onClick={() => setSelectedId(phases[index + 1].id)}>{t("history.next")}</button>
            {timeline && phases.length > 1 && <input type="range" min="0" max={phases.length - 1} value={index}
                aria-label={t("history.phaseField")} aria-valuetext={formatPhaseLabel(phases[index], t)}
                onChange={event => setSelectedId(phases[Number(event.target.value)].id)} />}
        </div>
        <HistoryPhase key={selectedId} gameId={gameId} phaseId={selectedId} mapKey={mapKey} mapInfo={mapInfo} geography={geography} />
    </>;
}

export default function GameHistory({ gameId, mapKey, geography, mapInfo, embedded = false, timeline = false }) {
    const { t } = useTranslation("game");
    const [open, setOpen] = useState(false);
    if (embedded) return <section aria-label={t("history.title")}><HistoryBrowser timeline={timeline} gameId={gameId} mapKey={mapKey} mapInfo={mapInfo} geography={geography} /></section>;
    return <section aria-label={t("history.title")}>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? t("history.hide") : t("history.title")}
        </button>
        {open && <HistoryBrowser gameId={gameId} mapKey={mapKey} mapInfo={mapInfo} geography={geography} />}
    </section>;
}
