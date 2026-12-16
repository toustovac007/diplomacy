import { Link } from "react-router-dom";
import { useTranslation } from "../i18n";
import PublicLayout from "../components/PublicLayout";
import mapArtwork from "../assets/landing/europe-command-map.webp";
import "./landing.css";

export default function Landing() {
    const { t } = useTranslation("common");

    return <PublicLayout>
        <main>
            <section className="landing-hero" aria-labelledby="landing-title">
                <div className="landing-hero__art" aria-hidden="true">
                    <img src={mapArtwork} alt="" width="1536" height="1024" fetchPriority="high" />
                </div>
                <div className="landing-hero__inner">
                    <h1 id="landing-title">{t("appName")}</h1>
                    <p>{t("publicSite.intro")}</p>
                    <div className="landing-hero__actions">
                        <Link className="landing-hero__play" to="/login">{t("publicSite.start")}</Link>
                        <a className="landing-hero__learn" href="#turn">{t("publicSite.learn")} <span aria-hidden="true">↓</span></a>
                    </div>
                </div>
            </section>
            <section id="turn" className="landing-turn" aria-labelledby="turn-title">
                <h2 id="turn-title">{t("publicSite.turn.title")}</h2>
                <ol>
                    {["negotiate", "orders", "resolve"].map((step) => <li key={step}>
                        <h3>{t(`publicSite.turn.${step}.title`)}</h3>
                        <p>{t(`publicSite.turn.${step}.description`)}</p>
                    </li>)}
                </ol>
            </section>
        </main>
    </PublicLayout>;
}
