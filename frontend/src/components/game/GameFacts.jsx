import { Trans, useTranslation } from "../../i18n";
import { formatScoring, formatTokenAmount } from "../tokens/tokenRules";
import CountryFlag from "./CountryFlag";
import formatCountryName from "./formatCountryName";
import formatDuration from "./formatDuration";

export function Deadline({ phase }) {
    const { t, i18n } = useTranslation("dashboard");
    if (phase?.paused_at) return <strong>{t("feedback:manage.paused")}</strong>;
    if (!phase?.deadline) return null;
    const date = new Date(phase.deadline);
    const locale = i18n.resolvedLanguage;
    return <time dateTime={phase.deadline} title={date.toLocaleString(locale)}>
        {t("menu.deadline", { date: date.toLocaleString(locale, {
            day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
        }) })}
    </time>;
}

export function PlayerFlag({ player }) {
    const { t, i18n } = useTranslation("dashboard");
    return player?.country && <CountryFlag code={player.country}
        name={formatCountryName(player.country, player.country_name, t, i18n.resolvedLanguage)} />;
}

export function MapName({ game }) {
    const { t } = useTranslation("dashboard");
    const key = game.map_key ?? game.map_info?.key ?? "standard";
    return key === "standard" ? t("gameCard.classicMap") : game.map_info?.name ?? key;
}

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

export function GameFacts({ game, finished = false, lobby = false }) {
    const { t } = useTranslation("dashboard");
    return <>
        <dl className="dashboard-game-stats">
            {game.token_stake != null && <div><dt>{t("gameCard.stakeAndScoring")}</dt><dd>{t("gameCard.stakeValue", {
                stake: game.token_stake, scoring: formatScoring(game.scoring, t) ?? "",
            })}</dd></div>}
            {game.token_pot != null && <div><dt>{t("gameCard.bank")}</dt><dd>
                {formatTokenAmount(finished ? game.token_pot : game.token_pot_remaining ?? game.token_pot, t)}
            </dd></div>}
            {!lobby && (game.movement_duration_minutes ?? game.turn_duration_minutes) != null && <div><dt>{t("common:game.movement")}</dt><dd>{formatDuration(game.movement_duration_minutes ?? game.turn_duration_minutes)}</dd></div>}
            {game.retreat_duration_minutes != null && <div><dt>{t("common:game.retreat")}</dt><dd>{formatDuration(game.retreat_duration_minutes)}</dd></div>}
            {game.adjustment_duration_minutes != null && <div><dt>{t("gameCard.adjustments")}</dt><dd>{formatDuration(game.adjustment_duration_minutes)}</dd></div>}
        </dl>
        {game.creator && <p className="home-game-card__creator"><Trans t={t} i18nKey="gameCard.creator"
            components={{ name: <strong>{game.creator}</strong> }} /></p>}
    </>;
}
