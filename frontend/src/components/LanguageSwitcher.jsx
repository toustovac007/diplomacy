import { useEffect, useId, useRef, useState } from "react";
import { supportedLanguages, useTranslation } from "../i18n";
import { useAuth } from "../context/AuthContext";
import czechFlag from "../assets/flags/cz.svg";
import usFlag from "../assets/flags/us.svg";
import "./languageSwitcher.css";

const flags = { cs: czechFlag, en: usFlag };

function LanguageLabel({ language, name }) {
    return <>
        <img className="language-switcher__flag" src={flags[language]} width="21" height="14" alt="" />
        <span lang={language}>{name}</span>
    </>;
}

export default function LanguageSwitcher() {
    const { t, i18n } = useTranslation("common");
    const { chooseLanguage, languageSaveFailed } = useAuth() ?? {};
    const [open, setOpen] = useState(false);
    const container = useRef(null);
    const trigger = useRef(null);
    const optionsId = useId();
    const current = i18n.resolvedLanguage ?? supportedLanguages[0];

    useEffect(() => {
        if (!open) return;
        const closeOutside = (event) => {
            if (!container.current?.contains(event.target)) setOpen(false);
        };
        document.addEventListener("pointerdown", closeOutside);
        return () => document.removeEventListener("pointerdown", closeOutside);
    }, [open]);

    const closeAndFocus = () => {
        setOpen(false);
        trigger.current?.focus();
    };

    return <div
        ref={container}
        className="language-switcher"
        role="group"
        aria-label={t("language.label")}
        onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
        }}
        onKeyDown={(event) => {
            if (open && event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                closeAndFocus();
            }
        }}
    >
        <button ref={trigger} className="language-switcher__trigger" type="button"
            aria-expanded={open} aria-controls={optionsId} onClick={() => setOpen(!open)}>
            <LanguageLabel language={current} name={t(`language.${current}`)} />
            <svg className="language-switcher__arrow" width="14" height="14" viewBox="0 0 14 14"
                aria-hidden="true" focusable="false">
                <path d="m3.5 5.25 3.5 3.5 3.5-3.5" fill="none" stroke="currentColor"
                    strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
        </button>
        <div id={optionsId} className="language-switcher__options" hidden={!open}>
            {supportedLanguages.map((language) => <button key={language} className="language-switcher__option"
                type="button" lang={language} aria-pressed={current === language} onClick={() => {
                    if (chooseLanguage) chooseLanguage(language);
                    else if (current !== language) void i18n.changeLanguage(language);
                    closeAndFocus();
                }}>
                <LanguageLabel language={language} name={t(`language.${language}`)} />
            </button>)}
        </div>
        {languageSaveFailed && <small className="language-switcher__status" role="status">{t("language.saveFailed")}</small>}
    </div>;
}
