import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import api from "../services/api";
import { useTranslation } from "../i18n";
import { changed, failure, priorities, states } from "./fields";
import GitHubPanel from "./GitHubPanel";
import { Diagnostics } from "./ReportForm";

function Attachment({ url, number }) {
    const { t } = useTranslation("feedback");
    const [src, setSrc] = useState("");
    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        let objectUrl;
        api.get(url, { signal, responseType: "blob", timeout: 30000 }).then(({ data }) => {
            if (signal.aborted) return;
            objectUrl = URL.createObjectURL(data);
            setSrc(objectUrl);
        }).catch(() => { if (!signal.aborted) setSrc("failed"); });
        return () => {
            controller.abort();
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [url]);
    if (src === "failed") return <p role="alert">{t("failed")}</p>;
    return src && <a href={src} target="_blank" rel="noreferrer">
        <img src={src} alt={t("images") + " " + number} /></a>;
}

function Ticket({ staff, endpoint }) {
    const { t, i18n } = useTranslation("feedback");
    const location = useLocation();
    const [ticket, setTicket] = useState(null);
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [githubBusy, setGithubBusy] = useState(false);
    const [dirty, setDirty] = useState(false);
    const [saved, setSaved] = useState(false);
    const date = value => new Date(value).toLocaleString(i18n.resolvedLanguage);
    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        api.get(endpoint, { signal, timeout: 15000 }).then(({ data }) => {
            if (signal.aborted) return;
            setTicket(data);
            if (data.unread) {
                api.post(endpoint + "read/", { updated: data.updated }).then(changed)
                    .catch(() => { /* Keep unread if the acknowledgement failed. */ });
            }
        }).catch(() => { if (!signal.aborted) setError("failed"); });
        return () => controller.abort();
    }, [endpoint]);

    async function submit(event) {
        event.preventDefault();
        if (busy || githubBusy) return;
        const data = Object.fromEntries(new window.FormData(event.currentTarget));
        if (staff) data.updated = ticket.updated;
        setBusy(true);
        setError("");
        setSaved(false);
        try {
            const response = await api.post(endpoint, data, { timeout: ticket.github?.number ? 55000 : 15000 });
            setTicket(response.data);
            setSaved(true);
            setDirty(false);
            setMessage("");
            changed();
        } catch (reason) { setError(failure(reason)); }
        finally { setBusy(false); }
    }

    if (!ticket) return error ? <p role="alert">{t(error)}</p> : <p>{t("common:loading")}</p>;
    return <div className="fb-thread">
        <article className="fb-card">
            {location.state?.sent && <p className="fb-success" role="status">{t("sent")}</p>}
            <div className="fb-line"><small>#{ticket.id} · {t(ticket.kind)} · {t("categories." + ticket.category)}</small>
                <span className="fb-state" data-state={ticket.state}>{t("states." + ticket.state)}</span>
            </div>
            <h2>{ticket.title}</h2>
            <small>{staff && ticket.author + " (#" + ticket.author_id + ") · "}{date(ticket.created)}</small>
            {ticket.version && <p>{t("version")} · {ticket.version}</p>}
            {["description", "steps", "expected"].map(key => ticket[key] && <div key={key}>
                <h3>{t(key)}</h3><p className="fb-text">{ticket[key]}</p>
            </div>)}
            <div className="fb-images">{ticket.screenshots.map((id, index) =>
                <Attachment key={id} url={endpoint + "images/" + id + "/"} number={index + 1} />)}</div>
            <Diagnostics info={ticket.diagnostics} />
            {staff && ticket.github && <GitHubPanel ticket={ticket} endpoint={endpoint} onChange={setTicket}
                dirty={dirty} saving={busy} busy={githubBusy} setBusy={setGithubBusy} />}
        </article>
        <section className="fb-card">
            <h2>{t("discussion")}</h2>
            {!ticket.entries.length && <p>{t("noReplies")}</p>}
            {ticket.entries.map(entry => <div key={entry.id} className="fb-entry">
                <small>{t(entry.staff ? "team" : "player")} · {date(entry.created)}</small>
                {entry.state && <strong>{t("state")} · {t("states." + entry.state)}</strong>}
                {entry.message && <p className="fb-text">{entry.message}</p>}
            </div>)}
            <form className="fb-form" onSubmit={submit} onChange={() => { setSaved(false); setDirty(true); }}>
                {staff && <>
                    <div className="fb-pair">
                        <label>{t("state")}<select key={ticket.state} name="state" disabled={githubBusy} defaultValue={ticket.state}>
                            {states.map(key => <option key={key} value={key}>{t("states." + key)}</option>)}
                        </select></label>
                        <label>{t("priority")}<select name="priority" defaultValue={ticket.priority}>
                            {priorities.map(key => <option key={key} value={key}>{t("priorities." + key)}</option>)}
                        </select></label>
                    </div>
                    <label>{t("version")}<input name="version" maxLength={60} defaultValue={ticket.version} /></label>
                    <label className="fb-private">{t("notes")}
                        <textarea name="notes" maxLength={5000} rows={3} defaultValue={ticket.notes} />
                    </label>
                </>}
                <label>{t(staff ? "toPlayer" : "reply")}
                    <textarea name="message" rows={3} maxLength={3000} required={!staff}
                        value={message} onChange={event => setMessage(event.target.value)} />
                </label>
                {error && <p role="alert">{t(error)}</p>}
                {saved && <p role="status" className="fb-success">{t("saved")}</p>}
                <button className="fb-primary" disabled={githubBusy || busy || (!staff && !message.trim())}>
                    {t(busy ? "sending" : staff ? "save" : "replySend")}
                </button>
            </form>
        </section>
    </div>;
}

export default function Thread({ staff = false }) {
    const { id } = useParams();
    const { search } = useLocation();
    const { t } = useTranslation("feedback");
    const endpoint = (staff ? "feedback/admin/" : "feedback/") + id + "/";
    return <>
        <Link className="fb-back" to={(staff ? "/feedback/admin" : "/feedback/mine") + search}>← {t("back")}</Link>
        {/^[1-9]\d{0,17}$/.test(id) ? <Ticket key={endpoint} staff={staff} endpoint={endpoint} /> : <p>{t("failed")}</p>}
    </>;
}
