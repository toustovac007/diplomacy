import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "../context/AuthContext";
import { useTranslation } from "../i18n";
import api from "../services/api";
import "./guestActions.css";

function GuestDialog({ action, onClose }) {
    const { user, loginAsGuest, issueGuestWords, registerGuest } = useAuth();
    const { t } = useTranslation("auth");
    const dialog = useRef(null);
    const title = useId();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [words, setWords] = useState("");
    const [email, setEmail] = useState("");
    const [remember, setRemember] = useState(false);
    const [username, setUsername] = useState("");

    useEffect(() => {
        const node = dialog.current;
        node.showModal();
        return () => node.close();
    }, []);

    const close = () => { if (!busy) onClose(); };
    const submit = async event => {
        event.preventDefault();
        if (busy) return;
        const fields = Object.fromEntries(new window.FormData(event.currentTarget));
        setError("");
        setBusy(true);
        try {
            if (action === "words") {
                setWords(await issueGuestWords());
            } else if (action === "recover") {
                await loginAsGuest({ code: fields.code.trim(), words: fields.words, remember });
                onClose();
            } else if (!email) {
                await api.post("users/guest/email/", { email: fields.email }, { timeout: 20000 });
                setEmail(fields.email);
            } else if (fields.password !== fields.repeat) {
                setError("register.errors.passwordMismatch");
            } else {
                await registerGuest({ email, username, password: fields.password, pin: fields.pin });
                onClose();
            }
        } catch (failure) {
            const { status, data } = failure.response ?? {};
            if (status === 429) setError("guest.slowDown");
            else if (action === "recover" && status === 400) setError("guest.invalid");
            else if (data?.detail === "invalid_pin") setError("guest.invalidPin");
            else if (data?.detail === "email_unavailable") setError("register.errors.emailTaken");
            else if (data?.username) setError("guest.usernameError");
            else if (data?.password) setError("guest.passwordError");
            else if (data?.email) setError("guest.emailError");
            else if (data?.detail === "delivery_failed") setError("guest.deliveryFailed");
            else setError("guest.requestFailed");
        } finally {
            setBusy(false);
        }
    };

    return <dialog className="guest-dialog" ref={dialog} aria-labelledby={title}
        onKeyDown={event => event.stopPropagation()}
        onCancel={event => { event.preventDefault(); close(); }}>
        <header>
            <h2 id={title}>{t(`guest.${action}`)}</h2>
            <button type="button" aria-label={t("dashboard:menu.close")} disabled={busy} onClick={close}>×</button>
        </header>
        <form onSubmit={submit}>
            {action === "words" && <>
                <div className="guest-number">{t("dashboard:guest.code")} <strong>{user.guest_code}</strong></div>
                {words ? <>
                    <output className="guest-words">{words}</output>
                    <p>{t("guest.saveWords")}</p>
                    <button type="button" onClick={close}>{t("guest.saved")}</button>
                </> : <>
                    <p>{t("guest.wordsHelp")}</p>
                    {user.has_recovery && <p className="guest-warning">{t("guest.replaceWarning")}</p>}
                    <button disabled={busy}>{t(user.has_recovery ? "guest.replace" : "guest.generate")}</button>
                </>}
            </>}
            {action === "recover" && <>
                <p>{t("guest.recoverHelp")}</p>
                <label>{t("dashboard:guest.code")}
                    <input name="code" inputMode="numeric" pattern="[0-9]{9}" maxLength={9}
                        autoComplete="off" placeholder="123456789" required />
                </label>
                <label>{t("guest.words")}
                    <input name="words" type="password" maxLength={128} autoComplete="off" required />
                </label>
                <label className="guest-check">
                    <input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} />
                    {t("guest.remember")}
                </label>
                <p className={remember ? "guest-warning" : ""}>{t(remember ? "guest.replaceBrowser" : "guest.temporary")}</p>
                <button disabled={busy}>{t("guest.enter")}</button>
            </>}
            {action === "upgrade" && !email && <>
                <p>{t("guest.upgradeHelp")}</p>
                <label>{t("fields.email")}<input type="email" name="email" autoComplete="email" maxLength={254} required /></label>
                <button disabled={busy}>{t("guest.sendPin")}</button>
            </>}
            {action === "upgrade" && email && <>
                <p>{t("guest.sentPin", { email })}</p>
                <label>{t("guest.pin")}
                    <input name="pin" inputMode="numeric" pattern="[0-9]{8}" maxLength={8} autoComplete="one-time-code" required />
                </label>
                <label>{t("fields.username")}
                    <input name="username" value={username} onChange={e => setUsername(e.target.value)}
                        autoComplete="username" maxLength={32} required />
                </label>
                <label>{t("fields.password")}
                    <input name="password" type="password" autoComplete="new-password" minLength={8} required />
                </label>
                <label>{t("register.passwordAgain")}
                    <input name="repeat" type="password" autoComplete="new-password" minLength={8} required />
                </label>
                <button disabled={busy}>{t("register.submit")}</button>
                <button type="button" className="guest-change" disabled={busy}
                    onClick={() => { setEmail(""); setError(""); }}>{t("guest.changeEmail")}</button>
            </>}
            {error && <p role="alert">{t(error)}</p>}
        </form>
    </dialog>;
}

export default function GuestActions({ profile = false, disabled = false }) {
    const { t } = useTranslation("auth");
    const [action, setAction] = useState(null);
    return <>
        {profile && <button type="button" onClick={() => setAction("words")}>{t("guest.words")}</button>}
        <button type="button" className="guest-recover" disabled={disabled} onClick={() => setAction("recover")}>
            {t(profile ? "guest.switch" : "guest.recover")}
        </button>
        {profile && <button type="button" onClick={() => setAction("upgrade")}>{t("guest.upgrade")}</button>}
        {action && createPortal(<GuestDialog action={action} onClose={() => setAction(null)} />, document.body)}
    </>;
}
