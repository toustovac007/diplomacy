import { formatFeedback, useTranslation } from "../../i18n";
import { useRef, useState } from "react";
import api from "../../services/api";

export default function SurrenderPanel({ gameId, onSurrendered }) {
    const { t } = useTranslation("game");
    const dialog = useRef(null);
    const pending = useRef(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    const surrender = async () => {
        if (pending.current) return;
        pending.current = true;
        setSaving(true);
        setError("");
        try {
            await api.post(`games/${gameId}/surrender/`);
            dialog.current?.close();
            onSurrendered();
        } catch (requestError) {
            setError(requestError.response?.data?.detail || { key: "surrender.failed" });
        } finally {
            pending.current = false;
            setSaving(false);
        }
    };

    return <section className="game-card surrender-panel">
        <h2>{t("surrender.title")}</h2>
        <button type="button" className="game-button--primary" onClick={() => {
            setError("");
            dialog.current.showModal();
        }}>{t("surrender.open")}</button>
        <dialog ref={dialog} className="lobby-confirm surrender-dialog" role="alertdialog"
            aria-labelledby="surrender-title" aria-describedby="surrender-description" aria-busy={saving}
            onCancel={(event) => { if (pending.current) event.preventDefault(); }}>
            <h2 id="surrender-title">{t("surrender.confirmTitle")}</h2>
            <p id="surrender-description">{t("surrender.explanation")}</p>
            {error && <p role="alert">{formatFeedback(error, t)}</p>}
            <div className="lobby-confirm-actions">
                <button type="button" disabled={saving} onClick={() => dialog.current.close()}>{t("dashboard:gameCard.continue")}</button>
                <button type="button" className="game-button--primary" disabled={saving} onClick={surrender}>
                    {saving ? t("surrender.confirming") : t("surrender.confirm")}
                </button>
            </div>
        </dialog>
    </section>;
}
