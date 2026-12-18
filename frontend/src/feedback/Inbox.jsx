import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import api from "../services/api";
import { useTranslation } from "../i18n";
import { categories, changed, priorities, states } from "./fields";
import DashboardIcon from "../components/DashboardIcon";

function download(tickets, t) {
    // Keep player-supplied text inert even in Markdown renderers supporting raw HTML.
    const block = value => String(value).split(/\r\n?|\n/).map(line => "    " + line).join("\n");
    const markdown = tickets.map(ticket => {
        const lines = ["## #" + ticket.id + " · " + t(ticket.kind), block(ticket.title),
            block([ticket.author, ticket.created, t("states." + ticket.state), t("priorities." + ticket.priority),
                t("categories." + ticket.category), ticket.version].join(" · "))];
        for (const field of ["description", "steps", "expected", "notes"]) {
            if (ticket[field]) lines.push("### " + t(field), block(ticket[field]));
        }
        lines.push("### " + t("diagnostics"), block(JSON.stringify(ticket.diagnostics, null, 2)));
        for (const entry of ticket.entries) {
            lines.push(block([entry.created, t(entry.staff ? "team" : "player"),
                entry.state && t("states." + entry.state), entry.message].filter(Boolean).join(" · ")));
        }
        return lines.join("\n\n");
    }).join("\n\n---\n\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([markdown], { type: "text/markdown;charset=utf-8" }));
    link.download = "diplomacie-feedback.md";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export default function Inbox({ staff = false }) {
    const { t, i18n } = useTranslation("feedback");
    const [params, setParams] = useSearchParams();
    const [result, setResult] = useState(null);
    const [selected, setSelected] = useState([]);
    const [showFilters, setShowFilters] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [revision, setRevision] = useState(0);
    const [failed, setFailed] = useState(false);
    const endpoint = staff ? "feedback/admin/" : "feedback/";
    const base = staff ? "/feedback/admin/" : "/feedback/mine/";
    const offset = Number(params.get("offset")) || 0;
    const search = params.toString();
    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        api.get(endpoint, { params: new URLSearchParams(search), signal, timeout: 15000 }).then(({ data }) => {
            if (!signal.aborted) setResult({ ...data, search });
        }).catch(() => { if (!signal.aborted) setResult({ error: true, search }); });
        return () => controller.abort();
    }, [endpoint, search, revision]);

    async function deleteSelected() {
        if (!staff || !selected.length || deleting || exporting) return;
        if (!window.confirm(t("deleteConfirm", { ids: selected.map(id => "#" + id).join(", ") }))) return;
        setDeleting(true);
        setFailed(false);
        try {
            await api.post("feedback/admin/delete/", { ids: selected }, { timeout: 20000 });
            setSelected([]);
            setResult(null);
            if (offset) {
                const next = new URLSearchParams(search);
                next.delete("offset");
                setParams(next);
            }
            setRevision(value => value + 1);
            changed();
        } catch { setFailed(true); }
        finally { setDeleting(false); }
    }

    function filter(event) {
        event.preventDefault();
        const query = new URLSearchParams();
        for (const [field, value] of new window.FormData(event.currentTarget)) {
            if (value) query.set(field, value);
        }
        setParams(query);
        setShowFilters(false);
    }

    async function exportTickets() {
        setExporting(true);
        setFailed(false);
        try {
            const response = await api.post("feedback/admin/export/", { ids: selected }, { timeout: 20000 });
            download(response.data, t);
        } catch { setFailed(true); }
        finally { setExporting(false); }
    }

    const filters = [["kind", ["bug", "idea"], ""], ["state", states, "states."],
        ["category", categories, "categories."]];
    if (staff) filters.push(["priority", priorities, "priorities."]);
    return <section className="fb-inbox">
        <button type="button" className="fb-filter-toggle" aria-expanded={showFilters}
            aria-controls="fb-filters" onClick={() => setShowFilters(!showFilters)}>
            {t("filters")} {params.size - Number(params.has("offset")) > 0 && "•"}
            <DashboardIcon name="down" />
        </button>
        <form id="fb-filters" className="fb-filters" key={search} onSubmit={filter}>
            <input name="q" maxLength={120} type="search" aria-label={t("search")} placeholder={t("search")}
                defaultValue={params.get("q") || ""} />
            {filters.map(([field, options, prefix]) => <select key={field} name={field} aria-label={t(field)}
                defaultValue={params.get(field) || ""}>
                <option value="">{t(field)}</option>
                {options.map(value => <option key={value} value={value}>{t(prefix + value)}</option>)}
            </select>)}
            <label><input type="checkbox" name="unread" value="1" defaultChecked={params.get("unread") === "1"} /> {t("unread")}</label>
            <button type="submit">{t("filter")}</button>
            <Link to={base}>{t("reset")}</Link>
        </form>
        {staff && selected.length > 0 && <div className="fb-line fb-export">
            <small>{t("exportHelp")}</small>
            <button disabled={deleting || exporting} onClick={exportTickets}>{t("export")} ({selected.length})</button>
            <button className="fb-delete" disabled={deleting || exporting} onClick={deleteSelected}>
                {t("deleteSelected")} ({selected.length})
            </button>
        </div>}
        {failed && <p role="alert">{t("failed")}</p>}
        {result?.search !== search ? <p>{t("common:loading")}</p> : result.error ? <p role="alert">{t("failed")}</p> :
            <div className="fb-list">
                {!result.items.length && <p>{t("empty")}</p>}
                {result.items.map(item => <div key={item.id} className="fb-row">
                    {staff && <input type="checkbox" aria-label={t("select") + " #" + item.id}
                        checked={selected.includes(item.id)} disabled={deleting || (selected.length >= 50 && !selected.includes(item.id))}
                        onChange={event => setSelected(event.target.checked ? [...selected, item.id] : selected.filter(id => id !== item.id))} />}
                    <Link to={base + item.id + (search ? "?" + search : "")}>
                        <DashboardIcon name={item.kind} size={25} />
                        <div>
                            <strong>{item.unread && <b className="fb-unread">{t("unread")}</b>}#{item.id} · {item.title}</strong>
                            <small>{[item.author, t("categories." + item.category), staff && t("priorities." + item.priority),
                                new Date(item.updated).toLocaleString(i18n.resolvedLanguage)].filter(Boolean).join(" · ")}</small>
                        </div>
                        <span className="fb-state" data-state={item.state}>{t("states." + item.state)}</span>
                    </Link>
                </div>)}
                <div className="fb-line">{[[-25, "previous"], [25, "next"]].map(([step, key]) =>
                    (step < 0 ? offset > 0 : result.more) && <button key={key} onClick={() => {
                        const next = new URLSearchParams(params);
                        next.set("offset", Math.max(offset + step, 0));
                        setParams(next);
                    }}>{t(key)}</button>)}</div>
            </div>}
    </section>;
}
