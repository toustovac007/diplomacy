import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import auth from "./locales/cs/auth.json";
import common from "./locales/cs/common.json";
import dashboard from "./locales/cs/dashboard.json";
import game from "./locales/cs/game.json";
import maps from "./locales/cs/maps.json";
import orders from "./locales/cs/orders.json";

i18next.use(initReactI18next).init({
    lng: "cs",
    fallbackLng: "cs",
    supportedLngs: ["cs"],
    resources: { cs: { auth, common, dashboard, game, maps, orders } },
    ns: ["common", "auth", "dashboard", "game", "maps", "orders"],
    defaultNS: "common",
    initAsync: false,
    interpolation: { escapeValue: false },
});

export default i18next;
export { Trans, useTranslation } from "react-i18next";

export function formatFeedback(feedback, t) {
    return feedback?.key ? t(feedback.key, feedback.values) : feedback;
}

export function oauthErrorKey(code) {
    const knownCode = typeof code === "string" && Object.hasOwn(auth.oauth.errors, code);
    return `oauth.errors.${knownCode ? code : "oauth_failed"}`;
}
