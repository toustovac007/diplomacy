import "./dashboard.css";
import api from "../services/api";
import { useAuth } from "../context/AuthContext";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { WalletBalance } from "./tokens/WalletBalance";
import LanguageSwitcher from "./LanguageSwitcher";
import DashboardIcon from "./DashboardIcon";
import GuestActions from "./GuestActions";
import DashboardDialog from "./DashboardDialog";
import NotificationSettings from "./NotificationSettings";
import AccountLogin from "./AccountLogin";
import { useTranslation } from "../i18n";

const sections = [
    ["games", "/?view=active", "menu.games"],
    ["public", "/?view=public", "views.public.tab"],
    ["ranking", "/ranking", "views.ranking.tab"],
    ["controls", "/controls", "navigation.controls"],
    ["rules", "/rules", "navigation.rules"],
    ["feedback", "/feedback", "feedback:title"],
    ["moderation", "/feedback/admin/overview", "feedback:admin"],
];

function Sidebar({ activeView, onPremium }) {
    const { t } = useTranslation("dashboard");
    const { user } = useAuth();
    const [counts, setCounts] = useState({});
    const account = user?.username;
    useEffect(() => {
        if (!account) return;
        let controller;
        const refresh = () => {
            if (document.hidden) return;
            controller?.abort();
            controller = new AbortController();
            const { signal } = controller;
            api.get("feedback/counts/", { signal, timeout: 10000 }).then(({ data }) => {
                if (!signal.aborted) setCounts({ feedback: data.mine, moderation: data.admin });
            }).catch(() => { /* Keep the last known counts while offline. */ });
        };
        refresh();
        const timer = window.setInterval(refresh, 60000);
        window.addEventListener("feedback-changed", refresh);
        document.addEventListener("visibilitychange", refresh);
        return () => {
            controller?.abort();
            window.clearInterval(timer);
            window.removeEventListener("feedback-changed", refresh);
            document.removeEventListener("visibilitychange", refresh);
        };
    }, [account]);
    const [expanded, setExpanded] = useState(() => {
        try { return window.localStorage.getItem("diplomacie.sidebar") === "open"; }
        catch { return false; }
    });
    const [mobile, setMobile] = useState(false);
    const menuButton = useRef(null);
    const section = ["active", "waiting", "finished"].includes(activeView) ? "games" : activeView;
    const toggle = () => {
        setExpanded(!expanded);
        try { window.localStorage.setItem("diplomacie.sidebar", expanded ? "closed" : "open"); }
        catch { /* The preference still works for the current page. */ }
    };
    return <div className="hq-sidebar" data-expanded={expanded} data-mobile={mobile}
        onKeyDown={event => {
            if (event.key === "Escape" && mobile) {
                setMobile(false);
                menuButton.current.focus();
            }
        }}
        onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setMobile(false);
        }}>
        <button className="hq-mobile-menu" ref={menuButton} aria-label={t("navigation.label")}
            aria-controls="hq-nav" aria-expanded={mobile} onClick={() => setMobile(!mobile)}>
            <DashboardIcon name={mobile ? "close" : "menu"} />
        </button>
        {mobile && <button className="hq-scrim" tabIndex={-1} aria-label={t("menu.close")} onClick={() => setMobile(false)} />}
        <nav className="dashboard-navigation" id="hq-nav" aria-label={t("navigation.label")}>
            <button className="hq-toggle" aria-expanded={expanded} onClick={toggle}
                title={t(expanded ? "menu.collapse" : "menu.expand")} aria-label={t(expanded ? "menu.collapse" : "menu.expand")}>
                <DashboardIcon name="expand" size={18} />
            </button>
            {sections.filter(([key]) => key !== "moderation" || (user?.is_staff && !user.guest_code)).map(([key, to, label]) => <Link key={key} id={`home-nav-${key}`} to={to}
                aria-current={section === key ? "page" : undefined} aria-label={counts[key] ? t("feedback:unreadLabel", { label: t(label), count: counts[key] }) : t(label)} title={t(label)}
                onClick={() => setMobile(false)}>
                <DashboardIcon name={key} /><span>{t(label)}</span>
                {counts[key] > 0 && <b className="hq-count">{counts[key]}</b>}
            </Link>)}
            {onPremium && <button className="hq-premium" title={t("common:accountTypes.premium")}
                aria-label={t("common:accountTypes.premium")} onClick={() => { setMobile(false); onPremium(); }}>
                <DashboardIcon name="crown" /><span>{t("common:accountTypes.premium")}</span>
            </button>}
        </nav>
    </div>;
}

