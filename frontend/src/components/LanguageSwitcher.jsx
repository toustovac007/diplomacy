import { supportedLanguages, useTranslation } from "../i18n";
import "./languageSwitcher.css";

const languageLabels = { cs: "CZ", en: "EN" };

export default function LanguageSwitcher() {
    const { t, i18n } = useTranslation("common");
    if (supportedLanguages.length < 2) return null;

    return <div className="language-switcher" role="group" aria-label={t("language.label")}>
        {supportedLanguages.map((language) => <button
            key={language}
            type="button"
            lang={language}
            aria-label={t(`language.${language}`)}
            aria-pressed={i18n.resolvedLanguage === language}
            onClick={() => {
                if (i18n.resolvedLanguage !== language) void i18n.changeLanguage(language);
            }}
        >{languageLabels[language]}</button>)}
    </div>;
}
