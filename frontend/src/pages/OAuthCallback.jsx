import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import LanguageSwitcher from "../components/LanguageSwitcher";
import { consumeOAuthDestination, providerNames } from "../services/oauth";
import { oauthErrorKey, useTranslation } from "../i18n";

export default function OAuthCallback() {
    const { t } = useTranslation("auth");
    const { completeOAuthLogin, loading } = useAuth();
    const navigate = useNavigate();
    const [params] = useState(() => new URLSearchParams(window.location.search));
    const [error, setError] = useState("");
    const flight = useRef(null);
    const cleanedUrl = useRef(false);
    useEffect(() => {
        // Remove even failed tickets from history before starting any network work.
        if (!cleanedUrl.current) {
            window.history.replaceState(window.history.state, "", "/oauth/callback");
            cleanedUrl.current = true;
        }
        if (loading) return;
        let active = true;
        if (!flight.current) {
            const ticket = params.get("ticket");
            flight.current = params.get("error") ? Promise.reject(params.get("error"))
                : ticket ? completeOAuthLogin(ticket)
                    : Object.hasOwn(providerNames, params.get("linked")) ? Promise.resolve()
                        : Promise.reject("oauth_failed");
        }
        // Reattach on StrictMode's second effect; exchange itself runs only once.
        flight.current.then(() => { if (active) navigate(consumeOAuthDestination(), { replace: true }); })
            .catch((code) => { if (active) setError(oauthErrorKey(code)); });
        return () => { active = false; };
    }, [completeOAuthLogin, loading, navigate, params]);
    return <main>
        <LanguageSwitcher />
        {error ? <><p role="alert">{t(error)}</p><button onClick={() => {
            const destination = consumeOAuthDestination();
            navigate(destination === "/" ? "/login" : destination, { replace: true });
        }}>{t("backToLogin")}</button></>
            : <p>{t("oauth.completing")}</p>}
    </main>;
}