function Profile({ username, accountType, guestCode, onLogout }) {
    const { t } = useTranslation("dashboard");
    const [open, setOpen] = useState(false);
    const [showNotifications, setShowNotifications] = useState(false);
    const profile = useRef(null);
    const trigger = useRef(null);
    const notifications = useRef(null);
    useEffect(() => {
        if (!open) return;
        const outside = event => {
            if (!profile.current?.contains(event.target)) setOpen(false);
        };
        document.addEventListener("pointerdown", outside);
        return () => document.removeEventListener("pointerdown", outside);
    }, [open]);
    const initials = username?.split(/[.\s_-]+/).filter(Boolean).slice(0, 2).map(part => part[0]).join("").toUpperCase();
    return <>
        <div ref={profile} className="hq-profile" onBlur={event => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
        }} onKeyDown={event => {
            if (event.key === "Escape") { setOpen(false); trigger.current.focus(); }
        }}>
            <button ref={trigger} className="hq-avatar" aria-expanded={open} aria-controls="hq-profile-menu"
                aria-label={t("menu.profile", { username })} onClick={() => setOpen(!open)}>
                <span>{initials}</span><DashboardIcon name="down" size={16} />
            </button>
            <div id="hq-profile-menu" hidden={!open}>
                {accountType === "guest" ? <>
                    <div className="hq-guest-code">
                        {t("guest.code")}<strong>{guestCode}</strong>
                    </div>
                    <GuestActions profile />
                </> : <>
                    <strong>{username}</strong>
                    <span className="dashboard-account-type" title={t("navigation.accountMinimum", { minimum: accountType === "premium" ? 500 : 300 })}>
                        {t(accountType === "premium" ? "common:accountTypes.premium" : "common:accountTypes.basic")}</span>
                    <AccountLogin />
                    <button onClick={() => {
                        setOpen(false);
                        trigger.current.focus();
                        setShowNotifications(true);
                        notifications.current.showModal();
                    }}>{t("notifications.title")}</button>
                </>}
                <LanguageSwitcher />
                <button className="hq-logout" onClick={onLogout}>{t("navigation.logout")}</button>
            </div>
        </div>
        {accountType !== "guest" && <DashboardDialog ref={notifications} title={t("notifications.title")}>
            {showNotifications && <NotificationSettings key={username} />}
        </DashboardDialog>}
    </>;
}

export default function DashboardShell({ username, accountType, guestCode, onLogout, headquarters = false, activeView = "active",
    wallet, walletError, onPremium, children }) {
    const { t } = useTranslation("dashboard");
    return <div className={headquarters ? "dashboard-shell hq" : "dashboard-shell"}>
        {headquarters && <Sidebar activeView={activeView} onPremium={onPremium} />}
        <header className="dashboard-navbar">
            <div className="dashboard-navbar__inner">
                <div className="dashboard-brand-area">
                    <Link className="dashboard-brand" to="/" aria-label={t("common:appName")}>
                        <img src="/diplomacie-mark.svg" width="40" height="40" alt="" /> <span>{t("common:appName")}</span>
                    </Link>
                    {!headquarters && <LanguageSwitcher />}
                </div>
                <div className="dashboard-user">
                    {headquarters ? <>
                        <WalletBalance wallet={wallet} error={walletError} />
                        <Profile username={username} guestCode={guestCode} accountType={accountType} onLogout={onLogout} />
                    </> : <>
                        <span className="dashboard-username" title={username}>{username}</span>
                        <button type="button" onClick={onLogout}>{t("navigation.logout")}</button>
                    </>}
                </div>
            </div>
        </header>
        {children}
    </div>;
}
