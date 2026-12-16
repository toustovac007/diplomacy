import { useEffect, useRef, useState } from "react";
import api from "../services/api";
import LanguageSwitcher from "../components/LanguageSwitcher";
import VerificationRequest from "../components/VerificationRequest";
import { useTranslation } from "../i18n";
import "./login.css";

export default function VerifyEmail() {
    const { t } = useTranslation("auth");
    const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get("token") || "");
    const [status, setStatus] = useState("ready");
    const [error, setError] = useState("");
    const flight = useRef(false);
    useEffect(() => {
        // Reading/opening the link does not consume it, including in StrictMode.
        window.history.replaceState(window.history.state, "", "/verify-email");
    }, []);
    const confirm = async () => {
        if (flight.current) return;
        flight.current = true;
        setStatus("working");
        setError("");
        try {
            await api.post("users/email/verification/confirm/", { token }, { timeout: 15000 });
            setStatus("verified");
        } catch (failure) {
            if (failure.response?.status === 400) {
                setStatus("invalid");
                setError("verification.confirm.errors.invalid");
            } else {
                setStatus("ready");
                setError(failure.response?.status === 429 ? "verification.confirm.errors.rateLimited"
                    : "verification.confirm.errors.failed");
            }
        } finally { flight.current = false; }
    };
    return <main className="login-page">
        <section className="login-card" aria-labelledby="verify-title">
            <LanguageSwitcher />
            <h1 id="verify-title">{t("verification.confirm.title")}</h1>
            {status === "verified" ? <p role="status">{t("verification.confirm.success")}</p> : <>
                {token && status !== "invalid" && <>
                    <p>{t("verification.confirm.instructions")}</p>
                    <button className="login-submit" type="button" disabled={status === "working"} onClick={confirm}>
                        {t(status === "working" ? "verification.confirm.working" : "verification.confirm.submit")}
                    </button>
                </>}
                {error && <p className="login-error" role="alert">{t(error)}</p>}
                {(!token || status === "invalid") && <VerificationRequest />}
            </>}
            <p className="login-register"><a href="/login">{t("backToLogin")}</a></p>
        </section>
    </main>;
}
