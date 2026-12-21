import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "../i18n";
import api from "../services/api";

const base = "/feedback/admin";
const filters = { audit: [], players: ["online", "guests", "staff", "disabled"], games: ["active", "waiting", "finished", "pausedGames", "overdue"] };

function Overview({ data, label }) {
    return <div className="admin-stats">
        {["players", "online", "guests", "active", "waiting", "finished", "pausedGames", "overdue", "reports"].map(key => {
            const section = filters.games.includes(key) ? "games" : "players";
            const url = key === "reports" ? base + "?state=new" : base + "/" + section + (key === section ? "" : "?filter=" + key);
            return <Link key={key} to={url} className={key === "overdue" && data[key] ? "late" : ""}>
                {label(key === "reports" ? "newReports" : key)}<strong>{data[key]}</strong>
            </Link>;
        })}
    </div>;
}

function Actions({ row, players, label, onDone }) {
    const [action, choose] = useState("");
    const [error, fail] = useState(false);
    const [busy, setBusy] = useState(false);
    const [requestId, setRequestId] = useState("");
    const options = players
        ? ["tokens", ...(!row.guest && row.account_type === "basic" ? ["premium"] : []), row.is_active ? "block" : "unblock"]
        : row.status === "waiting" ? ["cancel"] : row.paused ? ["resume","extend","cancel"]
            : [...(row.overdue ? [] : ["pause"]), "extend", "resolve", "cancel"];
    if (players ? row.is_staff || row.is_superuser : row.status === "finished") return null;
    async function submit(event) {
        event.preventDefault();
        if (busy) return;
        const values = new window.FormData(event.currentTarget);
        const payload = { action, request_id: requestId, reason: values.get("reason"),
            amount: Number(values.get("amount") || 0), balance: row.tokens_available,
            phase: row.phase, members: row.players?.length };
        setBusy(true);
        try {
            await api.post("feedback/admin/" + (players ? "players" : "games") + "/" + row.id + "/", payload);
            onDone();
        } catch { fail(true); }
        finally { setBusy(false); }
    }
    return <details className="admin-action">
        <summary>{label("actions")}</summary>
        <form onSubmit={submit}>
            <select aria-label={label("actions")} value={action} disabled={busy} onChange={event => {
                choose(event.target.value);
                setRequestId(crypto.randomUUID());
                fail(false);
            }}>
                <option value="">{label("select")}</option>
                {options.map(key => <option key={key} value={key}>{label(key === "tokens" ? "adjust" : key)}</option>)}
            </select>
            {action && <fieldset key={action} disabled={busy}>
                {["block","tokens","extend"].includes(action) && <label>
                    {label(action + "Input")}
                    <input type="number" name="amount" required min={action === "tokens" ? -1000000 : action === "block" ? 0 : 1}
                        max={action === "tokens" ? 1000000 : action === "block" ? 8760 : 720} />
                </label>}
                <label>{label("reason")}<textarea name="reason" required minLength={3} maxLength={500} /></label>
                {["cancel","resolve"].includes(action) && <strong className="late">{label(action + "Warning")}</strong>}
                <label><input type="checkbox" required /> {label("confirm")} · {label(action === "tokens" ? "adjust" : action)} · #{row.id} {row.username || row.name}</label>
                <button>{label("apply")}</button>
                {error && <p role="alert">{label("failed")}</p>}
            </fieldset>}
        </form>
    </details>;
}

function Audit({ row, label, date }) {
    const changes = Object.keys({...row.before, ...row.after}).filter(key => row.before[key] !== row.after[key]);
    function display(key, value) {
        if (value == null) return "—";
        if (typeof value === "boolean") return label(value ? "yes" : "no");
        if (key === "deadline" || key === "until") return date(value);
        return String(value);
    }
    return <article className="fb-card admin-record">
        <small>#{row.id} · {date(row.created)} · {row.actor_name}</small>
        <h2>{label(row.action === "tokens" ? "adjust" : row.action)}</h2>
        <strong>{label(row.target)} · #{row.target_id} {row.name}</strong>
        <p>{row.reason}</p>
        {changes.map(key => <small key={key}>{label("field_" + key)} · {display(key,row.before[key])} → {display(key,row.after[key])}</small>)}
    </article>;
}

