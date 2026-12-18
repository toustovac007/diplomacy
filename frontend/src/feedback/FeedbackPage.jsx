import { useState } from "react";
import { Link, Navigate, Route, Routes, useMatch, useNavigate } from "react-router-dom";
import { useTranslation } from "../i18n";
import { useAuth } from "../context/AuthContext";
import DashboardShell from "../components/DashboardShell";
import DashboardIcon from "../components/DashboardIcon";
import useTokenWallet from "../hooks/useTokenWallet";
import ReportForm from "./ReportForm";
import Administration from "./Administration";
import Inbox from "./Inbox";
import Thread from "./Thread";

function NewTicket() {
    const { t } = useTranslation("feedback");
    const [kind, setKind] = useState("");
    const navigate = useNavigate();
    return <div className="fb-new">
        <div className="fb-options">{["bug", "idea"].map(key =>
            <button type="button" key={key} aria-pressed={kind === key}
                onClick={() => setKind(key)}>
                <DashboardIcon name={key} size={30} />
                <span><strong>{t(key)}</strong><small>{t(key + "Help")}</small></span>
                <DashboardIcon name="right" />
            </button>)}</div>
        {kind ? <section className="fb-card">
            <ReportForm key={kind} kind={kind} onSent={id => navigate("/feedback/mine/" + id, { state: { sent: true } })} />
        </section> : <p className="fb-hint">{t("intro")}</p>}
    </div>;
}

export default function FeedbackPage() {
    const { user, logout } = useAuth();
    const { wallet, walletError } = useTokenWallet();
    const { t } = useTranslation("feedback");
    const staff = !!useMatch("/feedback/admin/*");
    const mine = !!useMatch("/feedback/mine/*");
    const adminRoute = useMatch("/feedback/admin/:section");
    const sections = ["overview", "players", "games", "audit"];
    const current = adminRoute?.params.section;
    const allowed = user.is_staff && !user.guest_code;
    if (staff && !allowed) return <Navigate to="/feedback" replace />;
    return <DashboardShell username={user.username} accountType={user.account_type} guestCode={user.guest_code}
        onLogout={logout} headquarters activeView={staff ? "moderation" : "feedback"} wallet={wallet} walletError={walletError}>
        <main className="home-page fb-page">
            <h1>{t(staff ? "admin" : "title")}</h1>
            {staff && <nav className="fb-tabs admin-tabs">
                {sections.map(key => <Link key={key} to={"/feedback/admin/" + key}
                    aria-current={current === key ? "page" : undefined}>{t("manage." + key)}</Link>)}
                <Link to="/feedback/admin" aria-current={!sections.includes(current) ? "page" : undefined}>{t("manage.reports")}</Link>
            </nav>}
            {!staff && <nav className="fb-tabs">
                <Link to="/feedback" aria-current={!mine ? "page" : undefined}>{t("new")}</Link>
                <Link to="/feedback/mine" aria-current={mine ? "page" : undefined}>{t("mine")}</Link>
            </nav>}
            <Routes>
                <Route index element={<NewTicket />} />
                <Route path="mine" element={<Inbox />} />
                <Route path="mine/:id" element={<Thread />} />
                {allowed && <>
                    {sections.map(section => <Route key={section} path={"admin/" + section}
                        element={<Administration key={section} section={section} />} />)}
                    <Route path="admin" element={<Inbox staff />} />
                    <Route path="admin/:id" element={<Thread staff />} />
                </>}
                <Route path="*" element={<Navigate to="/feedback" replace />} />
            </Routes>
        </main>
    </DashboardShell>;
}
