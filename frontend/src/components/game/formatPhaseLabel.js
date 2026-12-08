export default function formatPhaseLabel(phase, t) {
    return t("game:labels.phase", {
        season: phase.season_name ?? "",
        year: phase.year ?? "",
        type: phase.phase_type_name ?? "",
    });
}
