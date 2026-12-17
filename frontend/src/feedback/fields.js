export const categories = ["map", "orders", "resolution", "chat", "tokens", "interface", "account",
    "performance", "rules", "mobile", "other"];
export const states = ["new", "review", "question", "planned", "development", "resolved", "rejected", "duplicate"];
export const priorities = ["low", "normal", "high", "critical"];
export const changed = () => window.dispatchEvent(new window.Event("feedback-changed"));

export function diagnostics() {
    const ua = window.navigator.userAgent;
    const browser = ua.match(/(?:Edg|OPR|Firefox|FxiOS)\/[\d.]+/)?.[0]
        || ua.match(/(?:Chrome|CriOS)\/[\d.]+/)?.[0]
        || (ua.includes("Safari/") && "Safari") || "–";
    const system = ua.match(/Android|iPhone|iPad|Windows|Mac OS|Linux/)?.[0] || "–";
    return {
        browser, system,
        viewport: window.innerWidth + "x" + window.innerHeight,
        device: /Mobile|Android|iPhone|iPad/.test(ua) ? "mobile" : "desktop",
        build: (import.meta.env.VITE_BUILD_REVISION || "local").slice(0, 12),
    };
}

export function failure(error) {
    const { status, data } = error.response ?? {};
    if (status === 429) return "limited";
    if (status === 409) return "conflict";
    if (status === 413 || data?.images) return "invalidImage";
    if (data?.game_id) return "invalidGame";
    return "failed";
}
