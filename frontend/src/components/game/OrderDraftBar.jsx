import { useTranslation } from "../../i18n";
import { formatUnitCountryName } from "./formatCountryName";

const steps = {
    move: "chooseTarget",
    retreat: "chooseRetreat",
    "move-convoy": "chooseConvoyTarget",
    "convoy-unit": "chooseConvoyUnit",
    "convoy-target": "chooseConvoyTarget",
    "support-unit": "chooseSupportedUnit",
    "support-mode": "chooseSupportMode",
    "support-target": "chooseSupportTarget",
};

function unitLabel(unit) {
    if (!unit) return null;
    const origin = unit.province_code ?? unit.province_name;
    return `${unit.unit_type === "army" ? "A" : "F"} ${origin}${unit.coast ? ` (${unit.coast.toUpperCase()})` : ""}`;
}

export default function OrderDraftBar({ unit, type, target, supported, convoyed, coast, saving, onBack, onCancel }) {
    const { t, i18n } = useTranslation("orders");
    const step = coast ? "chooseCoast" : steps[type] ?? (unit ? "chooseOrder" : "chooseBuild");
    const other = supported ?? convoyed;
    const otherLabel = other && [unitLabel(other), formatUnitCountryName(other, t, i18n.resolvedLanguage)].filter(Boolean).join(" · ");
    const path = [unitLabel(unit), otherLabel, target].filter(Boolean).join(" → ");

    return <div className="order-draft-bar">
        <div role="status" aria-atomic="true">
            <strong>{path}</strong>
            <span>{saving ? t("form.saving") : t(`instructions.${step}`)}</span>
        </div>
        <div className="order-draft-actions">
            {(type || coast) && <button type="button" disabled={saving} onClick={onBack}>
                <span aria-hidden="true">↶ </span>{t("instructions.back")}
            </button>}
            <button type="button" disabled={saving} onClick={onCancel} aria-keyshortcuts="Escape">
                <span aria-hidden="true">× </span>{t("cancel")}
            </button>
        </div>
    </div>;
}
