import { useRef, useState } from "react";
import api from "../../services/api";

export default function SurrenderPanel({ gameId, onSurrendered }) {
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
            setError(requestError.response?.data?.detail || "Hru se nepodařilo vzdát. Zkus to znovu.");
        } finally {
            pending.current = false;
            setSaving(false);
        }
    };

    return <section className="game-card surrender-panel">
        <h2>Vzdání hry</h2>
        <button type="button" className="game-button--primary" onClick={() => {
            setError("");
            dialog.current.showModal();
        }}>Vzdát se</button>
        <dialog ref={dialog} className="lobby-confirm surrender-dialog" role="alertdialog"
            aria-labelledby="surrender-title" aria-describedby="surrender-description" aria-busy={saving}
            onCancel={(event) => { if (pending.current) event.preventDefault(); }}>
            <h2 id="surrender-title">Opravdu se chceš vzdát?</h2>
            <p id="surrender-description">Přijmeš prohru a tvoje sázka zůstane v banku hry. Tvoje jednotky i zásobovací centra přejdou pod neutrální správu. Vzdání nelze vrátit.</p>
            {error && <p role="alert">{error}</p>}
            <div className="lobby-confirm-actions">
                <button type="button" disabled={saving} onClick={() => dialog.current.close()}>Pokračovat ve hře</button>
                <button type="button" className="game-button--primary" disabled={saving} onClick={surrender}>
                    {saving ? "Potvrzuji…" : "Ano, vzdát se a přijmout prohru"}
                </button>
            </div>
        </dialog>
    </section>;
}
