import { Link } from "react-router-dom";
import { Trans, useTranslation } from "../../i18n";
import DashboardIcon from "../DashboardIcon";
import { formatTokenAmount } from "../tokens/tokenRules";
import { Deadline, GameFacts, GameModes, MapName, PlayerFlag } from "./GameFacts";
import formatCountryName from "./formatCountryName";
import formatDuration from "./formatDuration";
import { phaseLabelParts } from "./formatPhaseLabel";

function Result({ game, player }) {
    const { t, i18n } = useTranslation("dashboard");
    const locale = i18n.resolvedLanguage;
    const countryName = entry => formatCountryName(entry.country, entry.country_name, t, locale);
    if (player?.surrendered_at) return <div className="hq-status surrendered">
        <DashboardIcon name="close" />
        <div>
            <strong>{t("common:game.status.surrendered")}</strong>
            <div><Trans t={t} i18nKey="gameCard.surrendered" components={{
                date: <time dateTime={player.surrendered_at}>{new Date(player.surrendered_at).toLocaleDateString(locale)}</time>,
            }} /></div>
        </div>
    </div>;
    return <div className="hq-status done">
        <DashboardIcon name="ranking" size={26} />
        <div>
            {game.result_type === "draw" && game.termination_reason !== "surrender"
                ? <p>{t("gameCard.draw", { countries: (game.draw_participants ?? []).map(countryName).join(", ") })}</p>
                : game.winner && <p><Trans t={t} i18nKey="gameCard.winner" components={{
                    country: <strong>{countryName(game.winner)}</strong>,
                    player: <>{game.winner.username}</>,
                }} /></p>}
            {!game.winner && game.result_type !== "draw" && <strong>{t("common:game.status.finished")}</strong>}
            {game.finished_at && <p><Trans t={t} i18nKey="gameCard.finished" components={{
                date: <time dateTime={game.finished_at}>{new Date(game.finished_at).toLocaleDateString(locale)}</time>,
            }} /></p>}
        </div>
    </div>;
}

function LobbyStatus({ game, view }) {
    const { t } = useTranslation("dashboard");
    return <div className="hq-status pending">
        <DashboardIcon name={game.is_public ? "public" : "key"} size={26} />
        <div>
            <strong>{t("menu.vacancies", { count: Math.max(0, (game.max_players ?? 0) - (game.players?.length ?? 0)) })}</strong>
            <div>{t(game.is_public ? "common:game.visibility.public" : "common:game.visibility.private")}</div>
            {view === "waiting" && !game.is_public && game.invite_code && <Trans t={t} i18nKey="gameCard.inviteValue"
                components={{ code: <code>{game.invite_code}</code> }} />}
        </div>
    </div>;
}

export default function HomeGameCard({ id, game, player, view, availableTokens, onJoin }) {
    const { t, i18n } = useTranslation("dashboard");
    const { season, year, type } = phaseLabelParts(game.current_phase, t);
    const pending = Boolean(game.pending_action);
    const finished = view === "finished";
    const joining = view === "public";
    const lobby = joining || view === "waiting";
    const stake = joining ? game.join_token_stake ?? game.token_stake ?? 100 : player?.token_stake ?? game.token_stake;
    const affordable = availableTokens != null && availableTokens >= stake;
    const action = finished ? "gameCard.showResult" : lobby ? "gameCard.openLobby" : pending ? "menu.order" : "menu.open";
    return <article id={id} className={`home-game-card home-game-card--${view} hq-detail`}>
        <header>
            <h3>{game.name}</h3>
            {!lobby && player?.country && <div><PlayerFlag player={player} />
                <Trans t={t} i18nKey="gameCard.country" components={{
                    name: <strong>{formatCountryName(player.country, player.country_name, t, i18n.resolvedLanguage)}</strong>,
                }} />
            </div>}
        </header>
        <div className="hq-detail-body">
            {view !== "active" && <GameModes game={game} />}
            {finished && <Result game={game} player={player} />}
            {lobby && <LobbyStatus game={game} view={view} />}
            {view === "active" && <div className={pending ? "hq-status pending" : "hq-status done"}>
                <DashboardIcon name={pending ? "pending" : "done"} size={26} />
                <div><strong>{t(pending ? "menu.pending" : "menu.done")}</strong>
                    <Deadline phase={game.current_phase} /></div>
            </div>}
            <dl className="hq-facts">
                <div><dt>{t("create.map")}</dt><dd className="home-game-card__map">
                    <MapName game={game} />
                </dd></div>
                {view === "active" && game.current_phase && <div><dt>{t("menu.phase")}</dt><dd>
                    <Trans t={t} i18nKey="gameCard.phase" components={{
                        season: <>{t("gameCard.season", { name: season, year })}</>, phaseType: <>{type}</>,
                    }} />
                </dd></div>}
                <div><dt>{t("gameCard.players")}</dt><dd>{t("gameCard.playerCount", {
                    joined: game.players?.length ?? 0, total: game.max_players ?? "",
                })}</dd></div>
                {lobby && <div><dt>{t("common:game.movement")}</dt>
                    <dd>{formatDuration(game.movement_duration_minutes ?? game.turn_duration_minutes)}</dd></div>}
                {finished && !player?.surrendered_at && player?.token_payout != null && <div>
                    <dt>{t("menu.payout")}</dt><dd>{formatTokenAmount(player.token_payout, t)}</dd>
                </div>}
                {stake != null && <div><dt>{t("menu.stake")}</dt><dd>{formatTokenAmount(stake, t)}</dd></div>}
            </dl>
            {joining && stake > (game.token_stake ?? 100) && <p className="hq-stake-note">
                <Trans t={t} i18nKey="gameCard.joinStake" components={{ amount: <strong>{formatTokenAmount(stake, t)}</strong> }} />
                {t("gameCard.basicStakeNote")}
            </p>}
            <div className="home-game-card__action">
                <details>
                    <summary>{t("menu.details")} <DashboardIcon name="down" size={16} /></summary>
                    {view === "active" && <GameModes game={game} />}
                    <GameFacts game={game} finished={finished} lobby={lobby} />
                </details>
                {joining ? <button type="button" disabled={!onJoin || !affordable} onClick={() => onJoin(game.id)}
                    title={!onJoin ? t("guest.full") : !affordable ? t("join.unaffordableHint") : undefined}>
                    {t(!onJoin ? "guest.limit" : availableTokens != null && !affordable ? "join.insufficientTokens" : "join.submit")}
                    <DashboardIcon name="arrow" size={18} />
                </button> : <Link to={`/games/${game.id}`} className={pending || lobby ? "hq-order" : "hq-open"}>
                    {t(action)} <DashboardIcon name="arrow" size={18} />
                </Link>}
            </div>
        </div>
    </article>;
}
