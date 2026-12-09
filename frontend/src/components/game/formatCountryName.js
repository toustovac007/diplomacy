export default function formatCountryName(code, name, t, locale) {
    const fallback = name || code || "";
    return locale === "en" && code
        ? t(`maps:countries.${code.toUpperCase()}`, { defaultValue: fallback })
        : fallback;
}

export function formatUnitCountryName(unit, t, locale) {
    if (locale === "en" && !unit.country && !unit.owner_username) {
        return t(`maps:neutralUnits.${unit.unit_type}`, { defaultValue: t("game:units.neutral") });
    }
    return formatCountryName(unit.country, unit.country_name, t, locale);
}
