import { useId } from "react";
import { useTranslation } from "../i18n";
import DashboardIcon from "./DashboardIcon";

export default function DashboardDialog({ ref, title, children, onClose }) {
    const { t } = useTranslation("dashboard");
    const id = useId();
    return <dialog ref={ref} className="home-action-panel dashboard-dialog" aria-labelledby={id} onClose={onClose}>
        <header>
            <h2 id={id}>{title}</h2>
            <button type="button" aria-label={t("menu.close")} onClick={() => ref.current.close()}>
                <DashboardIcon name="close" />
            </button>
        </header>
        {children}
    </dialog>;
}
