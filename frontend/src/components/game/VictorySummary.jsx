import { Trans, useTranslation } from "../../i18n";
import { Link } from "react-router-dom";
import { COUNTRY_COLORS } from "./countryColors";
import formatCountryName from "./formatCountryName";

function finalStandings(game) {
    const centers = new Map();
    const units = new Map();
    for (const center of game.supply_centers ?? []) {
        if (center.owner_country) centers.set(center.owner_country, (centers.get(center.owner_country) ?? 0) + 1);
    }
    for (const unit of game.units ?? []) {
        if (unit.country) units.set(unit.country, (units.get(unit.country) ?? 0) + 1);
    }
    return (game.players ?? []).map((player) => ({
        ...player, centers: centers.get(player.country) ?? 0, units: units.get(player.country) ?? 0,
    })).sort((a, b) => b.centers - a.centers || a.id - b.id);
}

export default function VictorySummary({ game }) {
    const { t, i18n } = useTranslation("game");
    const locale = i18n.resolvedLanguage;
    const countryName = (player) => formatCountryName(player.country, player.country_name, t, locale);
    const standings = finalStandings(game);
    const winner = game.winner;
    const isDraw = game.result_type === "draw";
    const shared = game.draw_participants ?? [];
    const color = COUNTRY_COLORS[winner?.country] ?? "var(--border)";
    return (
        <>
            {game.termination_reason === "inactivity" && <p role="status">{t("result.inactivity")}
                {!shared.length && <>{" "}{t("result.noPlayers")}</>}</p>}
            {game.termination_reason === "last_survivor" && <p>{t("result.lastSurvivor")}</p>}
            <header className="victory-card" style={{ "--winner-color": color }}>
                <div className="victory-heading">
                    <p className="victory-eyebrow">{t("result.title")}</p>
                    <h2>{game.termination_reason === "surrender" ? t("result.noWinner") : isDraw ? t("result.drawHeadline") : t("result.finished")}</h2>
                    <Link className="victory-return" to="/">{t("navigation.gamesLink")}<span aria-hidden="true">↗</span></Link>
                </div>
                {game.termination_reason === "surrender" ? <p>{t("result.lastPlayerSurrendered")}</p> : isDraw ? <div className="victory-result">
                    <div>
                        <h3>{t("result.sharedVictory")}</h3>
                        <ul className="draw-result">{shared.map((player) => <li key={player.id}>
                            <span className="country-swatch" style={{ backgroundColor: COUNTRY_COLORS[player.country] }} />
                            {countryName(player)} — {player.username}
                        </li>)}</ul>
                    </div>
                </div> : winner ? <div className="victory-result">
                    <div>
                        <p className="victory-eyebrow">{t("result.winner")}</p>
                        <h3 className="victory-country">{countryName(winner)}</h3>
                        <span className="victory-country-code">{winner.country}</span>
                        <p className="victory-player"><Trans t={t} i18nKey="result.winnerPlayer" components={{ name: <strong>{winner.username}</strong> }} /></p>
                    </div>
                    <div className="victory-score">
                        <strong>{game.winner_supply_center_count ?? standings.find((row) => row.id === winner.id)?.centers ?? "—"}</strong>
                        <span>{t("labels.supplyCenters")}</span>
                    </div>
                </div> : <p className="victory-fallback">{t("result.missingWinner")}</p>}
                {game.finished_at && <p className="victory-meta"><Trans t={t} i18nKey="result.finishedAt" components={{ date: <time dateTime={game.finished_at}>
                    {new Date(game.finished_at).toLocaleString(locale)}
                </time> }} /></p>}
            </header>

            <section className="final-standings" aria-labelledby="final-standings-title">
                <h3 id="final-standings-title">{t("result.standings")}</h3>
                <div className="final-standings-scroll">
                    <table>
                        <caption className="victory-table-caption">{t("result.standingsCaption")}</caption>
                        <thead><tr><th scope="col">{t("labels.country")}</th><th scope="col">{t("dashboard:ranking.player")}</th><th scope="col">{t("labels.supplyCenters")}</th><th scope="col">{t("labels.units")}</th></tr></thead>
                        <tbody>{standings.map((row) => <tr key={row.id} className={row.id === winner?.id || shared.some((p) => p.id === row.id) ? "final-standings-winner" : undefined}>
                            <th scope="row"><span className="country-swatch" aria-hidden="true" style={{ backgroundColor: COUNTRY_COLORS[row.country] ?? "var(--border)" }} />
                                {countryName(row) || t("result.unassignedCountry")}
                                {row.id === winner?.id && <span className="victory-winner-label">{t("result.winner")}</span>}
                                {isDraw && shared.some((p) => p.id === row.id) && <span className="victory-winner-label">{t("result.sharedVictory")}</span>}
                            </th>
                            <td>{row.username}</td><td className="standings-number">{row.centers}</td><td className="standings-number">{row.units}</td>
                        </tr>)}</tbody>
                    </table>
                </div>
            </section>
        </>
    );
}
