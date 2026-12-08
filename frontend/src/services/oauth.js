import api from "./api";

export const providerNames = { google: "Google", github: "GitHub" };

export async function startOAuth(provider, link = false) {
    const { data } = await api.post(`users/oauth/${provider}/${link ? "link/" : ""}start/`, {}, { withCredentials: true });
    window.location.assign(data.authorization_url);
}
