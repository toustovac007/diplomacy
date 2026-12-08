import coin from "../../assets/token-coin.svg";
import { refillWait } from "./tokenRules";
import { useTranslation } from "../../i18n";

export function WalletBalance({ wallet, error }) {
    const { t, i18n } = useTranslation("dashboard");
    const locale = i18n.resolvedLanguage;
    return <div className="token-wallet" aria-label={t("wallet.label")} title={error || t("wallet.summary")}>
        <span className="token-amount" aria-label={t("wallet.available", { balance: wallet?.available ?? t("wallet.loading") })}>
            <img src={coin} alt="" /><strong>{error ? "—" : wallet?.available?.toLocaleString(locale) ?? "…"}</strong>
            <span>{t("common:tokens.available")}</span>
        </span>
        <span className="token-amount token-amount--frozen" aria-label={t("wallet.frozen", { balance: wallet?.frozen ?? t("wallet.loading") })}>
            <img src={coin} alt="" /><strong>{error ? "—" : wallet?.frozen?.toLocaleString(locale) ?? "…"}</strong>
            <span>{t("common:tokens.frozen")}</span>
        </span>
    </div>;
}

export function TokenRefillNotice({ wallet }) {
    const { t } = useTranslation("dashboard");
    if (!wallet || wallet.total >= wallet.minimum) return null;
    const wait = wallet.refill_due_at ? refillWait(wallet.refill_due_at) : null;
    return <aside className="token-refill" aria-label={t("wallet.refill.label")} role="status">
        <strong>{t("wallet.refill.minimum", { minimum: wallet.minimum })}</strong>
        <p>{wait ? wait.ready ? t("wallet.refill.ready") : t("wallet.refill.wait", { days: wait.days, hours: wait.hours })
            : t("wallet.refill.afterGame")}</p>
        <small>{t("wallet.refill.explanation")}</small>
    </aside>;
}
