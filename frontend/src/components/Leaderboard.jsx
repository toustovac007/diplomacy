import { useEffect, useState } from "react";
import api from "../services/api";
import { useTranslation } from "../i18n";

function Profile({ username }) {
    const { t } = useTranslation("dashboard");
    const [profile, setProfile] = useState(null);
    useEffect(() => {
        const controller = new AbortController();
        api.get("users/profile/", { params: { username }, signal: controller.signal })
            .then(({ data }) => setProfile(data))
            .catch(() => { if (!controller.signal.aborted) setProfile(false); });
        return () => controller.abort();
    }, [username]);
    if (!profile) return <p role="status">{t(profile === false ? "ranking.loadFailed" : "ranking.loading")}</p>;
    return <section className="home-feedback"><h3>{username}</h3>
        <p>{t("publicStats", profile)}</p></section>;
}

export default function Leaderboard({ username }) {
    const { t, i18n } = useTranslation("dashboard");
    const locale = i18n.resolvedLanguage;
    const [selected, setSelected] = useState("");
    const [leaders, setLeaders] = useState(null);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        let active = true;
        const load = async () => {
            try {
                const { data } = await api.get("users/ranking/");
                if (active) { setLeaders(data); setFailed(false); }
            } catch {
                if (active) setFailed(true);
            }
        };
        load();
        const timer = window.setInterval(() => { if (document.visibilityState === "visible") load(); }, 60_000);
        return () => { active = false; window.clearInterval(timer); };
    }, []);
    return <>
        <form onSubmit={event => {
            event.preventDefault();
            setSelected(new FormData(event.currentTarget).get("username").trim());
        }}>
            <input name="username" required maxLength={150} aria-label={t("ranking.player")} placeholder={t("ranking.player")} />
            <button>{t("showProfile")}</button>
        </form>
        {selected && <Profile key={selected} username={selected} />}
        {failed && <div className="home-feedback"><p role="alert">{t("ranking.loadFailed")}</p></div>}
        {leaders === null ? <p role="status">{t("ranking.loading")}</p>
            : <div className="ranking-scroll"><table className="token-ranking">
                <caption>{t("ranking.caption")}</caption>
                <thead><tr><th scope="col">{t("ranking.rank")}</th><th scope="col">{t("ranking.player")}</th><th scope="col">{t("common:tokens.available")}</th>
                    <th scope="col">{t("common:tokens.frozen")}</th><th scope="col">{t("ranking.total")}</th></tr></thead>
                <tbody>{leaders.map((leader) => <tr key={leader.username} className={leader.username === username ? "ranking-current" : ""}>
                    <td>{t("ranking.rankValue", { rank: leader.rank })}</td>
                    <th scope="row"><button onClick={() => setSelected(leader.username)}>{leader.username === username ? t("ranking.currentPlayer", { username }) : leader.username}</button></th>
                    <td>{leader.available.toLocaleString(locale)}</td><td>{leader.frozen.toLocaleString(locale)}</td>
                    <td><strong>{leader.total.toLocaleString(locale)}</strong></td>
                </tr>)}</tbody>
            </table>{!leaders.length && <p>{t("ranking.empty")}</p>}</div>}
    </>;
}
