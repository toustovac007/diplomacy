import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import feedback from "./locales/cs/feedback.json";
import englishFeedback from "./locales/en/feedback.json";
import auth from "./locales/cs/auth.json";
import common from "./locales/cs/common.json";
import dashboard from "./locales/cs/dashboard.json";
import game from "./locales/cs/game.json";
import maps from "./locales/cs/maps.json";
import orders from "./locales/cs/orders.json";
import englishAuth from "./locales/en/auth.json";
import englishCommon from "./locales/en/common.json";
import englishDashboard from "./locales/en/dashboard.json";
import englishGame from "./locales/en/game.json";
import englishMaps from "./locales/en/maps.json";
import englishOrders from "./locales/en/orders.json";

const defaultLanguage = "cs";
const languageStorageKey = "diplomacie.language";
export const supportedLanguages = ["cs", "en"];

export function getStoredLanguage() {
    try {
        const saved = globalThis.localStorage?.getItem(languageStorageKey);
        if (supportedLanguages.includes(saved)) return saved;
    } catch { /* The preference can still be changed for the current page. */ }
    return null;
}

const cs = { feedback, auth, common, dashboard, game, maps, orders };
const en = {
    feedback: englishFeedback,
    auth: englishAuth,
    common: englishCommon,
    dashboard: englishDashboard,
    game: englishGame,
    maps: englishMaps,
    orders: englishOrders,
};

i18next.use(initReactI18next).init({
    lng: getStoredLanguage() ?? defaultLanguage,
    fallbackLng: defaultLanguage,
    supportedLngs: supportedLanguages,
    resources: { cs, en },
    ns: ["feedback", "common", "auth", "dashboard", "game", "maps", "orders"],
    defaultNS: "common",
    initAsync: false,
    interpolation: { escapeValue: false },
});

function updateDocumentLanguage() {
    if (typeof document === "undefined") return;
    document.documentElement.lang = i18next.resolvedLanguage ?? defaultLanguage;
    document.title = i18next.t("common:pageTitle");
}

// Initialization is synchronous with the bundled catalogues.
updateDocumentLanguage();
i18next.on("languageChanged", () => {
    updateDocumentLanguage();
    try {
        globalThis.localStorage?.setItem(languageStorageKey, i18next.resolvedLanguage ?? defaultLanguage);
    } catch { /* Changing language does not require persistent storage. */ }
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
