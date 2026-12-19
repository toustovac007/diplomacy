import { useState } from "react";
import { Link } from "react-router-dom";
import DashboardShell from "../DashboardShell";
import GameStatusBadge from "./GameStatusBadge";
import formatCountryName from "./formatCountryName";
import formatDuration from "./formatDuration";
import ConfirmGameDeletion from "./ConfirmGameDeletion";
import CountryDraft from "./CountryDraft";
import { GameReport } from "../../feedback/ReportForm";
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
    const free = Math.max(0, game.max_players - game.players.length);
    const mapKey = game.map_key || game.map_info?.key || "standard";
    const mapUrl = mapKey === "standard" ? "/maps/standard.svg" : `/maps/variants/${encodeURIComponent(mapKey)}.svg`;
    const mapName = game.map_info?.name ?? t("dashboard:create.defaultMap");
    const inviteUrl = `${window.location.origin}/#invite=${encodeURIComponent(game.invite_code)}`;
    const copyInvite = async (link) => {
        try {
            await navigator.clipboard.writeText(link ? inviteUrl : game.invite_code);
            setCopyMessage(link ? "lobby.invite.linkCopied" : "lobby.invite.copied");
        } catch {
            setCopyMessage(link ? "lobby.invite.linkFailed" : "lobby.invite.copyFailed");
        }
    };
    const settings = [
        ["labels.creator", game.creator],
        ["dashboard:create.visibility", game.is_public ? t("common:game.visibility.public") : t("common:game.visibility.private")],
        ["settings.communication", game.gunboat ? t("dashboard:create.gunboat") : t("settings.chatEnabled")],
        ["lobby.settings.countries", game.country_draft ? t("settings.preferredCountries") : t("settings.randomCountries")],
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
                <div className="fb-line">
                    <Link to="/">{t("navigation.backToGames")}</Link>
                    <div className="fb-line"><GameReport game={game} /></div>
                </div>
                <div className="lobby-heading">
                    <div>
                        <div className="waiting-lobby__eyebrow">{t("lobby.title")} <GameStatusBadge status={game.status} /></div>
                        <h1>{game.name}</h1>
                    </div>
                    <div className="waiting-lobby__summary" aria-live="polite">
                        <span>{t("lobby.playerCount", { joined: game.players.length, total: game.max_players })}</span>
                        <strong>{free ? t("dashboard:menu.vacancies", { count: free }) : t("lobby.full")}</strong>
                        <div className="lobby-seats" aria-hidden="true">
                            {Array.from({ length: game.max_players }, (_, index) =>
                                <i key={index} className={index < game.players.length ? "occupied" : ""} />)}
                        </div>
                    </div>
                </div>
                {refreshError && <p role="status">{refreshError}</p>}
            </header>
            {game.invite_code && <section className="game-lobby-invitation" aria-labelledby="lobby-invitation-title">
                <div>
                    <h2 id="lobby-invitation-title">{t("dashboard:gameCard.invite")}</h2>
                    <code className="game-invite-code">{game.invite_code}</code>
                </div>
                <div className="lobby-copy">
                    <button type="button" onClick={() => copyInvite(false)}>{t("lobby.invite.copy")}</button>
                    <button type="button" onClick={() => copyInvite(true)}>{t("lobby.invite.copyLink")}</button>
                </div>
                <div className="lobby-copy-message">
                    {!copyMessage && t("lobby.invite.help")}
                    <span role="status">{copyMessage && t(copyMessage)}</span>
                    {copyMessage === "lobby.invite.linkFailed" && <input readOnly value={inviteUrl}
                        aria-label={t("lobby.invite.copyLink")} onFocus={event => event.target.select()} />}
                </div>
            </section>}
            <div className="waiting-lobby__grid">
                <div className="waiting-lobby__main">
                <section className="waiting-lobby__card" aria-labelledby="lobby-players-title">
                    <h2 id="lobby-players-title">{t("dashboard:gameCard.players")}</h2>
                    <ul className="waiting-lobby__players">
                        {game.players.map((player, index) => <li key={player.id}>
                            <span className="lobby-seat" aria-hidden="true">{index + 1}</span>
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
                    <section className="waiting-lobby__card" aria-labelledby="lobby-settings-title">
                        <div className="lobby-map">
                            <div>
                                <h2 id="lobby-settings-title">{t("lobby.settings.title")}</h2>
                                <strong>{mapName}</strong>
                            </div>
                            <a href={mapUrl} target="_blank" rel="noreferrer" aria-label={t("lobby.preview", { map: mapName })}>
                                <img src={mapUrl} alt="" /><span aria-hidden="true">↗</span>
                            </a>
                        </div>
                        {game.map_key && game.map_key !== "standard" && <p>{t("lobby.settings.variantStake")}</p>}
                        {game.players.length < game.map_info?.max_players && (
                            <p>{t("lobby.neutralGarrison")}</p>
                        )}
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
