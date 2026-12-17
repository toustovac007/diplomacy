import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import api from "../services/api";
import { useTranslation } from "../i18n";
import DashboardIcon from "../components/DashboardIcon";
import { categories, changed, diagnostics, failure } from "./fields";
import "./feedback.css";

export function Diagnostics({ info }) {
    const { t } = useTranslation("feedback");
    return <details className="fb-diagnostics">
        <summary>{t("diagnostics")}</summary>
        <dl>{Object.entries(info).map(([key, value]) => <div key={key}>
            <dt>{t("info." + key)}</dt><dd>{key === "device" ? t(value) : value}</dd>
        </div>)}</dl>
    </details>;
}

export default function ReportForm({ kind, game, onSent }) {
    const { t } = useTranslation("feedback");
    const [games, setGames] = useState([]);
    const [gameId, setGameId] = useState(String(game?.id ?? ""));
    const [gamesFailed, setGamesFailed] = useState(false);
    const [info] = useState(diagnostics);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [files, setFiles] = useState([]);
    useEffect(() => {
        if (game) return;
        const controller = new AbortController();
        api.get("games/", { signal: controller.signal }).then(({ data }) => setGames(data))
            .catch(() => { if (!controller.signal.aborted) setGamesFailed(true); });
        return () => controller.abort();
    }, [game]);
    const selected = game ?? games.find(item => String(item.id) === gameId);
    const phase = selected?.current_phase;
    const invalid = files.length > 3 || files.some(file => file.size > 5 * 1024 * 1024 ||
        !["image/jpeg", "image/png", "image/webp"].includes(file.type));

    async function submit(event) {
        event.preventDefault();
        if (busy || invalid) return;
        const data = new window.FormData(event.currentTarget);
        data.set("kind", kind);
        if (!data.get("title").trim() || !data.get("description").trim()) {
            setError("required");
            return;
        }
        if (gameId) data.set("game_id", gameId);
        for (const [field, value] of Object.entries(info)) data.set(field, value);
        files.forEach(file => data.append("images", file));
        setBusy(true);
        setError("");
        try {
            const result = await api.post("feedback/", data, { timeout: 60000 });
            changed();
            onSent(result.data.id);
        } catch (reason) {
            setError(failure(reason));
        } finally {
            setBusy(false);
        }
    }

    return <form className="fb-form" onSubmit={submit}>
        <label>{t("titleField")}<input name="title" required maxLength={120} placeholder={t(kind + "Example")} /></label>
        <div className="fb-pair">
            <label>{t("category")}<select name="category" required defaultValue="">
                <option value="" disabled>{t("choose")}</option>
                {categories.map(key => <option key={key} value={key}>{t("categories." + key)}</option>)}
            </select></label>
            {game ? <div>{t("game")}<strong className="fb-game">{game.name}</strong></div> :
                <label>{t("game")}<select value={gameId} onChange={event => setGameId(event.target.value)}>
                    <option value="">{t("none")}</option>
                    {games.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select></label>}
        </div>
        {gamesFailed && <small>{t("gamesFailed")}</small>}
        <label>{t("description")}<textarea name="description" rows={5} maxLength={5000} required
            placeholder={t(kind + "Prompt")} /></label>
        {kind === "bug" && <div className="fb-pair">
            <label>{t("steps")}<textarea name="steps" maxLength={2500} rows={3} placeholder={t("optional")} /></label>
            <label>{t("expected")}<textarea name="expected" maxLength={1500} rows={3} placeholder={t("optional")} /></label>
        </div>}
        <label>{t("images")}<input type="file" multiple accept="image/png,image/jpeg,image/webp"
            onChange={event => { setFiles([...event.target.files]); setError(""); }} /></label>
        <small>{t("imageHelp")}</small>
        <Diagnostics info={{ ...info, ...(selected && {game_id: selected.id, map: selected.map_key || "standard"}),
            ...(phase && { year: phase.year, season: phase.season, phase: phase.phase_type }) }} />
        <small>{t("privacy")}</small>
        {(invalid || error) && <p role="alert">{t(invalid ? "invalidImage" : error)}</p>}
        <button className="fb-primary" type="submit" disabled={busy || invalid}>{t(busy ? "sending" : "submit")}</button>
    </form>;
}

export function GameReport({ game }) {
    const { t } = useTranslation("feedback");
    const dialog = useRef(null);
    const [open, setOpen] = useState(false);
    const [sent, setSent] = useState(null);
    return <>
        <button className="fb-report" type="button" onClick={() => {
            setOpen(true);
            setSent(null);
            dialog.current.showModal();
        }}>{t("bug")}</button>
        {createPortal(<dialog className="fb-dialog fb-card" ref={dialog} aria-label={t("bug")}
            onClose={() => setOpen(false)} onKeyDown={event => event.stopPropagation()}>
            <div className="fb-line"><h2>{t("bug")}</h2>
                <button type="button" aria-label={t("dashboard:menu.close")} onClick={() => dialog.current.close()}>
                    <DashboardIcon name="close" />
                </button>
            </div>
            {sent ? <p role="status">{t("sent")} <Link to={"/feedback/mine/" + sent}>#{sent}</Link></p> :
                open && <ReportForm kind="bug" game={game} onSent={setSent} />}
        </dialog>, document.body)}
    </>;
}
