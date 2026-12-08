import { formatScoring } from "../tokens/tokenRules";
import { useTranslation } from "../../i18n";
import MapRules from "./MapRules";

export default function GameSettingsSummary({ game }) {
    const { t } = useTranslation("game");
    const duration = (minutes) => minutes % 60 === 0
        ? t("common:duration.shortHours", { hours: minutes / 60 })
        : t("common:duration.minutes", { minutes: String(minutes) });
    return <div>
        {game.map_info && <><p>{t("settings.map", { name: game.map_info.name ?? "" })}</p><MapRules map={game.map_info} /></>}
        {game.map_key && game.map_key !== "standard" && <p>{t("settings.variantStake")}</p>}
        <p>{t("settings.communicationAndCountries", {
            communication: t(game.gunboat ? "dashboard:create.gunboat" : "settings.chatEnabled"),
            countries: t(game.country_draft ? "settings.preferredCountries" : "settings.randomCountries"),
        })}</p>
        {game.token_stake != null && <p>{t("settings.stakeAndPot", {
            stake: game.token_stake,
            scoring: formatScoring(game.scoring, t) ?? "",
            pot: (game.status === "finished" ? game.token_pot : game.token_pot_remaining ?? game.token_pot) ?? "",
        })}</p>}
        {game.status === "active" && game.inactive_phase_count > 0 && <p>{t("settings.inactivePhases", { phases: game.inactive_phase_count })}</p>}
        <p>{t("settings.playersAndVisibility", {
            joined: game.players.length, total: game.max_players ?? "",
            visibility: t(game.is_public ? "common:game.visibility.public" : "common:game.visibility.private"),
        })}</p>
        <p>{t("settings.durations", {
            movement: duration(game.movement_duration_minutes),
            retreat: duration(game.retreat_duration_minutes),
            adjustments: duration(game.adjustment_duration_minutes),
        })}</p>
    </div>;
}
