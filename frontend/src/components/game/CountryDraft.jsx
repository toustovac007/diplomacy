import { useEffect, useRef, useState } from "react";
import api from "../../services/api";
import { COUNTRY_COLORS } from "./countryColors";
import "./countryDraft.css";

const standardCountries = [
    ["AUS", "Rakousko-Uhersko"], ["ENG", "Anglie"], ["FRA", "Francie"],
    ["GER", "Německo"], ["ITA", "Itálie"], ["RUS", "Rusko"], ["TUR", "Turecko"],
];

const czechCountryNames = {
    ARABIA: "Arábie", AXUM: "Aksúmská říše", BYZANTINUM: "Byzantská říše", CHINA: "Čína",
    DENMARK: "Dánsko", FRANCE: "Francie", GERMANY: "Německo", KHAZARIA: "Chazarská říše",
    RUSSIA: "Rusko", SPAIN: "Španělsko", TURAN: "Turán", SRIVIJAYA: "Šrívidžaja",
    WAGADU: "Ghanská říše", INDIA: "Indie", CARTHAGE: "Kartágo", GREECE: "Řecko",
    PERSIA: "Persie", ROME: "Řím", USSR: "SSSR", BRITAIN: "Británie", ITALY: "Itálie",
    POLAND: "Polsko", TURKEY: "Turecko", UKRAINE: "Ukrajina", MEXICO: "Mexiko",
    CUBA: "Kuba", CALIFORNIA: "Kalifornie", BRITISH_COLUMBIA: "Britská Kolumbie",
};

function edgeSpeed(pointerX, list) {
    const { left, right, width } = list.getBoundingClientRect();
    const edge = Math.min(64, width / 4);
    if (!edge || pointerX < left || pointerX > right) return 0;
    const leftDepth = Math.max(0, left + edge - pointerX) / edge;
    const rightDepth = Math.max(0, pointerX - (right - edge)) / edge;
    return (rightDepth - leftDepth) * 950;
}

export default function CountryDraft({ game, disabled, onSaved }) {
    const variant = game.map_key && game.map_key !== "standard";
    const countries = game.map_info?.countries?.map(({code, name}) => [code, name]) ?? standardCountries;
    const czechName = (code) => {
        const name = countries.find(([id]) => id === code)[1];
        return variant ? czechCountryNames[code] ?? name : name;
    };
    const [order, setOrder] = useState(() => game.country_preferences ?? countries.map(([code]) => code));
    const [saved, setSaved] = useState(game.country_preferences ?? null);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");
    const dragged = useRef(null);
    const pending = useRef(false);
    const scroll = useRef({ frame: 0, pointerX: null });
    const list = useRef(null);
    const locked = disabled || saving;
    const dirty = !saved || saved.join() !== order.join();

    useEffect(() => {
        const activeScroll = scroll.current;
        return () => {
            if (activeScroll.frame) window.cancelAnimationFrame(activeScroll.frame);
        };
    }, []);

    const stopScrolling = () => {
        if (scroll.current.frame) window.cancelAnimationFrame(scroll.current.frame);
        scroll.current.frame = 0;
        scroll.current.pointerX = null;
    };

    const finishDrag = () => {
        dragged.current = null;
        stopScrolling();
    };

    const onDragOver = (event) => {
        if (!dragged.current || locked) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        const viewport = event.currentTarget;
        const activeScroll = scroll.current;
        activeScroll.pointerX = event.clientX;
        if (activeScroll.frame) return;

        let previousTime;
        function step(time) {
            activeScroll.frame = 0;
            if (!dragged.current || activeScroll.pointerX === null) return;
            const speed = edgeSpeed(activeScroll.pointerX, viewport);
            if (!speed || (speed < 0 && viewport.scrollLeft <= 0) ||
                (speed > 0 && viewport.scrollLeft + viewport.clientWidth >= viewport.scrollWidth - 1)) return;

            const elapsed = Math.min(32, time - (previousTime ?? time - 16));
            viewport.scrollLeft += Math.sign(speed) * Math.max(1, Math.round(Math.abs(speed) * elapsed / 1000));
            previousTime = time;
            activeScroll.frame = window.requestAnimationFrame(step);
        }
        activeScroll.frame = window.requestAnimationFrame(step);
    };

    const move = (code, target) => {
        if (locked || target < 0 || target >= order.length) return;
        setOrder((previous) => {
            const next = previous.filter((item) => item !== code);
            next.splice(target, 0, code);
            return next;
        });
        setMessage(`${czechName(code)}: priorita ${target + 1}.`);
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
        <ol className="country-draft-list" ref={list} aria-describedby="country-draft-help"
            onDragOver={onDragOver} onDragEnd={finishDrag} onDragLeave={(event) => {
                if (event.relatedTarget instanceof window.Node && event.currentTarget.contains(event.relatedTarget)) return;
                const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
                if (event.clientX <= left || event.clientX >= right || event.clientY <= top || event.clientY >= bottom) {
                    stopScrolling();
                }
            }}>
            {order.map((code, index) => {
                const originalName = countries.find(([id]) => id === code)[1];
                const name = czechName(code);
                const heading = variant ? originalName : code;
                return <li key={code} data-country={code} style={{ "--country-color": COUNTRY_COLORS[code] ?? "var(--app-gold)" }}
                    draggable={!locked} onDragStart={(event) => {
                        dragged.current = code;
                        event.dataTransfer.setData("text/plain", code);
                        event.dataTransfer.effectAllowed = "move";
                    }} onDrop={(event) => {
                        event.preventDefault();
                        if (dragged.current) move(dragged.current, index);
                        finishDrag();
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
                        }}><span className="country-draft-code">{heading}</span>
                        {heading !== name && <span>{name}</span>}</button>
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
