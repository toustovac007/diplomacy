export function phaseLabelParts(phase, t) {
    const season = phase?.season_name ?? "";
    const type = phase?.phase_type_name ?? "";
    return {
        season: phase?.season
            ? t(`common:game.seasons.${phase.season}`, { defaultValue: season }) : season,
        year: phase?.year ?? "",
        type: phase?.phase_type
            ? t(`common:game.phaseTypes.${phase.phase_type}`, { defaultValue: type }) : type,
    };
}

export default function formatPhaseLabel(phase, t) {
    return t("game:labels.phase", phaseLabelParts(phase, t));
}
