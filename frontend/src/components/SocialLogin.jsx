import { useEffect, useState } from "react";
import api from "../services/api";
import GuestActions from "./GuestActions";
import { providerNames, startOAuth } from "../services/oauth";
import { useTranslation } from "../i18n";

export default function SocialLogin({ onGuest }) {
    const { t } = useTranslation("auth");
    const [providers, setProviders] = useState({});
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    useEffect(() => {
        let active = true;
        api.get("users/oauth/providers/").then(({ data }) => { if (active) setProviders(data); }).catch(() => {});
        return () => { active = false; };
    }, []);
    const enabled = Object.keys(providerNames).filter((provider) => providers[provider] === true);
    async function enterGuest() {
        setBusy(true);
        setError("");
        try {
            await onGuest();
        } catch (failure) {
            setError(failure.response?.status === 429 ? "guest.slowDown" : "guest.failed");
        } finally {
            setBusy(false);
        }
    }
    async function start(provider) {
        setBusy(true);
        setError("");
        try { await startOAuth(provider); }
        catch { setError("oauth.errors.oauth_failed"); setBusy(false); }
    }
    return <section className="social-login" aria-labelledby="social-login-title">
        <h2 id="social-login-title">{t("login.quickAccess")}</h2>
        {enabled.map((provider) => <button key={provider} disabled={busy} onClick={() => start(provider)}>
            {provider === "google" && <svg aria-hidden="true" viewBox="0 0 48 48" width="19" height="19">
                <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5h6.6c3.9-3.5 6.1-8.8 6.1-14.9Z" />
                <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.6l-6.6-5a12 12 0 0 1-18-6.3H6.1v5.2A20 20 0 0 0 24 44Z" />
                <path fill="#FBBC05" d="M12.9 28.1a12 12 0 0 1 0-8.2v-5.2H6.1a20 20 0 0 0 0 18.6l6.8-5.2Z" />
                <path fill="#EA4335" d="M24 11.9c3 0 5.6 1 7.7 3l5.8-5.7A20 20 0 0 0 6.1 14.7l6.8 5.2A11.9 11.9 0 0 1 24 12Z" />
            </svg>}
            {t("oauth.continueWith", { provider: providerNames[provider] })}
        </button>)}
        <button type="button" className="guest-login" onClick={enterGuest} disabled={busy}
            aria-describedby="guest-description">{t("guest.play")}</button>
        <GuestActions disabled={busy} />
        <p id="guest-description">{t("guest.description")}</p>
        {error && <p role="alert">{t(error)}</p>}
    </section>;
}
