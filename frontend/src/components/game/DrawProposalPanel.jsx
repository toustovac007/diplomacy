import { formatFeedback, useTranslation } from "../../i18n";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { cancelDraw, getCurrentDraw, proposeDraw, voteDraw } from "../../services/draws";
import formatCountryName from "./formatCountryName";

export default function DrawProposalPanel({ gameId, currentPlayer, onGameFinished }) {
    const { t, i18n } = useTranslation("game");
    const playerName = ({ country, country_name, username }) =>
        `${formatCountryName(country, country_name, t, i18n.resolvedLanguage)} — ${username}`;
    const [data, setData] = useState(null);
    const [editing, setEditing] = useState(false);
    const [selected, setSelected] = useState([currentPlayer.id]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");
    const inFlight = useRef(false);
    const version = useRef(0);
    const pollFinished = useEffectEvent(() => onGameFinished());

    useEffect(() => {
        let disposed = false;
        let polling = false;
        const controller = new AbortController();
        const load = async () => {
            if (polling || inFlight.current || document.visibilityState === "hidden") return;
            polling = true;
            const requestVersion = version.current;
            try {
                const response = await getCurrentDraw(gameId, controller.signal);
                if (disposed || requestVersion !== version.current) return;
                setData(response);
                if (response.game_status === "finished") {
                    await pollFinished();
                }
            } catch (err) {
                if (!disposed) setError(err.response?.data?.detail || { key: "draw.loadFailed" });
            } finally { polling = false; }
        };
        void load();
        const timer = setInterval(() => { void load(); }, 10000);
        return () => { disposed = true; controller.abort(); clearInterval(timer); };
    }, [gameId]);

    const act = async (request) => {
        if (inFlight.current) return;
        inFlight.current = true;
        version.current += 1;
        setBusy(true); setError(""); setMessage("");
        try {
            const response = await request();
            setData((previous) => ({ ...previous, ...response, proposal: response.proposal?.status === "open" ? response.proposal : null }));
            setEditing(false);
            setSelected([currentPlayer.id]);
            if (response.game_status === "finished") await onGameFinished();
            else if (response.proposal?.status === "rejected") setMessage({ key: "draw.rejected" });
            else if (response.proposal?.status === "cancelled") setMessage({ key: "draw.cancelled" });
        } catch (err) {
            setError(err.response?.data?.detail || { key: "draw.saveFailed" });
        } finally { inFlight.current = false; setBusy(false); }
    };

    const proposal = data?.proposal;
    const isProposer = proposal?.proposer.id === currentPlayer.id;
    const survivors = data?.surviving_players ?? [];
    const canPropose = survivors.some((player) => player.id === currentPlayer.id);
    const ballot = proposal?.voters.find(({ player }) => player.id === currentPlayer.id);
    const validSelected = selected.filter((id) => survivors.some((player) => player.id === id));

    return <section className="draw-panel" data-vote={!!proposal} aria-labelledby="draw-title">
        <h2 id="draw-title">{t("draw.title")}</h2>
        {error && <p role="alert">{formatFeedback(error, t)}</p>}
        {message && <p role="status">{formatFeedback(message, t)}</p>}
        {!data ? <p>{t("draw.loading")}</p> : proposal ? <>
            <h3>{t("draw.proposal")}</h3>
            <p>{t("draw.proposer", { name: playerName(proposal.proposer) ?? "" })}</p>
            <p>{t("draw.proposedWinners", { names: proposal.participants.map(playerName).join(", ") ?? "" })}</p>
            <p>{t("draw.approvalRequired")}</p>
            <ul>{proposal.voters.map(({ player, vote }) => <li key={player.id}>
                {vote === "accept" ? "✓" : vote === "reject" ? "✗" : "?"} {playerName(player)} — {vote === "accept" ? t("draw.votes.accept") : vote === "reject" ? t("draw.votes.reject") : t("draw.votes.pending")}
            </li>)}</ul>
            <div className="draw-actions">
                {ballot && !isProposer && <>
                    <button disabled={busy} onClick={() => act(() => voteDraw(gameId, proposal.id, "accept"))}>{t("draw.accept")}</button>
                    <button disabled={busy} onClick={() => act(() => voteDraw(gameId, proposal.id, "reject"))}>{t("draw.reject")}</button>
                </>}
                {isProposer && <button disabled={busy} onClick={() => act(() => cancelDraw(gameId, proposal.id))}>{t("draw.cancel")}</button>}
            </div>
        </> : canPropose ? <>
            <button disabled={busy} onClick={() => setEditing(!editing)}>{t("draw.open")}</button>
            {editing && <form onSubmit={(event) => { event.preventDefault(); void act(() => proposeDraw(gameId, validSelected)); }}>
                <fieldset disabled={busy}><legend>{t("draw.winners")}</legend>
                    {survivors.map((player) => <label key={player.id}>
                        <input type="checkbox" checked={selected.includes(player.id)} disabled={player.id === currentPlayer.id}
                            onChange={(event) => setSelected(event.target.checked ? [...selected, player.id] : selected.filter((id) => id !== player.id))} />
                        {playerName(player)}
                    </label>)}
                    <button disabled={busy || validSelected.length < 2} type="submit">{t("draw.submit")}</button>
                </fieldset>
            </form>}
        </> : <p>{t("draw.eliminated")}</p>}
    </section>;
}
