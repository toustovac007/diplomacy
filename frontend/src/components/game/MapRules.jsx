import { useTranslation } from "../../i18n";
export default function MapRules({ map }) {
    const { t } = useTranslation("maps");
    if (!map) return null;
    return <details className="map-rules">
        <summary>{t("rules.title", { mapName: map.name ?? "" })}</summary>
        <p>{t("rules.victoryAndYear", { centers: map.solo_centers ?? "", year: map.initial_year ?? "" })}</p>
        <p>{map.build_anywhere ? t("rules.buildAnywhere")
            : t("rules.buildAtHome")}</p>
        <p>{t("rules.surrender")}</p>
        {map.neutral_armies && <p>{t("rules.neutralArmies")}</p>}
        {map.transform_units && <p>{t("rules.transformUnits")}</p>}
        {map.key !== "standard" && <p><a href={`/maps/variants/${encodeURIComponent(map.key)}-rules.html`} target="_blank" rel="noreferrer">{t("rules.original")}</a></p>}
    </details>;
}
