import { useRef, useState } from "react";
import api from "../../services/api";
import { COUNTRY_COLORS } from "./countryColors";
import "./countryDraft.css";

const standardCountries = [
    ["AUS", "Rakousko-Uhersko"], ["ENG", "Anglie"], ["FRA", "Francie"],
    ["GER", "Německo"], ["ITA", "Itálie"], ["RUS", "Rusko"], ["TUR", "Turecko"],
];

export default function CountryDraft({ game, disabled, onSaved }) {
    const countries = game.map_info?.countries?.map(({code, name}) => [code, name]) ?? standardCountries;
    const [order, setOrder] = useState(() => game.country_preferences ?? countries.map(([code]) => code));
    const [saved, setSaved] = useState(game.country_preferences ?? null);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");
    const dragged = useRef(null);
    const pending = useRef(false);
    const list = useRef(null);
    const locked = disabled || saving;
    const dirty = !saved || saved.join() !== order.join();

    const move = (code, target) => {
        if (locked || target < 0 || target >= order.length) return;
        setOrder((previous) => {
            const next = previous.filter((item) => item !== code);
            next.splice(target, 0, code);
            return next;
        });
        setMessage(`${countries.find(([id]) => id === code)[1]}: priorita ${target + 1}.`);
        queueMicrotask(() => list.current?.querySelector(`[data-country="${code}"] .country-draft-handle`)?.focus());
    };

    const save = async (event) => {
        event.preventDefault();
        if (pending.current || locked) return;
        pending.current = true;
        setSaving(true);
        setError("");
        try {
            const { data } = await api.put(`games/${game.id}/country-preferences/`, { preferences: order });
            setSaved(data.preferences);
            setMessage("Preference jsou uložené. Před spuštěním je můžeš znovu upravit.");
            onSaved?.(data.preferences);
        } catch (cause) {
            setError(cause.response?.data?.detail || "Preference se nepodařilo uložit. Zkus to znovu.");
        } finally {
            pending.current = false;
            setSaving(false);
        }
    };

    return <form className="country-draft" onSubmit={save} aria-labelledby="country-draft-title">
        <h2 id="country-draft-title">Draftování národů</h2>
        <p id="country-draft-help">Přetáhni národy do svého pořadí, nebo použij šipky. 1 = chci nejvíc, {countries.length} = chci nejméně.</p>
        <div className="country-draft-axis" aria-hidden="true"><span>Chci nejvíc</span><span>Chci nejméně</span></div>
        <ol className="country-draft-list" ref={list} aria-describedby="country-draft-help">
            {order.map((code, index) => {
                const name = countries.find(([id]) => id === code)[1];
                return <li key={code} data-country={code} style={{ "--country-color": COUNTRY_COLORS[code] ?? "var(--app-gold)" }}
                    draggable={!locked} onDragStart={(event) => {
                        dragged.current = code;
                        event.dataTransfer.setData("text/plain", code);
                        event.dataTransfer.effectAllowed = "move";
                    }} onDragEnd={() => { dragged.current = null; }}
                    onDragOver={(event) => { if (dragged.current && !locked) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; } }}
                    onDrop={(event) => {
                        event.preventDefault();
                        if (dragged.current) move(dragged.current, index);
                        dragged.current = null;
                    }}>
                    <span className="country-draft-rank">{index + 1}</span>
                    <button type="button" className="country-draft-handle" disabled={locked}
                        aria-label={`${name}, priorita ${index + 1}. Šipkami vlevo a vpravo změň pořadí.`}
                        onKeyDown={(event) => {
                            const target = event.key === "ArrowLeft" ? index - 1 : event.key === "ArrowRight" ? index + 1
                                : event.key === "Home" ? 0 : event.key === "End" ? order.length - 1 : null;
                            if (target === null) return;
                            event.preventDefault();
                            move(code, target);
                        }}><span className="country-draft-code">{code}</span><span>{name}</span></button>
                    <div className="country-draft-arrows">
                        <button type="button" disabled={locked || index === 0} aria-label={`Posunout ${name} doleva`}
                            onClick={() => move(code, index - 1)}>←</button>
                        <button type="button" disabled={locked || index === order.length - 1} aria-label={`Posunout ${name} doprava`}
                            onClick={() => move(code, index + 1)}>→</button>
                    </div>
                </li>;
            })}
        </ol>
        <p className="country-draft-explanation">Pořadí vidíš jen ty. Při spuštění vybereme rozdělení s nejlepším součtem preferencí;
            mezi stejně dobrými možnostmi rozhodne náhoda. Každý dostane jiný národ, první volba není zaručená.</p>
        <div className="country-draft-save"><button type="submit" disabled={locked || !dirty}>
            {saving ? "Ukládám…" : "Uložit preference"}</button>
            <span>{dirty ? "Neuložené pořadí" : "Uloženo"}</span></div>
        <p role="status" aria-live="polite">{message}</p>
        {error && <p role="alert">{error}</p>}
    </form>;
}
