import { formatFeedback, useTranslation } from "../../i18n";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import api from "../../services/api";

export default function PhaseReadinessPanel({ gameId, phaseId, deadline, paused, orders, compact, surrenderedCount, onChange, onGameChange }) {
    const { t } = useTranslation("game");
    const [data, setData] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const requests = useRef(null);
    const publish = useEffectEvent((value, pending = false) => onChange({ ...value, pending }));
    const refreshGameIfChanged = useEffectEvent(async (current) => {
        if ((current.paused != null && current.paused !== Boolean(paused))
            || (current.deadline && deadline && Date.parse(current.deadline) !== Date.parse(deadline))
            || current.phase_resolved || current.phase?.id !== phaseId || current.game_status !== "active"
            || (current.surrendered_count != null && current.surrendered_count !== surrenderedCount)) {
            await onGameChange();
        }
    });

    useEffect(() => {
        const controller = new AbortController();
        let running = false;
        let queuedReady;
        let terminal = false;
        let current = null;
        async function request(ready) {
            if (terminal || controller.signal.aborted) return;
            const changing = typeof ready === "boolean";
            if (running) {
                // A click during a slow poll must not silently disappear.
                if (changing && queuedReady === undefined) {
                    queuedReady = ready;
                    setBusy(true);
                    publish(current, true);
                }
                return;
            }
            running = true;
            if (changing) { setBusy(true); publish(current, true); }
            try {
                const url = `games/${gameId}/readiness/`;
                const config = { signal: controller.signal };
                const response = changing ? await api.post(url, { ready }, config) : await api.get(url, config);
                if (controller.signal.aborted) return;
                current = response.data;
                setData(current);
                setError("");
                publish(current);
                await refreshGameIfChanged(current);
                terminal = current.game_status === "finished";
            } catch (failure) {
                if (!controller.signal.aborted) {
                    setError(failure.response?.data?.detail || { key: "readiness.updateFailed" });
                    publish(current);
                }
            } finally {
                running = false;
                if (!controller.signal.aborted) setBusy(false);
                if (queuedReady !== undefined) {
                    const next = queuedReady;
                    queuedReady = undefined;
                    // Never apply a queued click to a different/new phase.
                    if (current?.phase?.id === phaseId && !current.phase_resolved) request(next);
                }
            }
        }
        requests.current = request;
        request();
        const timer = setInterval(() => request(), 10000);
        return () => { controller.abort(); clearInterval(timer); requests.current = null; };
    }, [gameId, phaseId]);

    // Refresh own missing-order/build counts after an order save or cancellation.
    useEffect(() => { requests.current?.(); }, [orders]);

    return <section className="game-card phase-readiness" data-ready={data?.is_ready}
        data-complete={!!data && !data.missing_order_count && !data.builds_remaining && !data.disbands_remaining} aria-label={t("readiness.label")}>
        <h3>{t("readiness.title")}</h3>
        {error && <p role="alert">{formatFeedback(error, t)}</p>}
        {!data ? <p>{t("readiness.loading")}</p> : data.phase?.id === phaseId && <>
            {!data.readiness_supported ? <p>{t("readiness.retreatAuto")}</p> : <>
                <p>{t(compact ? "readiness.countShort" : "readiness.count", { ready: data.ready_count ?? "", required: data.required_count ?? "" })}</p>
                {!data.is_required ? <p>{t("readiness.noOrders")}</p> : <>
                    {data.is_ready ? <p>{t("readiness.ready")}</p> : <>
                        {data.missing_order_count > 0 && <p>{t(compact ? "readiness.missingShort" : "readiness.missingOrders", { units: data.missing_order_count ?? "" })}</p>}
                        {data.builds_remaining > 0 && <p>{t("readiness.buildsAvailable", { units: data.builds_remaining ?? "" })}</p>}
                        {data.disbands_remaining > 0 && <p>{t("readiness.disbandsRequired")}</p>}
                    </>}
                    <button type="button" className={!data.is_ready ? "game-button--primary" : undefined} disabled={busy || (!data.is_ready && data.disbands_remaining > 0)}
                        onClick={() => requests.current?.(!data.is_ready)}>
                        {busy ? t("dashboard:notifications.saving") : data.is_ready ? t("readiness.editOrders") : t("readiness.markReady")}
                    </button>
                </>}
            </>}
        </>}
    </section>;
}
