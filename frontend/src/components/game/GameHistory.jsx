import { formatFeedback, useTranslation } from "../../i18n";
import { useEffect, useState } from "react";
import { getGameHistory, getGameHistoryPhase } from "../../services/history";
import { Trends } from "./GameTrends";
import GameMap from "./GameBoard";
import historicalOrderLabel, { historicalOrderReason } from "./historicalOrderLabel";
import formatCountryName from "./formatCountryName";
import formatPhaseLabel from "./formatPhaseLabel";

export function PhaseSummary({ data, country }) {
    const { t } = useTranslation("game");
    const mine = (data.orders ?? []).filter(o => country && o.country === country && !o.is_default);
    const centers = data.centers;
    const before = centers?.before?.[country]?.centers ?? 0;
    const after = centers?.after?.[country]?.centers ?? 0;
    const owner = code => code || t("history.neutral");
    if (!centers && !mine.length) return null;
    return <div className="phase-summary">
        {mine.length > 0 && <strong>{t("history.success", {
            total: mine.length, passed: mine.filter(o => o.result === "success").length,
        })}</strong>}
        {mine.filter(o => o.result === "failed").map((order, i) =>
            <div key={i}>{historicalOrderLabel(order, t)} — {historicalOrderReason(order, t) || t("history.failed")}</div>)}
        {country && centers && <div>{t("history.centers")} {centers.before && <>{before} → </>}{after}</div>}
        {centers?.changes.map(change =>
            <div key={change.code} className={country && change.after === country ? "gain" : country && change.before === country ? "loss" : ""}>
                <b>{change.name || change.code}</b> · {owner(change.before)} → {owner(change.after)}
            </div>)}
    </div>;
}

function HistoryPhase({ children, country, onReady, onFailure, gameId, phaseId, mapKey, geography, mapInfo }) {
    const { t, i18n } = useTranslation("game");
    const locale = i18n.resolvedLanguage;
    const [data, setData] = useState(null);
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        getGameHistoryPhase(gameId, phaseId, controller.signal)
            .then((result) => {
                if (!controller.signal.aborted) { setData(result); setError(""); onReady(phaseId); }
            })
            .catch((err) => {
                if (!controller.signal.aborted) {
                    onFailure(false);
                    setError(err.response?.data?.detail || { key: "history.phaseFailed" });
                }
            });
        return () => controller.abort();
    }, [gameId, phaseId, attempt, onReady, onFailure]);
    if (error) return <p role="alert">{formatFeedback(error, t)} <button onClick={() => setAttempt(attempt + 1)}>{t("common:retry")}</button></p>;
    if (!data) return <p>{t("history.loadingPhase")}</p>;
    return <>
        {data.state_available
            ? <GameMap mapKey={mapKey} mapInfo={mapInfo} geography={geography} phaseType="finished" units={data.state.units}
                changedCenters={data.centers?.changes} supplyCenters={data.state.supply_centers} showHistoricalOrders
                historicalOrders={data.orders ?? []} />
            : <p>{t("history.mapUnavailable")}</p>}
        <div className="history-results">
            {children}
            <h3>{formatPhaseLabel(data.phase, t)}</h3>
            <p>{t("history.resolvedAt", { date: data.phase.resolved_at ? new Date(data.phase.resolved_at).toLocaleString(locale) : "—" })}</p>
            <PhaseSummary data={data} country={country} />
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

function HistoryBrowser({ game, gameId, mapKey, geography, mapInfo, active, country }) {
    const { t } = useTranslation("game");
    const [phases, setPhases] = useState(null);
    const [selectedId, setSelectedId] = useState(null);
    const [ready, setReady] = useState(null);
    const [showStats, setShowStats] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const [playing, setPlaying] = useState(false);
    const [delay, setDelay] = useState(2000);
    const index = phases?.findIndex(phase => phase.id === selectedId) ?? -1;
    useEffect(() => {
        if (!expanded || !active) return;
        const escape = event => { if (event.key === "Escape") setExpanded(false); };
        window.addEventListener("keydown", escape);
        return () => window.removeEventListener("keydown", escape);
    }, [expanded, active]);
    function select(id) {
        setPlaying(false);
        setSelectedId(id);
    }
    useEffect(() => {
        if (!active || !playing || ready !== selectedId || index < 0) return;
        const timer = setTimeout(() => {
            const next = phases[index + 1];
            if (next) setSelectedId(next.id);
            if (index + 2 >= phases.length) setPlaying(false);
        }, delay);
        return () => clearTimeout(timer);
    }, [active, playing, ready, selectedId, index, phases, delay]);
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        getGameHistory(gameId, controller.signal, true).then((data) => {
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

    return <div className={expanded && active ? "replay-expanded" : "replay-inline"}>
        <div className="history-switch">
            <button type="button" aria-pressed={expanded} onClick={() => setExpanded(!expanded)}>
                {t(expanded ? "replayClose" : "replayOpen")}
            </button>
            <label>{t("history.phaseField")}
                <select value={selectedId} onChange={(event) => select(Number(event.target.value))}>
                    {phases.map((phase) => <option key={phase.id} value={phase.id}>{formatPhaseLabel(phase, t)}</option>)}
                </select>
            </label>{" "}
            <button disabled={index <= 0} onClick={() => select(phases[index - 1].id)}>{t("history.previous")}</button>{" "}
            <button disabled={index >= phases.length - 1} onClick={() => select(phases[index + 1].id)}>{t("history.next")}</button>
            {phases.length > 1 && <>
                <button className="history-play" onClick={() => {
                    if (!playing && index === phases.length - 1) setSelectedId(phases[0].id);
                    setPlaying(!playing);
                }}>{playing ? t("history.pause") : t("history.play")}</button>
                <select aria-label={t("history.speed")} value={delay} onChange={e => setDelay(Number(e.target.value))}>
                    {[4000, 2000, 1000, 500].map(ms => <option key={ms} value={ms}>{2000 / ms}×</option>)}
                </select>
                <span>{index + 1} / {phases.length}</span>
                <input type="range" min="0" max={phases.length - 1} value={index}
                aria-label={t("history.phaseField")} aria-valuetext={formatPhaseLabel(phases[index], t)}
                onChange={event => select(phases[Number(event.target.value)].id)} /></>}
        </div>
        <HistoryPhase country={country} onReady={setReady} onFailure={setPlaying} key={selectedId} gameId={gameId} phaseId={selectedId} mapKey={mapKey} mapInfo={mapInfo} geography={geography}>
        {game && <details open={showStats} className="replay-trends" onToggle={event => setShowStats(event.currentTarget.open)}>
            <summary>{t("replayStats")}</summary>
            {showStats && active && <Trends game={game} phases={phases} replayIndex={index} onSeek={i => select(phases[i].id)} />}
        </details>}
        </HistoryPhase>
    </div>;
}

export default function GameHistory({ game, gameId, mapKey, geography, mapInfo, embedded = false, active = true, country }) {
    const { t } = useTranslation("game");
    const [open, setOpen] = useState(false);
    if (embedded) return <section aria-label={t("history.title")}><HistoryBrowser game={game} active={active} country={country} gameId={gameId} mapKey={mapKey} mapInfo={mapInfo} geography={geography} /></section>;
    return <section aria-label={t("history.title")}>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? t("history.hide") : t("history.title")}
        </button>
        {open && <HistoryBrowser game={game} active country={country} gameId={gameId} mapKey={mapKey} mapInfo={mapInfo} geography={geography} />}
    </section>;
}
