import { useEffect, useId, useState } from "react";
import { formatFeedback, useTranslation } from "../../i18n";
import { getGameHistory } from "../../services/history";
import BoardCountsTable from "./BoardCountsTable";
import boardCounts from "./boardCounts";
import formatCountryName from "./formatCountryName";
import formatPhaseLabel from "./formatPhaseLabel";

const COLORS = [
    "#264c80", "#a33447", "#26714f", "#9d5709", "#694496",
    "#097383", "#b73976", "#596918", "#4b5360", "#8d563a",
    "#2771ae", "#6f2449", "#267568", "#795623", "#5353ac",
];
const COLD_WAR_COLORS = { NATO: "#4169e1", USSR: "#a8665b" };
const DASHES = [undefined, "6 3", "2 3"];
const VIEW = { width: 480, height: 184, left: 36, right: 464, top: 12, bottom: 157 };

function TrendPlot({ points, yearStarts, players, colors, metric, index, label }) {
    const titleId = useId();
    const amount = (point, country) => point.counts[country]?.[metric] ?? 0;
    let highest = 0;
    for (const point of points) {
        if (!point.counts) continue;
        for (const { country } of players) highest = Math.max(highest, amount(point, country));
    }
    const step = Math.max(1, Math.ceil(highest / 4));
    const x = (n) => points.length === 1 ? (VIEW.left + VIEW.right) / 2
        : VIEW.left + (VIEW.right - VIEW.left) * n / (points.length - 1);
    const y = (value) => VIEW.bottom - (VIEW.bottom - VIEW.top) * value / (4 * step);
    const ticks = [];
    for (const tick of yearStarts) {
        if (!ticks.length || x(tick.position) - x(ticks.at(-1).position) >= 44) ticks.push(tick);
    }
    return <svg className="game-trends-plot" viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}
        role="img" aria-labelledby={titleId}>
        <title id={titleId}>{label}</title>
        {[0, 1, 2, 3, 4].map((tick) => <g key={tick}>
            <line className="game-trends-grid" x1={VIEW.left} x2={VIEW.right} y1={y(tick * step)} y2={y(tick * step)} />
            <text x={VIEW.left - 7} y={y(tick * step)} dominantBaseline="middle" textAnchor="end">{tick * step}</text>
        </g>)}
        {ticks.map(({ year, position }) => <g key={year} className="game-trends-year">
            <line x1={x(position)} x2={x(position)} y1={VIEW.bottom} y2={VIEW.bottom + 5} />
            <text x={x(position)} y={VIEW.height - 7} textAnchor="middle">{year}</text>
        </g>)}
        <line className="game-trends-cursor" x1={x(index)} x2={x(index)} y1={VIEW.top} y2={VIEW.bottom} />
        {players.map(({ id, country }) => {
            let path = "";
            let continuing = false;
            points.forEach((point, position) => {
                if (!point.counts) {
                    continuing = false;
                    return;
                }
                path += `${continuing ? "L" : "M"}${x(position)} ${y(amount(point, country))}`;
                // A zero-length segment with round caps still shows an isolated point.
                if (!continuing) path += "l0 0";
                continuing = true;
            });
            const { color, dash } = colors[country];
            return <g key={id}>
                <path d={path} fill="none" stroke={color} strokeWidth="2.4" strokeDasharray={dash}
                    strokeLinecap="round" strokeLinejoin="round" />
                {points[index].counts && <circle cx={x(index)} cy={y(amount(points[index], country))} r="3.3" fill={color} />}
            </g>;
        })}
    </svg>;
}

