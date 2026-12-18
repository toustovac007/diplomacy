import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "../i18n";
import api from "../services/api";

const base = "/feedback/admin";
const filters = { players: ["online", "guests", "staff", "disabled"], games: ["active", "waiting", "finished", "overdue"] };

function Overview({ data, label }) {
    return <div className="admin-stats">
        {["players", "online", "guests", "active", "waiting", "finished", "overdue", "reports"].map(key => {
            const section = filters.games.includes(key) ? "games" : "players";
            const url = key === "reports" ? base + "?state=new" : base + "/" + section + (key === section ? "" : "?filter=" + key);
            return <Link key={key} to={url} className={key === "overdue" && data[key] ? "late" : ""}>
                {label(key === "reports" ? "newReports" : key)}<strong>{data[key]}</strong>
            </Link>;
        })}
    </div>;
}

function Record({ row, players, label, date }) {
    return <article className="fb-card admin-record">
        <h2>#{row.id} · {players ? row.username : row.name}</h2>
        {players ? <>
            <p>{row.guest ? label("guest") : row.account_type === "premium" ? "Premium" : "Basic"}
                {row.is_staff && " · " + label("staff")}{!row.is_active && " · " + label("disabled")}</p>
            <p>{label("tokens")} <b>{row.tokens_available}</b> · {label("active")} <b>{row.active_games}</b></p>
            <small>{label("joined")} {date(row.date_joined)}<br/>{label("seen")} {date(row.last_seen_at)}</small>
            <Link to={base + "/games?player=" + row.id}>{label("showGames")} →</Link>
        </> : <>
            <p>{label(row.status)} · {row.map} · {label(row.public ? "public" : "private")}{row.gunboat && " · Gunboat"}</p>
            <small>{label("creator")} {row.creator} · {date(row.created)}</small>
            {row.deadline && <strong className={row.overdue ? "late" : ""}>
                {label(row.overdue ? "overdue" : "deadline")} · {date(row.deadline)}
            </strong>}
            <details><summary>{label("players")} ({row.players.length}/{row.maximum})</summary>
                {row.players.map(player => <Link key={player.id} to={base + "/players?q=%23" + player.id}>
                    {player.name}{player.left && " · " + label("left")}
                </Link>)}
            </details>
        </>}
    </article>;
}

export default function Administration({ section }) {
    const { t, i18n } = useTranslation("feedback");
    const label = key => t("manage." + key);
    const date = value => value ? new Date(value).toLocaleString(i18n.resolvedLanguage, { dateStyle: "short", timeStyle: "short" }) : "—";
    const [params, setParams] = useSearchParams();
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
                    aria-label={label("search")} placeholder={label(players ? "findPlayer" : "findGame")} />
                <select aria-label={label("filter")} value={params.get("filter") || ""} onChange={e => change("filter", e.target.value)}>
                    <option value="">{label("all")}</option>
                    {filters[section].map(item => <option key={item} value={item}>{label(item)}</option>)}
                </select>
                <button>{label("search")}</button>
            </form>}
            <button onClick={() => refresh(n => n + 1)}>{label("refresh")}</button>
            {params.size > 0 && <Link to={base + "/" + section}>{label("clear")}</Link>}
        </div>
        {params.get("player") && <p>{label("player")} #{params.get("player")}</p>}
        {!result && <p role="status">{label("loading")}</p>}
        {result?.error && <p role="alert">{label("error")}</p>}
        {data && (section === "overview" ? <Overview data={data} label={label} /> : <>
            <p role="status">{label("results")} {data.total}</p>
            <div className="admin-records">{data.items.map(row =>
                <Record key={row.id} row={row} players={players} label={label} date={date} />)}</div>
            {(page > 1 || data.total > 20) && <div className="admin-controls">
                <button disabled={page <= 1} onClick={() => change("page", page - 1)}>← {label("previous")}</button>
                {page} / {Math.ceil(data.total / 20)}
                <button disabled={page * 20 >= data.total} onClick={() => change("page", page + 1)}>{label("next")} →</button>
            </div>}
        </>)}
    </section>;
}
