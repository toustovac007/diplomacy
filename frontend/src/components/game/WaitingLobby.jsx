import { useState } from "react";
import { Link } from "react-router-dom";
import DashboardShell from "../DashboardShell";
import GameStatusBadge from "./GameStatusBadge";
import formatDuration from "./formatDuration";
import ConfirmGameDeletion from "./ConfirmGameDeletion";
import CountryDraft from "./CountryDraft";
import { formatScoring } from "../tokens/tokenRules";
import { useTranslation } from "../../i18n";
import "./waitingLobby.css";
import MapRules from "./MapRules";

export default function WaitingLobby({ game, username, onLogout, onStart, starting, onDelete, deleting, error, message, refreshError, onPreferencesSaved }) {
    const { t } = useTranslation("common");
    const [copyMessage, setCopyMessage] = useState("");
    const [confirmDelete, setConfirmDelete] = useState(false);
    const draftReady = !game.country_draft || game.players.every((player) => player.preferences_submitted);
    const copyCode = async () => {
        try {
            await navigator.clipboard.writeText(game.invite_code);
            setCopyMessage("Kód zkopírován.");
        } catch {
            setCopyMessage("Kód se nepodařilo zkopírovat. Označ ho a zkopíruj ručně.");
        }
    };
    const settings = [
        ["Zakladatel", game.creator],
        ["Mapa", game.map_info?.name ?? "Standard Diplomacy"],
        ["Viditelnost", game.is_public ? "Veřejná" : "Soukromá"],
        ["Komunikace", game.gunboat ? "Gunboat – bez chatu" : "Chat povolen"],
        ["Přidělení národů", game.country_draft ? "Podle preferencí" : "Náhodně"],
        ["Maximální počet hráčů", game.max_players],
        ["Pohyby", formatDuration(game.movement_duration_minutes)],
        ["Ústupy", formatDuration(game.retreat_duration_minutes)],
        ["Zimní úpravy", formatDuration(game.adjustment_duration_minutes)],
        ["Sázka na hráče", `${game.token_stake ?? 100} tokenů`],
        ["Bodování", formatScoring(game.scoring ?? "dss", t)],
        ["Bank", `${game.token_pot_remaining ?? game.token_pot ?? 0} tokenů`],
    ];
    return <DashboardShell username={username} onLogout={onLogout}>
        <main className="waiting-lobby">
            <header className="waiting-lobby__header">
                <Link to="/">← Zpět na moje hry</Link>
                <p className="waiting-lobby__eyebrow">Lobby</p>
                <h1>{game.name}</h1>
                <div className="waiting-lobby__summary"><GameStatusBadge status={game.status} />
                    <span>Hráči {game.players.length} / {game.max_players}</span></div>
                {refreshError && <p role="status">{refreshError}</p>}
            </header>
            <div className="waiting-lobby__grid">
                <div className="waiting-lobby__main">
                <section className="waiting-lobby__card" aria-labelledby="lobby-players-title">
                    <h2 id="lobby-players-title">Hráči</h2>
                    <ul className="waiting-lobby__players">
                        {game.players.map((player) => <li key={player.id}>
                            <strong>{player.username}</strong>
                            <div className="waiting-lobby__player-labels">
                                {player.username === game.creator && <span>Zakladatel</span>}
                                {player.username === username && <span>Ty</span>}
                                {player.country_name && <span>{player.country_name}</span>}
                                {player.token_stake != null && <span>Vklad: {player.token_stake} tokenů</span>}
                                {game.country_draft && <span>{player.preferences_submitted ? "Preference uloženy" : "Čeká na preference"}</span>}
                            </div>
                        </li>)}
                    </ul>
                    <div className="waiting-lobby__start">
                        {game.creator === username ? <>
                            <p>Jsi zakladatel této hry.</p>
                            <button type="button" onClick={onStart} disabled={starting || deleting || confirmDelete || game.players.length < 2 || !draftReady}>
                                {starting ? "Spouštím…" : "Spustit hru"}
                            </button>
                            {game.players.length < 2 && <p>Pro spuštění jsou potřeba alespoň 2 hráči.</p>}
                            {!draftReady && <p>Před spuštěním musí všichni hráči uložit preference národů.</p>}
                            <button className="waiting-lobby__delete" type="button" disabled={starting || deleting}
                                onClick={() => setConfirmDelete(true)}>Smazat hru</button>
                        </> : <p>Čeká se, až zakladatel spustí hru.</p>}
                        {error && !confirmDelete && <p role="alert">{error}</p>}
                        {message && <p role="status">{message}</p>}
                    </div>
                </section>
                {game.country_draft && <section className="waiting-lobby__card">
                    <CountryDraft key={`${game.id}:${username}`} game={game} disabled={starting || deleting || confirmDelete} onSaved={onPreferencesSaved} />
                </section>}
                </div>
                <div className="waiting-lobby__side">
                    {game.invite_code && <section className="waiting-lobby__card game-lobby-invitation" aria-labelledby="lobby-invitation-title">
                        <h2 id="lobby-invitation-title">Pozvánka</h2>
                        <p>Sdílej tento kód s hráči, které chceš pozvat do hry.</p>
                        <code className="game-invite-code">{game.invite_code}</code>
                        <button type="button" onClick={copyCode}>Zkopírovat kód</button>
                        <p role="status" aria-live="polite">{copyMessage}</p>
                    </section>}
                    <section className="waiting-lobby__card" aria-labelledby="lobby-settings-title">
                        <h2 id="lobby-settings-title">Nastavení hry</h2>
                        {game.map_key && game.map_key !== "standard" && <p>Basic účty platí dvojnásobek základního vkladu. Premium účty platí základní vklad.</p>}
                        <MapRules map={game.map_info} />
                        <dl className="waiting-lobby__settings">
                            {settings.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
                        </dl>
                        <p className="waiting-lobby__expiry">Pokud se 48 hodin nepřipojí nový hráč, hra se automaticky smaže a sázky se vrátí.
                            {game.waiting_expires_at && <> Bez dalšího připojení vyprší <time dateTime={game.waiting_expires_at}>
                                {new Date(game.waiting_expires_at).toLocaleString("cs-CZ")}</time>.</>}</p>
                    </section>
                </div>
            </div>
        </main>
        {confirmDelete && <ConfirmGameDeletion gameName={game.name} deleting={deleting} error={error}
            onCancel={() => setConfirmDelete(false)} onConfirm={onDelete} />}
    </DashboardShell>;
}
