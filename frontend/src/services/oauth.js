import api from "./api";

export const providerNames = { google: "Google", github: "GitHub" };
const destinationKey = "diplomacie.oauth.destination";
const protectedDestination = /^\/(?:ranking|games\/[0-9]+)\/?$/;

export function consumeOAuthDestination() {
    try {
        const path = sessionStorage.getItem(destinationKey);
        sessionStorage.removeItem(destinationKey);
        if (path && protectedDestination.test(path)) return path;
    } catch { /* Sign-in still works when storage is unavailable. */ }
    return "/";
}

export async function startOAuth(provider, link = false) {
    const { data } = await api.post(`users/oauth/${provider}/${link ? "link/" : ""}start/`, {}, { withCredentials: true });
    consumeOAuthDestination();
    const path = window.location.pathname;
    if (!link && protectedDestination.test(path)) {
        try { sessionStorage.setItem(destinationKey, path); }
        catch { /* Fall back to the home page after signing in. */ }
    }
    window.location.assign(data.authorization_url);
}
