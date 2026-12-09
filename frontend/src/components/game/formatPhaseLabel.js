export function phaseLabelParts(phase, t, locale) {
    const season = phase?.season_name ?? "";
    const type = phase?.phase_type_name ?? "";
    return {
        season: locale === "en" && phase?.season
            ? t(`common:game.seasons.${phase.season}`, { defaultValue: season }) : season,
        year: phase?.year ?? "",
        type: locale === "en" && phase?.phase_type
            ? t(`common:game.phaseTypes.${phase.phase_type}`, { defaultValue: type }) : type,
    };
}

export default function formatPhaseLabel(phase, t, locale) {
    return t("game:labels.phase", phaseLabelParts(phase, t, locale));
}