export function Trends({ phases, game, replayIndex, onSeek }) {
    const { t, i18n } = useTranslation("game");
    const [country, setCountry] = useState("");
    const [selectedIndex, setSelectedIndex] = useState(null);
    const players = game.players.filter((player) => player.country);
    if (!players.length) {
        return <p>{t("statistics.noHistory")}</p>;
    }

    const points = [...phases, { id: "final", counts: boardCounts(game.units ?? [], game.supply_centers ?? []) }];
    // Resolved snapshots are taken after transition effects. If winter is
    // skipped, the last fall snapshot is the board entering spring.
    const yearStarts = phases.flatMap((phase, position) => {
        const next = phases[position + 1] ?? game.current_phase;
        const nextIsSpring = next?.season === "spring" && next.phase_type === "movement" &&
            next.year === phase.year + 1 && next.sequence === phase.sequence + 1;
        return phase.season === "winter" || (phase.season === "fall" && nextIsSpring)
            ? [{ year: phase.year + 1, position }] : [];
    });
    if (!phases.length && game.current_phase?.season === "spring" && game.current_phase.phase_type === "movement") {
        yearStarts.push({ year: game.current_phase.year, position: 0 });
    }
    const index = Math.min(replayIndex ?? selectedIndex ?? points.length - 1, points.length - 1);
    const selected = points[index];
    const visible = country ? players.filter((player) => player.country === country) : players;
    const colors = Object.fromEntries(players.map((player, index) => [player.country, {
        color: (game.map_key === "cold_war" ? COLD_WAR_COLORS[player.country] : undefined)
            ?? COLORS[index % COLORS.length],
        dash: DASHES[index % DASHES.length],
    }]));
    const name = (player) => formatCountryName(player.country, player.country_name, t, i18n.resolvedLanguage);
    const endLabel = t(game.status === "finished" ? "statistics.final" : "statistics.now");
    const pointLabel = (point) => point.id === "final" ? endLabel : formatPhaseLabel(point, t);

    return <>
        <div className="game-trends-controls">
            <label>{t("labels.country")}
                <select value={country} onChange={(event) => setCountry(event.target.value)}>
                    <option value="">{t("statistics.allCountries")}</option>
                    {players.map((player) => <option key={player.id} value={player.country}>{name(player)}</option>)}
                </select>
            </label>
        </div>
        <div className="game-trends-grid-layout">
            {[["centers", t("labels.supplyCenters")], ["units", t("labels.units")]].map(([metric, label]) =>
                <div key={metric}>
                    <h4>{label}</h4>
                    <TrendPlot points={points} yearStarts={yearStarts} players={visible} colors={colors}
                        metric={metric} index={index} label={label} />
                </div>)}
        </div>
        {!phases.some((phase) => phase.counts != null) ? <p>{t("statistics.noHistory")}</p>
            : phases.some((phase) => phase.counts == null) && <p>{t("statistics.gaps")}</p>}
        <div className="game-trends-controls">
            <label>{t("statistics.point")}
                <select value={index} onChange={(event) => (onSeek ?? setSelectedIndex)(Number(event.target.value))}>
                    {(onSeek ? phases : points).map((point, index) => <option key={point.id} value={index}>{pointLabel(point)}</option>)}
                </select>
            </label>
        </div>
        {selected.counts
            ? <BoardCountsTable players={visible} counts={selected.counts} label={pointLabel(selected)} colors={colors} />
            : <p>{t("statistics.phaseUnavailable")}</p>}
    </>;
}

export default function GameTrends({ game }) {
    const { t } = useTranslation("game");
    const titleId = useId();
    const [phases, setPhases] = useState(null);
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);
    const gameId = game.id;
    const phaseId = game.current_phase?.id;
    useEffect(() => {
        const controller = new AbortController();
        getGameHistory(gameId, controller.signal, true).then((data) => {
            if (!controller.signal.aborted) { setPhases(data.phases); setError(""); }
        }).catch((failure) => {
            if (!controller.signal.aborted) setError(failure.response?.data?.detail || { key: "statistics.loadFailed" });
        });
        return () => controller.abort();
    }, [gameId, phaseId, attempt]);

    return <section id="game-trends" className="game-card game-trends" aria-labelledby={titleId}>
        <h3 id={titleId}>{t("statistics.trends")}</h3>
        {error ? <p role="alert">{formatFeedback(error, t)}{" "}
            <button type="button" onClick={() => { setError(""); setAttempt(attempt + 1); }}>{t("common:retry")}</button>
        </p> : phases ? <Trends phases={phases} game={game} /> : <p>{t("statistics.loading")}</p>}
    </section>;
}
