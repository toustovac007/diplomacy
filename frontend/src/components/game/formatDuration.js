import i18n from "../../i18n";

export default function formatDuration(minutes) {
    if (!Number.isFinite(minutes) || minutes <= 0) return "—";
    if (minutes % 60 !== 0) return i18n.t("common:duration.minutes", { minutes });
    return i18n.t("common:duration.hours", { count: minutes / 60 });
}
