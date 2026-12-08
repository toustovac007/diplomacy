import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import auth from "./locales/cs/auth.json";
import common from "./locales/cs/common.json";
import dashboard from "./locales/cs/dashboard.json";

i18next.use(initReactI18next).init({
    lng: "cs",
    fallbackLng: "cs",
    supportedLngs: ["cs"],
    resources: { cs: { auth, common, dashboard } },
    ns: ["common", "auth", "dashboard"],
    defaultNS: "common",
    initAsync: false,
    interpolation: { escapeValue: false },
});

export default i18next;
export { Trans, useTranslation } from "react-i18next";

export function oauthErrorKey(code) {
    const knownCode = typeof code === "string" && Object.hasOwn(auth.oauth.errors, code);
    return `oauth.errors.${knownCode ? code : "oauth_failed"}`;
}
