import { useTranslation } from "../../i18n";

const statuses = {
    surrendered: { emoji: "⚑", tone: "finished" },
    waiting: { emoji: "⏳", tone: "waiting" },
    active: { emoji: "⚔️", tone: "active" },
    finished: { emoji: "✅", tone: "finished" },
    unknown: { emoji: "❔", tone: "unknown" },
};
export default function GameStatusBadge({ status }) {
    const { t } = useTranslation("common");
    const key = Object.hasOwn(statuses, status) ? status : "unknown";
    const badge = statuses[key];
    return <span className={`game-status-badge game-status-badge--${badge.tone}`}>
        <span aria-hidden="true">{badge.emoji}</span> {t(`game.status.${key}`)}
    </span>;
}
