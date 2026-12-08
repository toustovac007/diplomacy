import { useTranslation } from "../../i18n";
import { useEffect, useRef } from "react";

export default function ConfirmGameDeletion({ gameName, deleting, error, onCancel, onConfirm }) {
    const { t } = useTranslation("game");
    const panel = useRef(null);
    const cancel = useRef(null);
    useEffect(() => {
        const previous = document.activeElement;
        const overflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        cancel.current?.focus();
        return () => { document.body.style.overflow = overflow; if (previous?.isConnected) previous.focus(); };
    }, []);
    useEffect(() => { if (deleting) panel.current?.focus(); else cancel.current?.focus(); }, [deleting]);
    return <div className="lobby-confirm-backdrop" onClick={(event) => {
        if (event.target === event.currentTarget && !deleting) onCancel();
    }}>
        <section ref={panel} className="lobby-confirm" role="alertdialog" aria-modal="true"
            aria-labelledby="delete-game-title" aria-describedby="delete-game-description"
            aria-busy={deleting} tabIndex={-1} onKeyDown={(event) => {
                if (event.key === "Escape") { event.preventDefault(); if (!deleting) onCancel(); }
                if (event.key === "Tab") {
                    const buttons = [...panel.current.querySelectorAll("button:not(:disabled)")];
                    if (!buttons.length) { event.preventDefault(); return; }
                    const first = buttons[0], last = buttons.at(-1);
                    const outside = document.activeElement === panel.current || !panel.current.contains(document.activeElement);
                    if (event.shiftKey && (outside || document.activeElement === first)) { event.preventDefault(); last.focus(); }
                    else if (!event.shiftKey && (outside || document.activeElement === last)) { event.preventDefault(); first.focus(); }
                }
            }}>
            <h2 id="delete-game-title">{t("lobby.confirmDelete.title")}</h2>
            <p id="delete-game-description">{t("lobby.confirmDelete.explanation", { gameName })}</p>
            {error && <p role="alert">{error}</p>}
            <div className="lobby-confirm-actions">
                <button ref={cancel} type="button" disabled={deleting} onClick={onCancel}>{t("lobby.confirmDelete.keep")}</button>
                <button type="button" disabled={deleting} onClick={onConfirm}>{deleting ? t("lobby.confirmDelete.deleting") : t("lobby.confirmDelete.confirm")}</button>
            </div>
        </section>
    </div>;
}
