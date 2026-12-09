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
    const [languageSaveFailed, setLanguageSaveFailed] = useState(false);
    const lastLanguageWrite = useRef(null);

    useEffect(() => {
        const loadUser = async () => {
            const token = sessionStorage.getItem("access_token");
            const version = getSessionVersion();

            if (!token) {
                setLoading(false);
                return;
            }

            try {
                const response = await api.get("users/me/");
                if (getSessionVersion() === version) {
                    applyProfileLanguage(response.data);
                    setUser(response.data);
                }
            } catch (error) {
                console.error("User lookup failed", error.response?.status);

                if (getSessionVersion() === version) {
                    clearSession();
                    setUser(null);
                }
            } finally {
                setLoading(false);
            }
        };

        const onCleared = () => {
            setUser(null);
            setLanguageSaveFailed(false);
        };
        window.addEventListener("auth-cleared", onCleared);
        loadUser();
        return () => window.removeEventListener("auth-cleared", onCleared);
    }, []);

    const login = async (username, password) => {
        const response = await api.post("token/", {
            username,
            password,
        });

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
            value={{ user, login, completeOAuthLogin, register, logout, loading, chooseLanguage, languageSaveFailed }}
        >
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    return useContext(AuthContext);
}
