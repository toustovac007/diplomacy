import { useState } from "react";
import { Link } from "react-router-dom";
import { Trans, useTranslation } from "../../i18n";
import DashboardIcon from "../DashboardIcon";
import { formatTokenAmount } from "../tokens/tokenRules";
import CountryFlag from "./CountryFlag";
import { GameFacts, GameModes } from "./GameFacts";
import formatCountryName from "./formatCountryName";
import { phaseLabelParts } from "./formatPhaseLabel";

function Deadline({ phase }) {
    const { t, i18n } = useTranslation("dashboard");
    if (!phase?.deadline) return null;
    const date = new Date(phase.deadline);
    const locale = i18n.resolvedLanguage;
    return <time dateTime={phase.deadline} title={date.toLocaleString(locale)}>
        {t("menu.deadline", { date: date.toLocaleString(locale, {
            day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
        }) })}
    </time>;
}

function PlayerFlag({ player }) {
    const { t, i18n } = useTranslation("dashboard");
    return player?.country && <CountryFlag code={player.country}
        name={formatCountryName(player.country, player.country_name, t, i18n.resolvedLanguage)} />;
}

function ActiveDetail({ game, player }) {
    const { t, i18n } = useTranslation("dashboard");
    const { season, year, type } = phaseLabelParts(game.current_phase, t);
    const pending = Boolean(game.pending_action);
    const mapKey = game.map_key ?? game.map_info?.key ?? "standard";
    const stake = player?.token_stake ?? game.token_stake;
    return <article id="active-detail" className="home-game-card home-game-card--active hq-detail">
        <header>
            <h3>{game.name}</h3>
            {player?.country && <div><PlayerFlag player={player} />
                <Trans t={t} i18nKey="gameCard.country" components={{
                    name: <strong>{formatCountryName(player.country, player.country_name, t, i18n.resolvedLanguage)}</strong>,
                }} />
            </div>}
        </header>
        <div className="hq-detail-body">
            <div className={pending ? "hq-status pending" : "hq-status done"}>
                <DashboardIcon name={pending ? "pending" : "done"} size={26} />
                <div><strong>{t(pending ? "menu.pending" : "menu.done")}</strong>
                    <Deadline phase={game.current_phase} /></div>
            </div>
            <dl className="hq-facts">
                <div><dt>{t("create.map")}</dt><dd className="home-game-card__map">
                    {mapKey === "standard" ? t("gameCard.classicMap") : game.map_info?.name ?? mapKey}
                </dd></div>
                {game.current_phase && <div><dt>{t("menu.phase")}</dt><dd>
                    <Trans t={t} i18nKey="gameCard.phase" components={{
                        season: <>{t("gameCard.season", { name: season, year })}</>, phaseType: <>{type}</>,
                    }} />
                </dd></div>}
                <div><dt>{t("gameCard.players")}</dt><dd>{t("gameCard.playerCount", {
                    joined: game.players?.length ?? 0, total: game.max_players ?? "",
                })}</dd></div>
                {stake != null && <div><dt>{t("menu.stake")}</dt><dd>{formatTokenAmount(stake, t)}</dd></div>}
            </dl>
            <div className="home-game-card__action">
                <details>
                    <summary>{t("menu.details")} <DashboardIcon name="down" size={16} /></summary>
                    <GameModes game={game} />
                    <GameFacts game={game} includePlayers={false} />
                </details>
                <Link to={`/games/${game.id}`} className={pending ? "hq-order" : "hq-open"}>
                    {t(pending ? "menu.order" : "menu.open")} <DashboardIcon name="arrow" size={18} />
                </Link>
            </div>
        </div>
    </article>;
}

export default function ActiveGames({ games, username, pendingOnly }) {
    const { t } = useTranslation("dashboard");
    const [selectedId, setSelectedId] = useState(null);
    const visible = pendingOnly ? games.filter(game => game.pending_action) : games;
    const selected = visible.find(game => game.id === selectedId) ?? visible[0];
    const player = game => game.players?.find(member => member.username === username);
    if (!selected) return <p className="home-empty-state" role="status">{t("menu.noPending")}</p>;

    return <div className="hq-workspace">
        <div className="hq-list" role="group" aria-label={t("views.active.title")}>
            {visible.map(game => <button key={game.id} aria-pressed={game === selected}
                aria-controls="active-detail" onClick={() => setSelectedId(game.id)}>
                <PlayerFlag player={player(game)} />
                <span className="hq-row-title">
                    <strong>{game.name}</strong>
                    <Deadline phase={game.current_phase} />
                    {game.unread_count > 0 && <span className="home-game-card__unread">
                        <Trans t={t} i18nKey="gameCard.unread" components={{
                            badge: <span className="tab-badge" title={String(game.unread_count)}>
                                {game.unread_count > 99 ? "99+" : game.unread_count}
                            </span>,
                        }} />
                    </span>}
                </span>
                <span className={game.pending_action ? "pending" : "done"} role="img"
                    aria-label={t(game.pending_action ? "menu.pending" : "menu.done")}
                    title={t(game.pending_action ? "menu.pending" : "menu.done")}>
                    <DashboardIcon name={game.pending_action ? "pending" : "done"} size={24} />
                </span>
                <DashboardIcon name="right" size={18} />
            </button>)}
        </div>
        <ActiveDetail key={selected.id} game={selected} player={player(selected)} />
    </div>;
}
