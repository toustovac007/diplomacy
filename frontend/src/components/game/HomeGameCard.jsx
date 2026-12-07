import { Link } from "react-router-dom";
import GameStatusBadge from "./GameStatusBadge";
import formatDuration from "./formatDuration";
import { SCORING_LABELS } from "../tokens/tokenRules";

export default function HomeGameCard({ game, variant, currentUsername, availableTokens, onJoin }) {
    const player = (game.players ?? []).find((item) => item.username === currentUsername);
    const phase = game.current_phase;
    const finished = variant === "finished";
    const waiting = variant === "waiting" || variant === "join";
    const mapKey = game.map_key ?? game.map_info?.key ?? "standard";
    const premiumMap = mapKey !== "standard";
    const joinStake = game.join_token_stake ?? game.token_stake ?? 100;
    const affordable = availableTokens != null && availableTokens >= joinStake;
    return <article className={`home-game-card home-game-card--${variant}`}>
        <div className="home-game-card__header">
            <h3>{game.name}</h3>
            <GameStatusBadge status={player?.surrendered_at ? "surrendered" : game.status} />
        </div>
        <p className="home-game-card__map">{premiumMap ? game.map_info?.name ?? mapKey : "Classic Europe"}</p>
        <p className="home-game-modes">
            {game.gunboat && <span>Gunboat</span>}
            {game.country_draft && <span>Draft národů</span>}
            {premiumMap && <span className="home-game-mode--premium">Premium</span>}
            {!premiumMap && !game.gunboat && !game.country_draft && <span>Classic</span>}
        </p>
        {variant === "join" && <p>Tvůj vklad: <strong>{joinStake} tokenů</strong>
            {joinStake > (game.token_stake ?? 100) && <> · Basic účet: dvojnásobný vklad ve variantní hře.</>}</p>}
        {!waiting && player?.country && <p>Tvůj stát: <strong>{player.country_name || player.country}</strong></p>}
        {variant === "active" && <div className="home-game-card__meta">
            {phase && <>
                <p><strong>{phase.season_name} {phase.year}</strong> — {phase.phase_type_name}</p>
                {phase.deadline && <p>Deadline: <time dateTime={phase.deadline}>{new Date(phase.deadline).toLocaleString("cs-CZ")}</time></p>}
            </>}

        </div>}
        <dl className="dashboard-game-stats">
            {game.token_stake != null && <div><dt>Sázka / bodování</dt><dd>{game.token_stake} · {SCORING_LABELS[game.scoring]}</dd></div>}
            {game.token_pot != null && <div><dt>Bank</dt><dd>{finished ? game.token_pot : game.token_pot_remaining ?? game.token_pot} tokenů</dd></div>}
            {game.players && <div><dt>Hráči</dt><dd>{game.players.length} / {game.max_players}</dd></div>}
            {(game.movement_duration_minutes ?? game.turn_duration_minutes) != null && <div><dt>Pohyby</dt><dd>{formatDuration(game.movement_duration_minutes ?? game.turn_duration_minutes)}</dd></div>}
            {game.retreat_duration_minutes != null && <div><dt>Ústupy</dt><dd>{formatDuration(game.retreat_duration_minutes)}</dd></div>}
            {game.adjustment_duration_minutes != null && <div><dt>Úpravy</dt><dd>{formatDuration(game.adjustment_duration_minutes)}</dd></div>}
        </dl>
        {game.creator && <p className="home-game-card__creator">Zakladatel: <strong>{game.creator}</strong></p>}
        {waiting && <p>{game.is_public ? "Veřejná" : "Soukromá"}</p>}
        {waiting && variant !== "join" && !game.is_public && game.invite_code && <p>Pozvánka: <code>{game.invite_code}</code></p>}
        {finished && (player?.surrendered_at ? <p>Vzdáno: <time dateTime={player.surrendered_at}>{new Date(player.surrendered_at).toLocaleDateString("cs-CZ")}</time></p> : <>
            {player?.token_payout != null && <p>Tvoje výplata: <strong>{player.token_payout} tokenů</strong></p>}
            {game.result_type === "draw" && game.termination_reason !== "surrender"
                ? <p>Sdílené vítězství: {(game.draw_participants ?? []).map((item) => item.country_name || item.country).join(", ")}</p>
                : game.winner && <p>Vítěz: <strong>{game.winner.country_name || game.winner.country}</strong> — {game.winner.username}</p>}
            {game.finished_at && <p>Dokončeno: <time dateTime={game.finished_at}>{new Date(game.finished_at).toLocaleDateString("cs-CZ")}</time></p>}
        </>)}
        <div className="home-game-card__action">
            {game.unread_count > 0 && <span className="home-game-card__unread">
                Nepřečtené zprávy:{" "}<span className="tab-badge" title={String(game.unread_count)}>
                    {game.unread_count > 99 ? "99+" : game.unread_count}
                </span>
            </span>}
            {variant === "join" ? <button type="button" disabled={!affordable} onClick={() => onJoin(game.id)}
                title={!affordable ? "Nemáš dost dostupných tokenů, nebo se zůstatek ještě načítá." : undefined}>
                {availableTokens != null && !affordable ? "Nedostatek tokenů" : "Připojit se"}</button>
                : <Link to={`/games/${game.id}`}>{finished ? "Zobrazit výsledek" : waiting ? "Otevřít lobby" : "Pokračovat ve hře"}</Link>}
        </div>
    </article>;
}
