import "./dashboard.css";
import { Link } from "react-router-dom";
import { WalletBalance } from "./tokens/WalletBalance";
import LanguageSwitcher from "./LanguageSwitcher";
import { useTranslation } from "../i18n";

const views = [
    ["active", "/?view=active"],
    ["waiting", "/?view=waiting"],
    ["finished", "/?view=finished"],
    ["public", "/?view=public"],
    ["ranking", "/ranking"],
];

export default function DashboardShell({ username, accountType, onLogout, headquarters = false, activeView = "active", wallet, walletError, children }) {
    const { t } = useTranslation("dashboard");
    const premium = accountType === "premium";
    return <div className="dashboard-shell">
        <header className="dashboard-navbar">
            <div className="dashboard-navbar__inner">
                <div className="dashboard-brand-area">
                    <Link className="dashboard-brand" to="/?view=active" aria-label={t("navigation.brandLink")}>
                        <img src="/diplomacie-mark.svg" width="40" height="40" alt="" /> <span>{t("common:appName")}</span>
                    </Link>
                    <LanguageSwitcher />
                </div>
                {headquarters && <nav className="dashboard-navigation" aria-label={t("navigation.label")}>
                    {views.map(([id, to], index) => <Link key={id} id={`home-nav-${id}`} to={to}
                        className={activeView === id ? "active" : undefined}
                        aria-current={activeView === id ? "page" : undefined}
                        onKeyDown={(event) => {
                            const next = event.key === "ArrowRight" ? (index + 1) % views.length
                                : event.key === "ArrowLeft" ? (index + views.length - 1) % views.length
                                : event.key === "Home" ? 0 : event.key === "End" ? views.length - 1 : null;
                            if (next === null) return;
                            event.preventDefault();
                            const target = event.currentTarget.parentElement.querySelectorAll("a")[next];
                            target.focus();
                            target.click();
                        }}>{t(`views.${id}.tab`)}</Link>)}
                </nav>}
                <div className="dashboard-user">
                    {accountType && <span className="dashboard-account-type" title={t("navigation.accountMinimum", { minimum: premium ? 500 : 300 })}>
                        {t(premium ? "common:accountTypes.premium" : "common:accountTypes.basic")}</span>}
                    {headquarters && <WalletBalance wallet={wallet} error={walletError} />}
                    <span className="dashboard-username" title={username}>{username}</span>
                    {headquarters && <nav className="dashboard-guides" aria-label={t("navigation.guides")}>
                        <Link to="/controls" aria-current={activeView === "controls" ? "page" : undefined}>
                            {t("navigation.controls")}
                        </Link>
                        <Link to="/rules" aria-current={activeView === "rules" ? "page" : undefined}>
                            {t("navigation.rules")}
                        </Link>
                    </nav>}
                    <button type="button" onClick={onLogout}>{t("navigation.logout")}</button>
                </div>
            </div>
        </header>
        {children}
    </div>;
}
