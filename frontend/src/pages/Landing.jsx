import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "../i18n";
import api from "../services/api";
import PublicLayout from "../components/PublicLayout";
import mapArtwork from "../assets/landing/europe-desk.jpg";
import calendar from "../assets/landing/calendar.svg";
import handshake from "../assets/landing/handshake.svg";
import players from "../assets/landing/players.svg";
import "./landing.css";

const features = { timing: calendar, negotiation: handshake, maps: players };

export default function Landing() {
    const { t, i18n } = useTranslation("common");
    const [stats, setStats] = useState(null);
    useEffect(() => {
        const controller = new AbortController();
        const load = async () => {
            try {
                const { data } = await api.get("users/public-stats/", { signal: controller.signal, timeout: 10000 });
                if (!controller.signal.aborted) setStats(data);
            } catch {
                if (!controller.signal.aborted) setStats(null);
            }
        };
        load();
        const timer = window.setInterval(() => {
            if (!document.hidden) load();
        }, 60000);
        return () => {
            controller.abort();
            window.clearInterval(timer);
        };
    }, []);

    const capacity = { maps: stats?.maps ?? 6, max: stats?.max_players ?? 15 };
    const number = (value) => value?.toLocaleString(i18n.resolvedLanguage) ?? "—";

    return <PublicLayout>
        <main className="landing">
            <section className="landing-hero" aria-labelledby="landing-title">
                <div className="landing-hero__art" aria-hidden="true">
                    <img src={mapArtwork} alt="" width="1536" height="1024" fetchPriority="high" />
                </div>
                <div className="landing-hero__inner">
                    <h1 id="landing-title">{t("appName")}</h1>
                    <p className="landing-intro">{t("publicSite.intro")}</p>
                    <p className="landing-motto">{t("publicSite.motto")}</p>
                    <p className="landing-copy">{t("publicSite.copy")}</p>
                    <div className="landing-hero__actions">
                        <Link className="landing-hero__play" to="/login">{t("publicSite.start")}</Link>
                        <Link className="landing-hero__learn" to="/controls">{t("publicSite.learn")}</Link>
                    </div>
                </div>
            </section>
            <ul className="landing-features">
                {Object.entries(features).map(([key, icon]) => <li key={key}>
                    <img src={icon} width="30" height="30" alt="" />
                    <div>
                        <h2>{t(`publicSite.${key}.title`, capacity)}</h2>
                        <p>{t(`publicSite.${key}.description`, capacity)}</p>
                    </div>
                </li>)}
            </ul>
            <dl className="landing-stats">
                <div><dt>{t("publicSite.games")}</dt><dd>{number(stats?.games)}</dd></div>
                <div title={t("publicSite.recent")}><dt>{t("publicSite.online")}</dt><dd>{number(stats?.online)}</dd></div>
            </dl>
            <p className="landing-capacity">
                {t("publicSite.capacity", { maps: capacity.maps, others: capacity.max - 1 })}
            </p>
        </main>
    </PublicLayout>;
}
