import { useId, useState } from "react";
import { Trans, useTranslation } from "../../i18n";
import DashboardIcon from "../DashboardIcon";
import { Deadline, MapName, PlayerFlag } from "./GameFacts";
import formatDuration from "./formatDuration";
import { formatTokenAmount } from "../tokens/tokenRules";
import HomeGameCard from "./HomeGameCard";

function RowSummary({ game, view, player }) {
    const { t, i18n } = useTranslation("dashboard");
    if (view === "active") return <Deadline phase={game.current_phase} />;
    if (view === "finished") {
        const date = player?.surrendered_at || game.finished_at;
        return <small><MapName game={game} />{date && <> · <time dateTime={date}>
            {new Date(date).toLocaleDateString(i18n.resolvedLanguage)}
        </time></>}</small>;
    }
    const stake = view === "public" ? game.join_token_stake ?? game.token_stake : player?.token_stake ?? game.token_stake;
    return <small><MapName game={game} /> · {t("gameCard.playerCount", {
        joined: game.players?.length ?? 0, total: game.max_players ?? "",
    })} · {formatDuration(game.movement_duration_minutes ?? game.turn_duration_minutes)}
        {stake != null && <> · {formatTokenAmount(stake, t)}</>}
    </small>;
}

export default function GameWorkspace({ games, view, username, pendingOnly, availableTokens, onJoin }) {
    const { t } = useTranslation("dashboard");
    const detailId = useId();
    const [selectedId, setSelectedId] = useState(null);
    const gameView = game => view === "games" ? game.status : view;
    const visible = pendingOnly ? games.filter(game => game.pending_action) : games;
    const selected = visible.find(game => game.id === selectedId) ?? visible[0];
    const player = game => game.players?.find(member => member.username === username);
    if (!selected) return <p className="home-empty-state" role="status">{t("menu.noPending")}</p>;

    return <div className="hq-workspace">
        <div className="hq-list" role="group" aria-label={t(view === "games" ? "menu.games" : `views.${view}.title`)}>
            {visible.map(game => <button key={game.id} aria-pressed={game === selected}
                aria-controls={detailId} onClick={() => setSelectedId(game.id)}>
                {gameView(game) === "active" || gameView(game) === "finished" ? <PlayerFlag player={player(game)} />
                    : <DashboardIcon name={game.is_public ? "public" : "key"} />}
                <span className="hq-row-title">
                    <strong>{game.name}</strong>
                    {view === "games" && game.status === "waiting" && <small>{t("views.waiting.tab")}</small>}
                    <RowSummary game={game} player={player(game)} view={gameView(game)} />
                    {game.unread_count > 0 && <span className="home-game-card__unread">
                        <Trans t={t} i18nKey="gameCard.unread" components={{
                            badge: <span className="tab-badge" title={String(game.unread_count)}>
                                {game.unread_count > 99 ? "99+" : game.unread_count}
                            </span>,
                        }} />
                    </span>}
                </span>
                {gameView(game) === "active" && <span className={game.pending_action ? "pending" : "done"} role="img"
                    aria-label={t(game.pending_action ? "menu.pending" : "menu.done")}
                    title={t(game.pending_action ? "menu.pending" : "menu.done")}>
                    <DashboardIcon name={game.pending_action ? "pending" : "done"} size={24} />
                </span>}
                <DashboardIcon name="right" size={18} />
            </button>)}
        </div>
        <HomeGameCard key={selected.id} id={detailId} game={selected} player={player(selected)}
            view={gameView(selected)} availableTokens={availableTokens} onJoin={onJoin} />
    </div>;
}
