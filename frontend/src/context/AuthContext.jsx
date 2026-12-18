import { createContext, useContext, useEffect, useRef, useState } from "react";
import i18n, { getStoredLanguage, supportedLanguages } from "../i18n";
import api, { clearSession, getSessionVersion, startSession, revokeSession } from "../services/api";

const AuthContext = createContext(null);

function applyProfileLanguage({ preferred_language }) {
    if (supportedLanguages.includes(preferred_language)) void i18n.changeLanguage(preferred_language);
}

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const [restoreFailed, setRestoreFailed] = useState(false);
    const [restoreAttempt, setRestoreAttempt] = useState(0);
    const [languageSaveFailed, setLanguageSaveFailed] = useState(false);
    const lastLanguageWrite = useRef(null);

    function retryRestore() {
        setRestoreFailed(false);
        setLoading(true);
        setRestoreAttempt(attempt => attempt + 1);
    }

    useEffect(() => {
        if (!restoreFailed) return;
        const onVisible = () => {
            if (document.visibilityState === "visible") retryRestore();
        };
        window.addEventListener("online", retryRestore);
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            window.removeEventListener("online", retryRestore);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, [restoreFailed]);

    useEffect(() => {
        let active = true;
        const loadUser = async () => {
            const token = sessionStorage.getItem("access_token");
            const version = getSessionVersion();

            if (!token) {
                setLoading(false);
                return;
            }

            try {
                const response = await api.get("users/me/", { timeout: 15000 });
                if (active && getSessionVersion() === version) {
                    applyProfileLanguage(response.data);
                    setUser(response.data);
                }
            } catch (error) {
                if (active && getSessionVersion() === version) {
                    if ([401, 403].includes(error.response?.status)) clearSession();
                    else setRestoreFailed(true);
                }
            } finally {
                if (active) setLoading(false);
            }
        };

        const onCleared = () => {
            setRestoreFailed(false);
            setUser(null);
            setLanguageSaveFailed(false);
        };
        window.addEventListener("auth-cleared", onCleared);
        loadUser();
        return () => {
            active = false;
            window.removeEventListener("auth-cleared", onCleared);
        };
    }, [restoreAttempt]);

    const login = async (username, password) => {
        const response = await api.post("token/", {
            username,
            password,
        });

        return finishLogin(response.data);
    };

    const loginAsGuest = async (recovery) => {
        const response = await api.post(recovery ? "users/guest/recover/" : "users/guest/", recovery ?? {}, {
            withCredentials: true,
            headers: { "X-Requested-With": "XMLHttpRequest" },
            timeout: 15000,
        });
        return finishLogin(response.data);
    };

    const issueGuestWords = async () => {
        const response = await api.post("users/guest/words/", {}, { timeout: 15000 });
        setUser(current => current && { ...current, guest_code: response.data.guest_code, has_recovery: true });
        return response.data.words;
    };

    const registerGuest = async (fields) => {
        const response = await api.post("users/guest/register/", fields, { timeout: 15000 });
        return finishLogin(response.data);
    };

    const completeOAuthLogin = async (ticket) => {
        const response = await api.post("users/oauth/exchange/", { ticket }, { withCredentials: true });
        return finishLogin(response.data);
    };

    const finishLogin = async ({ access, refresh }) => {
        setUser(null);
        startSession({ access, refresh });
        const version = getSessionVersion();

        try {
            const userResponse = await api.get("users/me/");
            if (getSessionVersion() === version) {
                applyProfileLanguage(userResponse.data);
                setUser(userResponse.data);
            }
            return userResponse.data;
        } catch (error) {
            if (getSessionVersion() === version) {
                clearSession();
                setUser(null);
            }
            throw error;
        }
    };

    const register = async (username, email, password) => {
        const language = getStoredLanguage();
        const response = await api.post("users/register/", {
            username,
            email,
            password,
            ...(language && { preferred_language: language }),
        }, { timeout: 15000 });

        return response.data;
    };

    const logout = async () => {
        if (user?.account_type === "guest") {
            if (!window.confirm(i18n.t(user.has_recovery ? "auth:guest.logoutDevice" : "auth:guest.confirmLogout"))) return;
            // Do not report a local-only logout while the browser can still resume this guest.
            try {
                await api.post("users/logout/", {}, { timeout: 15000 });
                clearSession();
            } catch {
                window.alert(i18n.t("auth:guest.logoutFailed"));
            }
            return;
        }
        setUser(null);
        await revokeSession();
    };

    const chooseLanguage = (language) => {
        if (!supportedLanguages.includes(language)) return;
        if (language !== i18n.resolvedLanguage) void i18n.changeLanguage(language);
        setLanguageSaveFailed(false);
        if (!user) return;

        const previous = lastLanguageWrite.current;
        const write = { session: getSessionVersion() };
        lastLanguageWrite.current = write;
        const isCurrent = () => lastLanguageWrite.current === write && getSessionVersion() === write.session;

        // Keep writes in order within this session and skip superseded choices that haven't been sent.
        const pending = previous?.session === write.session ? previous.promise : Promise.resolve();
        write.promise = pending.then(async () => {
            if (!isCurrent()) return;
            try {
                const { data } = await api.patch("users/me/", { preferred_language: language }, { timeout: 15000 });
                if (isCurrent()) setUser(data);
            } catch {
                if (isCurrent()) setLanguageSaveFailed(true);
            }
        });
    };

    return (
        <AuthContext.Provider
            value={{ user, login, loginAsGuest, issueGuestWords, registerGuest, completeOAuthLogin,
                register, logout, loading, restoreFailed, retryRestore, chooseLanguage, languageSaveFailed }}
        >
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    return useContext(AuthContext);
}
