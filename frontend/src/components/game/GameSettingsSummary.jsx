import { formatScoring } from "../tokens/tokenRules";
import { useTranslation } from "../../i18n";
import MapRules from "./MapRules";

export default function GameSettingsSummary({ game }) {
    const { t } = useTranslation("common");
    const duration = (minutes) => minutes % 60 === 0 ? `${minutes / 60} h` : `${minutes} min`;
    return <div>
        {game.map_info && <><p>Mapa: {game.map_info.name}</p><MapRules map={game.map_info} /></>}
        {game.map_key && game.map_key !== "standard" && <p>Ve variantní hře má basic účet dvojnásobný vklad; premium účet základní vklad.</p>}
        <p>Komunikace: {game.gunboat ? "Gunboat – bez chatu" : "Chat povolen"} · Národy: {game.country_draft ? "Podle preferencí" : "Náhodně"}</p>
        {game.token_stake != null && <p>Sázka: {game.token_stake} tokenů na hráče · {formatScoring(game.scoring, t)} · Bank: {game.status === "finished" ? game.token_pot : game.token_pot_remaining ?? game.token_pot} tokenů</p>}
        {game.status === "active" && game.inactive_phase_count > 0 && <p>Bez odeslaného rozkazu: {game.inactive_phase_count}/10 vyhodnocených fází. Poté hra skončí remízou přeživších.</p>}
        <p>Hráči: {game.players.length}/{game.max_players} · Viditelnost: {game.is_public ? "Veřejná" : "Soukromá"}</p>
        <p>Pohyby: {duration(game.movement_duration_minutes)} · Ústupy: {duration(game.retreat_duration_minutes)} · Úpravy: {duration(game.adjustment_duration_minutes)}</p>
    </div>;
}
