import { Trans, useTranslation } from "../../i18n";
import { formatScoring, formatTokenAmount } from "../tokens/tokenRules";
import formatDuration from "./formatDuration";

export function GameModes({ game }) {
    const { t } = useTranslation("dashboard");
    const premiumMap = (game.map_key ?? game.map_info?.key ?? "standard") !== "standard";
    return <p className="home-game-modes">
        {game.gunboat && <span>{t("common:game.gunboat")}</span>}
        {game.country_draft && <span>{t("gameCard.draftBadge")}</span>}
        {premiumMap && <span className="home-game-mode--premium">{t("common:accountTypes.premium")}</span>}
        {!premiumMap && !game.gunboat && !game.country_draft && <span>{t("gameCard.classicBadge")}</span>}
    </p>;
}

export function GameFacts({ game, finished = false, includePlayers = true }) {
    const { t } = useTranslation("dashboard");
    return <>
        <dl className="dashboard-game-stats">
            {game.token_stake != null && <div><dt>{t("gameCard.stakeAndScoring")}</dt><dd>{t("gameCard.stakeValue", {
                stake: game.token_stake, scoring: formatScoring(game.scoring, t) ?? "",
            })}</dd></div>}
            {game.token_pot != null && <div><dt>{t("gameCard.bank")}</dt><dd>
                {formatTokenAmount(finished ? game.token_pot : game.token_pot_remaining ?? game.token_pot, t)}
            </dd></div>}
            {includePlayers && game.players && <div><dt>{t("gameCard.players")}</dt><dd>{t("gameCard.playerCount", { joined: game.players.length, total: game.max_players ?? "" })}</dd></div>}
            {(game.movement_duration_minutes ?? game.turn_duration_minutes) != null && <div><dt>{t("common:game.movement")}</dt><dd>{formatDuration(game.movement_duration_minutes ?? game.turn_duration_minutes)}</dd></div>}
            {game.retreat_duration_minutes != null && <div><dt>{t("common:game.retreat")}</dt><dd>{formatDuration(game.retreat_duration_minutes)}</dd></div>}
            {game.adjustment_duration_minutes != null && <div><dt>{t("gameCard.adjustments")}</dt><dd>{formatDuration(game.adjustment_duration_minutes)}</dd></div>}
        </dl>
        {game.creator && <p className="home-game-card__creator"><Trans t={t} i18nKey="gameCard.creator"
            components={{ name: <strong>{game.creator}</strong> }} /></p>}
    </>;
}
