import { useId, useRef, useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { useTranslation } from "../i18n";
import LanguageSwitcher from "./LanguageSwitcher";
import "./publicLayout.css";

export default function PublicLayout({ children }) {
    const { t } = useTranslation(["common", "dashboard", "auth"]);
    const [expanded, setExpanded] = useState(false);
    const navigationId = useId();
    const trigger = useRef(null);
    const closeNavigation = () => setExpanded(false);

    return <div className="public-shell">
        <header className="public-bar" onKeyDown={(event) => {
            if (event.defaultPrevented || event.key !== "Escape" || !expanded) return;
            closeNavigation();
            trigger.current?.focus();
        }}>
            <div className="public-bar__inner">
                <Link className="public-bar__brand" to="/" onClick={closeNavigation}>
                    <img src="/diplomacie-mark.svg" width="40" height="40" alt="" />
                    <span>{t("appName")}</span>
                </Link>
                <button className="public-bar__toggle" ref={trigger} type="button" aria-expanded={expanded}
                    aria-controls={navigationId} onClick={() => setExpanded((open) => !open)}>{t("publicSite.menu")}</button>
                <nav id={navigationId} className="public-bar__nav" data-expanded={expanded} aria-label={t("publicSite.navigation")}>
                    <a href="https://en.wikipedia.org/wiki/Diplomacy_(game)" onClick={closeNavigation}>
                        {t("publicSite.about")} <span aria-hidden="true">↗</span>
                    </a>
                    <NavLink to="/controls" onClick={closeNavigation}>{t("dashboard:navigation.controls")}</NavLink>
                    <NavLink to="/rules" onClick={closeNavigation}>{t("dashboard:navigation.rules")}</NavLink>
                    <NavLink to="/ranking" onClick={closeNavigation}>{t("dashboard:views.ranking.tab")}</NavLink>
                </nav>
                <div className="public-bar__actions">
                    <LanguageSwitcher />
                    <Link className="public-bar__login" to="/login">{t("auth:register.loginLink")}</Link>
                </div>
            </div>
        </header>
        {children}
    </div>;
}
