import { Link } from "react-router-dom";
import GameStatusBadge from "./GameStatusBadge";
import formatDuration from "./formatDuration";
import { formatScoring, formatTokenAmount } from "../tokens/tokenRules";
import { Trans, useTranslation } from "../../i18n";

export default function HomeGameCard({ game, variant, currentUsername, availableTokens, onJoin }) {
    const { t, i18n } = useTranslation("dashboard");
    const locale = i18n.resolvedLanguage;
    const player = (game.players ?? []).find((item) => item.username === currentUsername);
    const phase = game.current_phase;
    const finished = variant === "finished";
    const waiting = variant === "waiting" || variant === "join";
    const mapKey = game.map_key ?? game.map_info?.key ?? "standard";
    const premiumMap = mapKey !== "standard";
    const joinStake = game.join_token_stake ?? game.token_stake ?? 100;
    const affordable = availableTokens != null && availableTokens >= joinStake;
    const countryName = (entry) => {
        const name = entry.country_name || entry.country;
        if (locale === "cs" || premiumMap || !entry.country) return name;
        return t(`maps:countries.${entry.country}`, { defaultValue: name });
    };
    const season = locale !== "cs" && phase?.season
        ? t(`common:game.seasons.${phase.season}`, { defaultValue: phase.season_name ?? "" })
        : phase?.season_name ?? "";
    const phaseType = locale !== "cs" && phase?.phase_type
        ? t(`common:game.phaseTypes.${phase.phase_type}`, { defaultValue: phase.phase_type_name ?? "" })
        : phase?.phase_type_name;
    return <article className={`home-game-card home-game-card--${variant}`}>
        <div className="home-game-card__header">
            <h3>{game.name}</h3>
            <GameStatusBadge status={player?.surrendered_at ? "surrendered" : game.status} />
        </div>
        <p className="home-game-card__map">{premiumMap ? game.map_info?.name ?? mapKey : t("gameCard.classicMap")}</p>
        <p className="home-game-modes">
            {game.gunboat && <span>{t("common:game.gunboat")}</span>}
            {game.country_draft && <span>{t("gameCard.draftBadge")}</span>}
            {premiumMap && <span className="home-game-mode--premium">{t("common:accountTypes.premium")}</span>}
            {!premiumMap && !game.gunboat && !game.country_draft && <span>{t("gameCard.classicBadge")}</span>}
        </p>
        {variant === "join" && <p><Trans t={t} i18nKey="gameCard.joinStake"
            components={{ amount: <strong>{formatTokenAmount(joinStake, t)}</strong> }} />
            {joinStake > (game.token_stake ?? 100) && t("gameCard.basicStakeNote")}</p>}
        {!waiting && player?.country && <p><Trans t={t} i18nKey="gameCard.country"
            components={{ name: <strong>{countryName(player)}</strong> }} /></p>}
        {variant === "active" && <div className="home-game-card__meta">
            {phase && <>
                <p><Trans t={t} i18nKey="gameCard.phase" components={{
                    season: <strong>{t("gameCard.season", { name: season, year: phase.year ?? "" })}</strong>,
                    phaseType: <>{phaseType}</>,
                }} /></p>
                {phase.deadline && <p><Trans t={t} i18nKey="gameCard.deadline" components={{
                    deadline: <time dateTime={phase.deadline}>{new Date(phase.deadline).toLocaleString(locale)}</time>,
                }} /></p>}
            </>}

        </div>}
        <dl className="dashboard-game-stats">
            {game.token_stake != null && <div><dt>{t("gameCard.stakeAndScoring")}</dt><dd>{t("gameCard.stakeValue", {
                stake: game.token_stake, scoring: formatScoring(game.scoring, t) ?? "",
            })}</dd></div>}
            {game.token_pot != null && <div><dt>{t("gameCard.bank")}</dt><dd>
                {formatTokenAmount(finished ? game.token_pot : game.token_pot_remaining ?? game.token_pot, t)}
            </dd></div>}
            {game.players && <div><dt>{t("gameCard.players")}</dt><dd>{t("gameCard.playerCount", { joined: game.players.length, total: game.max_players ?? "" })}</dd></div>}
            {(game.movement_duration_minutes ?? game.turn_duration_minutes) != null && <div><dt>{t("common:game.movement")}</dt><dd>{formatDuration(game.movement_duration_minutes ?? game.turn_duration_minutes)}</dd></div>}
            {game.retreat_duration_minutes != null && <div><dt>{t("common:game.retreat")}</dt><dd>{formatDuration(game.retreat_duration_minutes)}</dd></div>}
            {game.adjustment_duration_minutes != null && <div><dt>{t("gameCard.adjustments")}</dt><dd>{formatDuration(game.adjustment_duration_minutes)}</dd></div>}
        </dl>
        {game.creator && <p className="home-game-card__creator"><Trans t={t} i18nKey="gameCard.creator"
            components={{ name: <strong>{game.creator}</strong> }} /></p>}
        {waiting && <p>{t(game.is_public ? "common:game.visibility.public" : "common:game.visibility.private")}</p>}
        {waiting && variant !== "join" && !game.is_public && game.invite_code && <p><Trans t={t} i18nKey="gameCard.inviteValue"
            components={{ code: <code>{game.invite_code}</code> }} /></p>}
        {finished && (player?.surrendered_at ? <p><Trans t={t} i18nKey="gameCard.surrendered" components={{
            date: <time dateTime={player.surrendered_at}>{new Date(player.surrendered_at).toLocaleDateString(locale)}</time>,
        }} /></p> : <>
            {player?.token_payout != null && <p><Trans t={t} i18nKey="gameCard.payout"
                components={{ amount: <strong>{formatTokenAmount(player.token_payout, t)}</strong> }} /></p>}
            {game.result_type === "draw" && game.termination_reason !== "surrender"
                ? <p>{t("gameCard.draw", { countries: (game.draw_participants ?? []).map(countryName).join(", ") })}</p>
                : game.winner && <p><Trans t={t} i18nKey="gameCard.winner" components={{
                    country: <strong>{countryName(game.winner)}</strong>,
                    player: <>{game.winner.username}</>,
                }} /></p>}
            {game.finished_at && <p><Trans t={t} i18nKey="gameCard.finished" components={{
                date: <time dateTime={game.finished_at}>{new Date(game.finished_at).toLocaleDateString(locale)}</time>,
            }} /></p>}
        </>)}
        <div className="home-game-card__action">
            {game.unread_count > 0 && <span className="home-game-card__unread">
                <Trans t={t} i18nKey="gameCard.unread" components={{
                    badge: <span className="tab-badge" title={String(game.unread_count)}>{game.unread_count > 99 ? "99+" : game.unread_count}</span>,
                }} />
            </span>}
            {variant === "join" ? <button type="button" disabled={!affordable} onClick={() => onJoin(game.id)}
                title={!affordable ? t("join.unaffordableHint") : undefined}>
                {t(availableTokens != null && !affordable ? "join.insufficientTokens" : "join.submit")}</button>
                : <Link to={`/games/${game.id}`}>{t(finished ? "gameCard.showResult" : waiting ? "gameCard.openLobby" : "gameCard.continue")}</Link>}
        </div>
    </article>;
}
