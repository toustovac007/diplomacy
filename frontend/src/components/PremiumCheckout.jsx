import { useRef, useState } from "react";
import { useTranslation } from "../i18n";
import api from "../services/api";

export default function PremiumCheckout({ accountType, price, outcome }) {
    const { t, i18n } = useTranslation("dashboard");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const inFlight = useRef(false);
    const premium = accountType === "premium";
    const returned = outcome === "returned";
    const cancelled = outcome === "cancelled";
    const priceLabel = new Intl.NumberFormat(i18n.resolvedLanguage, { style: "currency", currency: "CZK" }).format(price);

    async function startCheckout() {
        if (inFlight.current) return;
        inFlight.current = true;
        setBusy(true);
        setError("");
        try {
            const { data } = await api.post("users/premium/checkout/", {});
            const url = new URL(data.url);
            if (url.origin !== "https://checkout.stripe.com") throw new Error("Invalid Checkout URL");
            window.location.assign(url.href);
        } catch (failure) {
            setError(failure.response?.status === 409 ? "premium.pending" : "premium.error");
        } finally {
            setBusy(false);
            inFlight.current = false;
        }
    }

    return <details className="home-action-panel" open={returned || cancelled || undefined}>
        <summary>{t("premium.title")}</summary>
        <p>{t("premium.sandbox")}</p>
        {returned && <p role="status">{t(premium ? "premium.confirmed" : "premium.pending")}</p>}
        {cancelled && !premium && <p role="status">{t("premium.cancelled")}</p>}
        {error && <p role="alert">{t(error)}</p>}
        {!premium && <div>
            <button type="button" disabled={busy} onClick={startCheckout}>
                {t(busy ? "premium.opening" : "premium.purchase", { price: priceLabel })}
            </button>
            {(returned || error === "premium.pending") && <button type="button" onClick={() => window.location.reload()}>
                {t("premium.refresh")}
            </button>}
        </div>}
    </details>;
}
