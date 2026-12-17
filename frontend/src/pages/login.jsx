import { useState } from "react";
import { useAuth } from "../context/AuthContext";
import { useTranslation } from "../i18n";
import LanguageSwitcher from "../components/LanguageSwitcher";
import SocialLogin from "../components/SocialLogin";
import VerificationRequest from "../components/VerificationRequest";
import leftArtwork from "../assets/auth/login-left.png";
import rightArtwork from "../assets/auth/login-right.png";
import "./login.css";

function Login({ onRegisterClick }) {
    const { login, loginAsGuest } = useAuth();
    const { t } = useTranslation(["auth", "common"]);

    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [verification, setVerification] = useState(false);

    const handleLogin = async (event) => {
        event.preventDefault();
        setError("");

        try {
            await login(username, password);
        } catch (error) {
            console.error("Authentication request failed", error.response?.status);

            if (error.response?.data?.detail === "email_not_verified") {
                setError("login.errors.emailNotVerified");
                setVerification(true);
            } else if (error.response?.status === 401) {
                setError("login.errors.invalidCredentials");
            } else {
                setError("login.errors.failed");
            }
        }
    };

    return (
        <main className="login-page">
            <div className="login-artwork" aria-hidden="true">
                <img className="login-artwork__left" src={leftArtwork} alt="" />
                <img className="login-artwork__right" src={rightArtwork} alt="" />
            </div>
            <section className="login-card" aria-labelledby="login-title">
                <LanguageSwitcher />
                <header className="login-card__header">
                    <img className="login-mark" src="/diplomacie-mark.svg" width="128" height="128" alt="" />
                    <h1 id="login-title">{t("common:appName")}</h1>
                    <p>{t("login.subtitle")}</p>
                </header>
                <div className="login-card__body">
                    <SocialLogin onGuest={loginAsGuest} />
                    <section className="login-card__credentials" aria-labelledby="login-form-title">
                        <h2 id="login-form-title">{t("login.title")}</h2>
                        <form className="login-form" onSubmit={handleLogin}>
                            <div className="login-field">
                                <label htmlFor="login-username">{t("fields.username")}</label>
                                <input
                                    id="login-username"
                                    name="username"
                                    autoComplete="username"
                                    type="text"
                                    value={username}
                                    onChange={(event) => setUsername(event.target.value)}
                                />
                            </div>

                            <div className="login-field">
                                <label htmlFor="login-password">{t("fields.password")}</label>
                                <input
                                    id="login-password"
                                    name="password"
                                    autoComplete="current-password"
                                    type="password"
                                    value={password}
                                    onChange={(event) => setPassword(event.target.value)}
                                />
                            </div>

                            <button className="login-submit" type="submit">
                                {t("login.submit")}
                            </button>
                        </form>
                        {error && <p className="login-error" role="alert">{t(error)}</p>}
                        <div className="login-account-links">
                            <span>{t("login.registerPrompt")}{" "}
                                <button type="button" onClick={onRegisterClick}>{t("login.registerLink")}</button>
                            </span>
                            <button type="button" aria-expanded={verification} onClick={() => setVerification((visible) => !visible)}>
                                {t("login.verifyLink")}
                            </button>
                        </div>
                        {verification && <VerificationRequest />}
                    </section>
                </div>
            </section>
        </main>
    );
}

export default Login;