function Record({ row, players, label, date, onDone }) {
    return <article className="fb-card admin-record">
        <h2>#{row.id} · {players ? row.username : row.name}</h2>
        {players ? <>
            <p>{row.guest ? label("guest") : row.account_type === "premium" ? "Premium" : "Basic"}
                {row.is_staff && " · " + label("staff")}{!row.is_active && " · " + label("disabled")}</p>
            <p>{label("tokens")} <b>{row.tokens_available}</b> · {label("active")} <b>{row.active_games}</b></p>
            <small>{label("joined")} {date(row.date_joined)}<br/>{label("seen")} {date(row.last_seen_at)}</small>
            {row.suspended_until && <strong>{label("until")} {date(row.suspended_until)}</strong>}
            <Link to={base + "/games?player=" + row.id}>{label("showGames")} →</Link>
        </> : <>
            <p>{label(row.status)} · {row.map} · {label(row.public ? "public" : "private")}{row.gunboat && " · Gunboat"}</p>
            <small>{label("creator")} {row.creator} · {date(row.created)}</small>
            {row.paused && <strong>{label("paused")}</strong>}
            {row.deadline && !row.paused && <strong className={row.overdue ? "late" : ""}>
                {label(row.overdue ? "overdue" : "deadline")} · {date(row.deadline)}
            </strong>}
            <details><summary>{label("players")} ({row.players.length}/{row.maximum})</summary>
                {row.players.map(player => <Link key={player.id} to={base + "/players?q=%23" + player.id}>
                    {player.name}{player.left && " · " + label("left")}
                </Link>)}
            </details>
        </>}
        <Actions row={row} players={players} label={label} onDone={onDone} />
    </article>;
}

export default function Administration({ section }) {
    const { t, i18n } = useTranslation("feedback");
    const label = key => t("manage." + key);
    const date = value => value ? new Date(value).toLocaleString(i18n.resolvedLanguage, { dateStyle: "short", timeStyle: "short" }) : "—";
    const [params, setParams] = useSearchParams();
    const [notice, setNotice] = useState("");
    const [revision, refresh] = useState(0);
    const [response, setResponse] = useState(null);
    const key = section + "?" + params.toString() + ":" + revision;
    const result = response?.key === key ? response : null;
    const data = result?.data;
    const page = Number(params.get("page") || 1);
    const players = section === "players";
    useEffect(() => {
        const controller = new AbortController();
        const signal = controller.signal;
        api.get("feedback/admin/" + section + "/", { params, signal, timeout: 15000 })
            .then(({ data }) => { if (!signal.aborted) setResponse({ key, data }); })
            .catch(() => { if (!signal.aborted) setResponse({ key, error: true }); });
        return () => controller.abort();
    }, [key, params, section]);
    function change(name, value) {
        const next = new URLSearchParams(params);
        next.delete("page");
        if (value) next.set(name, value);
        else next.delete(name);
        setParams(next);
    }
    return <section className="admin-area">
        <div className="admin-controls">
            {filters[section] && <form key={params.get("q") || ""} onSubmit={event => {
                event.preventDefault();
                change("q", event.currentTarget.elements.namedItem("q").value.trim());
            }}>
                <input name="q" maxLength={100} defaultValue={params.get("q") || ""}
                    aria-label={label("search")} placeholder={label(section === "audit" ? "findAudit" : players ? "findPlayer" : "findGame")} />
                {section !== "audit" && <select aria-label={label("filter")} value={params.get("filter") || ""} onChange={e => change("filter", e.target.value)}>
                    <option value="">{label("all")}</option>
                    {filters[section].map(item => <option key={item} value={item}>{label(item)}</option>)}
                </select>}
                <button>{label("search")}</button>
            </form>}
            <button onClick={() => refresh(n => n + 1)}>{label("refresh")}</button>
            {params.size > 0 && <Link to={base + "/" + section}>{label("clear")}</Link>}
        </div>
        {params.get("player") && <p>{label("player")} #{params.get("player")}</p>}
        {notice && <p role="status">{label("saved")} · {notice}</p>}
        {!result && <p role="status">{label("loading")}</p>}
        {result?.error && <p role="alert">{label("error")}</p>}
        {data && (section === "overview" ? <Overview data={data} label={label} /> : <>
            <p role="status">{label("results")} {data.total}</p>
            <div className="admin-records">{data.items.map(row => section === "audit"
                ? <Audit key={row.id} row={row} label={label} date={date} />
                : <Record key={row.id} onDone={() => { setNotice(row.username || row.name); refresh(n => n + 1); }} row={row} players={players} label={label} date={date} />)}</div>
            {(page > 1 || data.total > 20) && <div className="admin-controls">
                <button disabled={page <= 1} onClick={() => change("page", page - 1)}>← {label("previous")}</button>
                {page} / {Math.ceil(data.total / 20)}
                <button disabled={page * 20 >= data.total} onClick={() => change("page", page + 1)}>{label("next")} →</button>
            </div>}
        </>)}
    </section>;
}
