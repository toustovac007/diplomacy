import { useState } from "react";
import { Link } from "react-router-dom";
import DashboardShell from "../DashboardShell";
import GameStatusBadge from "./GameStatusBadge";
import formatCountryName from "./formatCountryName";
import formatDuration from "./formatDuration";
import ConfirmGameDeletion from "./ConfirmGameDeletion";
import CountryDraft from "./CountryDraft";
import { formatScoring, formatTokenAmount } from "../tokens/tokenRules";
import { Trans, useTranslation } from "../../i18n";
import "./waitingLobby.css";
import MapRules from "./MapRules";

export default function WaitingLobby({ game, username, onLogout, onStart, starting, onDelete, deleting, error, message, refreshError, onPreferencesSaved }) {
    const { t, i18n } = useTranslation("game");
    const locale = i18n.resolvedLanguage;
    const [copyMessage, setCopyMessage] = useState("");
    const [confirmDelete, setConfirmDelete] = useState(false);
    const draftReady = !game.country_draft || game.players.every((player) => player.preferences_submitted);
    const copyCode = async () => {
        try {
            await navigator.clipboard.writeText(game.invite_code);
            setCopyMessage("lobby.invite.copied");
        } catch {
            setCopyMessage("lobby.invite.copyFailed");
        }
    };
    const settings = [
        ["labels.creator", game.creator],
        ["dashboard:create.map", game.map_info?.name ?? t("dashboard:create.defaultMap")],
        ["dashboard:create.visibility", game.is_public ? t("common:game.visibility.public") : t("common:game.visibility.private")],
        ["settings.communication", game.gunboat ? t("dashboard:create.gunboat") : t("settings.chatEnabled")],
        ["lobby.settings.countries", game.country_draft ? t("settings.preferredCountries") : t("settings.randomCountries")],
        ["lobby.settings.maxPlayers", game.max_players],
        ["common:game.movement", formatDuration(game.movement_duration_minutes)],
        ["common:game.retreat", formatDuration(game.retreat_duration_minutes)],
        ["dashboard:create.winterAdjustments", formatDuration(game.adjustment_duration_minutes)],
        ["lobby.settings.stake", formatTokenAmount(game.token_stake ?? 100, t)],
        ["dashboard:feedback.fields.scoring", formatScoring(game.scoring ?? "dss", t)],
        ["dashboard:gameCard.bank", formatTokenAmount(game.token_pot_remaining ?? game.token_pot ?? 0, t)],
    ];
    return <DashboardShell username={username} onLogout={onLogout}>
        <main className="waiting-lobby">
            <header className="waiting-lobby__header">
                <Link to="/">{t("navigation.backToGames")}</Link>
                <p className="waiting-lobby__eyebrow">{t("lobby.title")}</p>
                <h1>{game.name}</h1>
                <div className="waiting-lobby__summary"><GameStatusBadge status={game.status} />
                    <span>{t("lobby.playerCount", { joined: game.players.length ?? "", total: game.max_players ?? "" })}</span></div>
                {refreshError && <p role="status">{refreshError}</p>}
            </header>
            <div className="waiting-lobby__grid">
                <div className="waiting-lobby__main">
                <section className="waiting-lobby__card" aria-labelledby="lobby-players-title">
                    <h2 id="lobby-players-title">{t("dashboard:gameCard.players")}</h2>
                    <ul className="waiting-lobby__players">
                        {game.players.map((player) => <li key={player.id}>
                            <strong>{player.username}</strong>
                            <div className="waiting-lobby__player-labels">
                                {player.username === game.creator && <span>{t("labels.creator")}</span>}
                                {player.username === username && <span>{t("labels.you")}</span>}
                                {(player.country_name || player.country) && <span>{formatCountryName(player.country, player.country_name, t, locale)}</span>}
                                {player.token_stake != null && <span>{t("lobby.playerStake", { amount: player.token_stake ?? "" })}</span>}
                                {game.country_draft && <span>{player.preferences_submitted ? t("lobby.preferencesSaved") : t("lobby.preferencesPending")}</span>}
                            </div>
                        </li>)}
                    </ul>
                    <div className="waiting-lobby__start">
                        {game.creator === username ? <>
                            <p>{t("lobby.creatorNotice")}</p>
                            <button type="button" onClick={onStart} disabled={starting || deleting || confirmDelete || game.players.length < 2 || !draftReady}>
                                {starting ? t("lobby.starting") : t("lobby.start")}
                            </button>
                            {game.players.length < 2 && <p>{t("lobby.minimumPlayers")}</p>}
                            {!draftReady && <p>{t("lobby.preferencesRequired")}</p>}
                            <button className="waiting-lobby__delete" type="button" disabled={starting || deleting}
                                onClick={() => setConfirmDelete(true)}>{t("lobby.delete")}</button>
                        </> : <p>{t("lobby.waitingForCreator")}</p>}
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
                        <h2 id="lobby-invitation-title">{t("dashboard:gameCard.invite")}</h2>
                        <p>{t("lobby.invite.help")}</p>
                        <code className="game-invite-code">{game.invite_code}</code>
                        <button type="button" onClick={copyCode}>{t("lobby.invite.copy")}</button>
                        <p role="status" aria-live="polite">{copyMessage && t(copyMessage)}</p>
                    </section>}
                    <section className="waiting-lobby__card" aria-labelledby="lobby-settings-title">
                        <h2 id="lobby-settings-title">{t("lobby.settings.title")}</h2>
                        {game.map_key && game.map_key !== "standard" && <p>{t("lobby.settings.variantStake")}</p>}
                        <MapRules map={game.map_info} />
                        <dl className="waiting-lobby__settings">
                            {settings.map(([label, value]) => <div key={label}><dt>{t(label)}</dt><dd>{value}</dd></div>)}
                        </dl>
                        <p className="waiting-lobby__expiry">{t("lobby.autoDelete")}
                            {game.waiting_expires_at && <Trans t={t} i18nKey="lobby.expiresAt" components={{ expiry: <time dateTime={game.waiting_expires_at}>
                                {new Date(game.waiting_expires_at).toLocaleString(locale)}</time> }} />}</p>
                    </section>
                </div>
            </div>
        </main>
        {confirmDelete && <ConfirmGameDeletion gameName={game.name} deleting={deleting} error={error}
            onCancel={() => setConfirmDelete(false)} onConfirm={onDelete} />}
    </DashboardShell>;
}
