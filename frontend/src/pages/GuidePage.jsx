import { useEffect, useRef } from "react";
import Markdown from "react-markdown";
import { Link } from "react-router-dom";
import DashboardShell from "../components/DashboardShell";
import PublicLayout from "../components/PublicLayout";
import { useAuth } from "../context/AuthContext";
import useTokenWallet from "../hooks/useTokenWallet";
import { useTranslation } from "../i18n";
import { guideSections } from "../guides/sections";
import csControls from "../guides/cs/controls.md?raw";
import csRules from "../guides/cs/rules.md?raw";
import enControls from "../guides/en/controls.md?raw";
import enRules from "../guides/en/rules.md?raw";
import "./guidePage.css";

const guides = {
    cs: { controls: guideSections(csControls), rules: guideSections(csRules) },
    en: { controls: guideSections(enControls), rules: guideSections(enRules) },
};

const markdownComponents = {
    a({ href, children }) {
        return href?.startsWith("/") ? <Link to={href}>{children}</Link> : <a href={href}>{children}</a>;
    },
    img({ src, alt }) {
        return <img src={src} alt={alt} loading="lazy" decoding="async" />;
    },
};

function SignedInGuide({ kind, user, logout, children }) {
    const { wallet, walletError } = useTokenWallet();
    return <DashboardShell username={user.username} accountType={user.account_type} guestCode={user.guest_code} onLogout={logout}
        headquarters activeView={kind} wallet={wallet} walletError={walletError}>{children}</DashboardShell>;
}

export default function GuidePage({ kind }) {
    const { user, logout } = useAuth();
    const { t, i18n } = useTranslation("dashboard");
    const sections = (guides[i18n.resolvedLanguage] ?? guides.cs)[kind];
    const heading = useRef(null);

    useEffect(() => {
        const target = document.getElementById(window.location.hash.slice(1));
        if (target) target.scrollIntoView();
        else heading.current?.focus();
    }, [kind]);

    const content = <main className="guide-page" data-guide={kind}>
            <header className="guide-page__heading">
                <h1 ref={heading} tabIndex={-1}>{t(`guides.${kind}.title`)}</h1>
                <p>{t(`guides.${kind}.intro`)}</p>
            </header>
            <div className="guide-page__layout">
                <nav className="guide-contents" aria-labelledby="guide-contents-title">
                    <h2 id="guide-contents-title">{t("guides.contents")}</h2>
                    <ul>
                        {sections.map(({ id, title }) => <li key={id}><a href={`#${id}`}>{title}</a></li>)}
                    </ul>
                </nav>
                <article className="guide-document">
                    {sections.map(({ id, title, body }) => <section key={id} aria-labelledby={id}>
                        <h2 id={id}>{title}</h2>
                        <Markdown components={markdownComponents}>{body}</Markdown>
                        {kind === "controls" && <a className="guide-back" href="#guide-contents-title">
                            ↑ {t("guides.contents")}
                        </a>}
                    </section>)}
                </article>
            </div>
        </main>;

    return user ? <SignedInGuide kind={kind} user={user} logout={logout}>{content}</SignedInGuide>
        : <PublicLayout>{content}</PublicLayout>;
}
