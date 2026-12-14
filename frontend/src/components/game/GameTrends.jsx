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
const DASHES = [undefined, "6 3", "2 3"];
const VIEW = { width: 480, height: 184, left: 36, right: 464, top: 12, bottom: 157 };

function TrendPlot({ points, players, colors, metric, index, label, endLabel }) {
    const titleId = useId();
    const amount = (point, country) => point.counts[country]?.[metric] ?? 0;
    let highest = 0;
    for (const point of points) {
        if (!point.counts) continue;
        for (const { country } of players) highest = Math.max(highest, amount(point, country));
    }
    const step = Math.max(1, Math.ceil(highest / 4));
    const x = (n) => VIEW.left + (VIEW.right - VIEW.left) * n / (points.length - 1);
    const y = (value) => VIEW.bottom - (VIEW.bottom - VIEW.top) * value / (4 * step);
    return <svg className="game-trends-plot" viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}
        role="img" aria-labelledby={titleId}>
        <title id={titleId}>{label}</title>
        {[0, 1, 2, 3, 4].map((tick) => <g key={tick}>
            <line className="game-trends-grid" x1={VIEW.left} x2={VIEW.right} y1={y(tick * step)} y2={y(tick * step)} />
            <text x={VIEW.left - 7} y={y(tick * step)} dominantBaseline="middle" textAnchor="end">{tick * step}</text>
        </g>)}
        <text x={VIEW.left} y={VIEW.height - 6}>{points[0].year}</text>
        <text x={VIEW.right} y={VIEW.height - 6} textAnchor="end">{endLabel}</text>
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

function Trends({ phases, game }) {
    const { t, i18n } = useTranslation("game");
    const [metric, setMetric] = useState("centers");
    const [country, setCountry] = useState("");
    const [selectedIndex, setSelectedIndex] = useState(null);
    const players = game.players.filter((player) => player.country);
    if (!players.length || !phases.some((phase) => phase.counts != null)) {
        return <p>{t("statistics.noHistory")}</p>;
    }

    const points = [...phases, { id: "final", counts: boardCounts(game.units ?? [], game.supply_centers ?? []) }];
    const index = selectedIndex ?? points.length - 1;
    const selected = points[index];
    const visible = country ? players.filter((player) => player.country === country) : players;
    const colors = Object.fromEntries(players.map((player, index) => [player.country, {
        color: COLORS[index % COLORS.length],
        dash: DASHES[index % DASHES.length],
    }]));
    const name = (player) => formatCountryName(player.country, player.country_name, t, i18n.resolvedLanguage);
    const pointLabel = (point) => point.id === "final" ? t("statistics.final") : formatPhaseLabel(point, t);
    const metricLabel = metric === "units" ? t("labels.units") : t("labels.supplyCenters");

    return <>
        <div className="game-trends-controls">
            <label>{t("statistics.measure")}
                <select value={metric} onChange={(event) => setMetric(event.target.value)}>
                    <option value="centers">{t("labels.supplyCenters")}</option>
                    <option value="units">{t("labels.units")}</option>
                </select>
            </label>
            <label>{t("labels.country")}
                <select value={country} onChange={(event) => setCountry(event.target.value)}>
                    <option value="">{t("statistics.allCountries")}</option>
                    {players.map((player) => <option key={player.id} value={player.country}>{name(player)}</option>)}
                </select>
            </label>
        </div>
        <TrendPlot points={points} players={visible} colors={colors} metric={metric} index={index}
            label={metricLabel} endLabel={t("statistics.final")} />
        {phases.some((phase) => phase.counts == null) && <p>{t("statistics.gaps")}</p>}
        <div className="game-trends-controls">
            <label>{t("statistics.point")}
                <select value={index} onChange={(event) => setSelectedIndex(Number(event.target.value))}>
                    {points.map((point, index) => <option key={point.id} value={index}>{pointLabel(point)}</option>)}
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
    useEffect(() => {
        const controller = new AbortController();
        getGameHistory(gameId, controller.signal, true).then((data) => {
            if (!controller.signal.aborted) setPhases(data.phases);
        }).catch((failure) => {
            if (!controller.signal.aborted) setError(failure.response?.data?.detail || { key: "statistics.loadFailed" });
        });
        return () => controller.abort();
    }, [gameId, attempt]);

    return <section className="game-card game-trends" aria-labelledby={titleId}>
        <h3 id={titleId}>{t("statistics.trends")}</h3>
        {error ? <p role="alert">{formatFeedback(error, t)}{" "}
            <button type="button" onClick={() => { setError(""); setAttempt(attempt + 1); }}>{t("common:retry")}</button>
        </p> : phases ? <Trends phases={phases} game={game} /> : <p>{t("statistics.loading")}</p>}
    </section>;
}
