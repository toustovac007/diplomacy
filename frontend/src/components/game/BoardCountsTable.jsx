import { useTranslation } from "../../i18n";
import { boardStandings } from "./boardCounts";
import formatCountryName from "./formatCountryName";

export default function BoardCountsTable({ players, counts, label, colors }) {
    const { t, i18n } = useTranslation("game");
    return <table className="game-counts-table" aria-label={label}>
        <thead><tr>
            <th scope="col">{t("labels.country")}</th>
            <th scope="col">{t("labels.units")}</th>
            <th scope="col">{t("statistics.centers")}</th>
        </tr></thead>
        <tbody>{boardStandings(players, counts).map((row) => <tr key={row.id}>
            <th scope="row">
                {colors?.[row.country] && <span className="country-swatch" aria-hidden="true"
                    style={{ backgroundColor: colors[row.country].color }} />}
                {formatCountryName(row.country, row.country_name, t, i18n.resolvedLanguage) || t("result.unassignedCountry")}
                {row.username && <small>{row.username}</small>}
            </th>
            <td>{row.units}</td>
            <td>{row.centers}</td>
        </tr>)}</tbody>
    </table>;
}
