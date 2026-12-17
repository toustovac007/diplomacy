import { useState } from "react";
import { useTranslation } from "../i18n";
import api from "../services/api";
import { changed } from "./fields";

function draft(ticket, t) {
    const parts = ["description", "steps", "expected"].filter(field => ticket[field])
        .map(field => "### " + t(field) + "\n" + ticket[field]);
    const technical = ["map", "year", "season", "phase", "browser", "system", "device", "viewport", "build"]
        .filter(key => ticket.diagnostics[key])
        .map(key => "- " + t("info." + key) + " · " + ticket.diagnostics[key]);
    if (technical.length) parts.push("### " + t("diagnostics") + "\n" + technical.join("\n"));
    parts.push(t("gh.reference", { id: ticket.id }));
    return parts.join("\n\n");
}

export default function GitHubPanel({ ticket, endpoint, onChange, dirty, saving, busy, setBusy }) {
    const { t } = useTranslation("feedback");
    const gh = ticket.github;
    const [mode, setMode] = useState("");
    const [title, setTitle] = useState(() => (ticket.kind === "bug" ? "[BUG] " : "[IDEA] ") + ticket.title);
    const [body, setBody] = useState(() => draft(ticket, t));
    const [checked, setChecked] = useState(false);
    const [error, setError] = useState("");
    const [pending, setPending] = useState(gh.pending);
    const [success, setSuccess] = useState(false);
    const base = "https://github.com/" + gh.repository + "/issues";
    const blocked = dirty || saving || busy;

    async function send(action, form) {
        if (blocked || (action === "create" && !checked)) return;
        const payload = { action, updated: ticket.updated };
        if (action === "create") Object.assign(payload, { title, body, approved: checked, retry: pending });
        if (action === "link") Object.assign(payload, {
            number: Number(form.elements.number.value), duplicate: form.elements.duplicate.checked,
        });
        setBusy(true);
        setError("");
        setSuccess(false);
        try {
            const result = await api.post(endpoint + "github/", payload, { timeout: 55000 });
            onChange(result.data);
            setMode("");
            setSuccess(true);
            setPending(false);
            changed();
        } catch (reason) {
            const code = reason.response?.data?.detail;
            if (code === "pending" || (!reason.response && action === "create")) {
                setPending(true);
                setChecked(false);
                setError("pending");
            } else {
                setError(["conflict", "linked", "disabled"].includes(code) ? code : "failed");
            }
        } finally {
            setBusy(false);
        }
    }

    return <section className="fb-github">
        <h3>GitHub Issues</h3>
        <a href={gh.number ? base + "/" + gh.number : base} target="_blank" rel="noreferrer">
            {gh.repository}{gh.number && " #" + gh.number} ↗
        </a>
        {gh.duplicate && <p>{t("gh.duplicateInfo")}</p>}
        {!gh.configured ? <p>{t("gh.disabled")}</p> : !gh.duplicate && <>
            {dirty && <p>{t("gh.dirty")}</p>}
            {gh.number ? <>
                {gh.error && <p role="alert">{t("gh.partial")}</p>}
                <button type="button" disabled={blocked} onClick={() => send("sync")}>{t("gh.sync")}</button>
            </> : <>
                <div className="fb-gh-actions">
                    {["create", "link"].map(action => <button key={action} type="button" disabled={blocked}
                        aria-pressed={mode === action} onClick={() => {
                            setMode(mode === action ? "" : action);
                            setError("");
                            setChecked(false);
                        }}>{t("gh." + action)}</button>)}
                </div>
                {pending && <p role="alert">{t("gh.pending")}</p>}
                {mode && <form className="fb-form" onSubmit={event => {
                    event.preventDefault();
                    send(mode, event.currentTarget);
                }}>
                    {mode === "create" ? <>
                        <p className="fb-private">{t("gh.notice")}</p>
                        <label>{t("gh.title")}<input value={title} required maxLength={180}
                            onChange={event => { setTitle(event.target.value); setChecked(false); }} /></label>
                        <label>{t("gh.body")}<textarea value={body} rows={11} maxLength={16000} required
                            onChange={event => { setBody(event.target.value); setChecked(false); }} /></label>
                        <div className="fb-gh-labels">{gh.labels.map(name => <span key={name}>{name}</span>)}</div>
                        <label className="fb-gh-check"><input type="checkbox" required checked={checked}
                            onChange={event => setChecked(event.target.checked)} />{t("gh.approve")}</label>
                    </> : <>
                        <label>{t("gh.number")}<input type="number" min="1" max="2147483647" name="number" required /></label>
                        <label className="fb-gh-check"><input type="checkbox" name="duplicate"
                            defaultChecked={ticket.state === "duplicate"} />{t("gh.duplicate")}</label>
                        <small>{t("gh.linkHelp")}</small>
                    </>}
                    <button className="fb-primary" disabled={blocked || (mode === "create" && !checked)}>
                        {t(mode === "create" ? "gh.publish" : "gh.connect")}
                    </button>
                </form>}
            </>}
            {busy && <p role="status">{t("gh.working")}</p>}
            {success && !gh.error && <p role="status">{t("gh.success")}</p>}
            {error && error !== "pending" && <p role="alert">{t("gh." + error)}</p>}
        </>}
    </section>;
}
