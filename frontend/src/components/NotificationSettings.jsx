import { useEffect, useState } from "react";
import api from "../services/api";
import { useTranslation } from "../i18n";

const fields = [
    "email_phase_started",
    "email_deadline_reminder",
    "email_chat_message",
    "email_draw_events",
    "email_game_finished",
];

export default function NotificationSettings() {
    const { t } = useTranslation("dashboard");
    const [preferences, setPreferences] = useState(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        api.get("notifications/preferences/", { signal: controller.signal })
            .then(({ data }) => { setPreferences(data); setError(""); })
            .catch(() => { if (!controller.signal.aborted) setError("notifications.loadFailed"); });
        return () => controller.abort();
    }, [attempt]);

    const save = async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true); setError(""); setMessage("");
        try {
            const response = await api.patch("notifications/preferences/", preferences);
            setPreferences(response.data);
            setMessage("notifications.saved");
        } catch { setError("notifications.saveFailed"); }
        finally { setBusy(false); }
    };
    return <section className="notification-settings" aria-labelledby="notification-settings-title">
        <h2 id="notification-settings-title">{t("notifications.title")}</h2>
        {error && <p role="alert">{t(error)}</p>}
        {message && <p role="status">{t(message)}</p>}
        {!preferences ? <>{error ? <button onClick={() => setAttempt(attempt + 1)}>{t("common:retry")}</button> : <p>{t("notifications.loading")}</p>}</>
            : <form onSubmit={save}>
                <fieldset disabled={busy}><legend>{t("notifications.emailOptions")}</legend>
                    {fields.map((field) => <label key={field}>
                        <input type="checkbox" checked={preferences[field]} onChange={(event) => {
                            setPreferences({ ...preferences, [field]: event.target.checked }); setMessage("");
                        }} /> {t(`notifications.fields.${field}`)}
                    </label>)}
                    <button type="submit">{t(busy ? "notifications.saving" : "notifications.save")}</button>
                </fieldset>
            </form>}
    </section>;
}
