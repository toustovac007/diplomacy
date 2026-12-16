import { Link } from "react-router-dom";
import GameStatusBadge from "./GameStatusBadge";
import formatCountryName from "./formatCountryName";
import { GameFacts, GameModes } from "./GameFacts";
import { formatTokenAmount } from "../tokens/tokenRules";
import { Trans, useTranslation } from "../../i18n";

export default function HomeGameCard({ game, variant, currentUsername, availableTokens, onJoin }) {
    const { t, i18n } = useTranslation("dashboard");
    const locale = i18n.resolvedLanguage;
    const player = (game.players ?? []).find((item) => item.username === currentUsername);
    const finished = variant === "finished";
    const waiting = variant === "waiting" || variant === "join";
    const mapKey = game.map_key ?? game.map_info?.key ?? "standard";
    const premiumMap = mapKey !== "standard";
    const joinStake = game.join_token_stake ?? game.token_stake ?? 100;
    const affordable = availableTokens != null && availableTokens >= joinStake;
    const countryName = (entry) => formatCountryName(entry.country, entry.country_name, t, locale);
    return <article className={`home-game-card home-game-card--${variant}`}>
        <div className="home-game-card__header">
            <h3>{game.name}</h3>
            <GameStatusBadge status={player?.surrendered_at ? "surrendered" : game.status} />
        </div>
        <p className="home-game-card__map">{premiumMap ? game.map_info?.name ?? mapKey : t("gameCard.classicMap")}</p>
        <GameModes game={game} />
        {variant === "join" && <p><Trans t={t} i18nKey="gameCard.joinStake"
            components={{ amount: <strong>{formatTokenAmount(joinStake, t)}</strong> }} />
            {joinStake > (game.token_stake ?? 100) && t("gameCard.basicStakeNote")}</p>}
        {!waiting && player?.country && <p><Trans t={t} i18nKey="gameCard.country"
            components={{ name: <strong>{countryName(player)}</strong> }} /></p>}
        <GameFacts game={game} finished={finished} />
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
                : <Link to={`/games/${game.id}`}>{t(finished ? "gameCard.showResult" : "gameCard.openLobby")}</Link>}
        </div>
    </article>;
}
