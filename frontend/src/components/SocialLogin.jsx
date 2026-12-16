import { useEffect, useState } from "react";
import api from "../services/api";
import { providerNames, startOAuth } from "../services/oauth";
import { useTranslation } from "../i18n";

export default function SocialLogin() {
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
    if (!enabled.length) return null;
    async function start(provider) {
        setBusy(true);
        setError("");
        try { await startOAuth(provider); }
        catch { setError("oauth.errors.oauth_failed"); setBusy(false); }
    }
    return <section className="social-login" aria-labelledby="social-login-title">
        <h2 id="social-login-title">{t("login.quickAccess")}</h2>
        {enabled.map((provider) => <button key={provider} disabled={busy} onClick={() => start(provider)}>
            {t("oauth.continueWith", { provider: providerNames[provider] })}
        </button>)}
        {error && <p role="alert">{t(error)}</p>}
    </section>;
}
