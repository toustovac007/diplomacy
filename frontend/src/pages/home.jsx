import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";
import DashboardShell from "../components/DashboardShell";
import PublicLayout from "../components/PublicLayout";
import HomeGameCard from "../components/game/HomeGameCard";
import { compareActiveGames, compareLobbyOccupancy, readGameVisits } from "../components/game/dashboardGameOrder";
import NotificationSettings from "../components/NotificationSettings";
import AccountLogin from "../components/AccountLogin";
import PremiumCheckout from "../components/PremiumCheckout";
import Leaderboard from "../components/Leaderboard";
import useTokenWallet from "../hooks/useTokenWallet";
import { TokenRefillNotice } from "../components/tokens/WalletBalance";
import { formatTokenAmount, SCORING_SYSTEMS, TOKEN_STAKES } from "../components/tokens/tokenRules";
import MapRules from "../components/game/MapRules";
import { useTranslation } from "../i18n";

const defaultSettings = {
    map_key: "standard",
    max_players: 7,
    is_public: true,
    gunboat: false,
    country_draft: false,
    token_stake: TOKEN_STAKES[0],
    scoring: "dss",
    movement_duration_minutes: 1440,
    retreat_duration_minutes: 720,
    adjustment_duration_minutes: 720,
};
const durationFields = [
    ["movement_duration_minutes", "common:game.movement", [60, 360, 720, 1440, 2880, 4320]],
    ["retreat_duration_minutes", "common:game.retreat", [60, 360, 720, 1440]],
    ["adjustment_duration_minutes", "create.winterAdjustments", [60, 360, 720, 1440]],
];
const fieldLabels = Object.fromEntries([
    ["name", "create.name"], ["max_players", "create.playerCount"], ["is_public", "create.visibility"],
    ["invite_code", "gameCard.invite"], ...durationFields.map(([field, label]) => [field, label]),
    ["token_stake", "feedback.fields.stake"], ["scoring", "feedback.fields.scoring"],
    ["gunboat", "common:game.gunboat"], ["country_draft", "create.draft"],
]);
const fallbackMap = { key: "standard", max_players: 7 };

function formatError({ data, key }, t) {
    if (!data || typeof data !== "object") return t(key);
    if (data.detail) return data.detail;
    return Object.entries(data).map(([field, messages]) => t("feedback.fieldError", {
        field: Object.hasOwn(fieldLabels, field) ? t(fieldLabels[field]) : field,
        message: Array.isArray(messages) ? messages.join(" ") : String(messages),
    })).join(" ") || t(key);
}


function HomeHeading({ view, headquarters = false }) {
    const { t } = useTranslation("dashboard");
    return <header className="home-header">
        <div>
            {headquarters && <p className="dashboard-eyebrow">{t("navigation.eyebrow")}</p>}
            <h1>{t(`views.${view}.title`)}</h1>
            <p>{t(`views.${view}.subtitle`)}</p>
        </div>
    </header>;
}

function SignedInHome({ user, logout }) {
    const { t } = useTranslation("dashboard");
    const location = useLocation();
    const notice = location.state?.noticeKey ? t(location.state.noticeKey) : location.state?.notice;
    const { wallet, walletError, refreshWallet } = useTokenWallet();
    const availableTokens = walletError ? null : wallet?.available;

    const [games, setGames] = useState([]);
    const [publicGames, setPublicGames] = useState([]);
    const [initialTab, setInitialTab] = useState(null);
    const [loaded, setLoaded] = useState(false);
    const [gameVisits] = useState(() => readGameVisits(user?.username));
    const quickActions = useRef(null);
    useEffect(() => {
        const panel = quickActions.current;
        if (!panel || typeof ResizeObserver === "undefined") return;
        const page = panel.closest(".home-page");
        const updateHeight = () => page.style.setProperty("--quick-actions-height", `${panel.offsetHeight}px`);
        updateHeight();
        const observer = new ResizeObserver(updateHeight);
        observer.observe(panel);
        return () => observer.disconnect();
    }, []);
    const createPanel = useRef(null);
    const invitePanel = useRef(null);
    const surrenderedAt = (game) => game.players?.find((player) => player.username === user?.username)?.surrendered_at;
    const activeGames = games.filter((game) => game.status === "active" && !surrenderedAt(game))
        .sort((a, b) => compareActiveGames(a, b, gameVisits));
    const waitingGames = games.filter((game) => game.status === "waiting").sort(compareLobbyOccupancy);
    const finishedGames = games.filter((game) => game.status === "finished" || surrenderedAt(game))
        .sort((a, b) => (Date.parse(surrenderedAt(b) || b.finished_at) || 0) - (Date.parse(surrenderedAt(a) || a.finished_at) || 0));
    const tabs = [
        { id: "active", games: activeGames },
        { id: "waiting", games: waitingGames },
        { id: "finished", games: finishedGames },
        { id: "public", games: publicGames.toSorted(compareLobbyOccupancy) },
        { id: "ranking", games: [] },
    ];
    const requestedView = new URLSearchParams(location.search).get("view");
    const selectedTab = location.pathname.replace(/\/+$/, "") === "/ranking" ? "ranking"
        : tabs.some((tab) => tab.id !== "ranking" && tab.id === requestedView) ? requestedView : initialTab ?? "active";
    const [name, setName] = useState("");
    const [settings, setSettings] = useState(defaultSettings);
    const [maps, setMaps] = useState([fallbackMap]);
    const [mapLoadFailed, setMapLoadFailed] = useState(false);
    const selectedMap = maps.find(map => map.key === settings.map_key) ?? maps[0];
    useEffect(() => {
        let current = true;
        api.get("games/maps/").then(({data}) => {if (current) {setMaps(data); setMapLoadFailed(false);}})
            .catch(() => {if (current) setMapLoadFailed(true);});
        return () => {current = false;};
    }, []);
    const [inviteCode, setInviteCode] = useState("");

    const [error, setError] = useState(null);
    const [message, setMessage] = useState("");
    const [creating, setCreating] = useState(false);
    const creationFlight = useRef(false);


    const gameListVersion = useRef({ requested: 0, applied: 0 });
    const loadGames = useCallback(async (signal) => {
        const versions = gameListVersion.current;
        const version = ++versions.requested;
        try {
            const response = await api.get("games/", { signal });
            if (!signal?.aborted && version > versions.applied) {
                versions.applied = version;
                setGames(response.data);
            }
            return response.data;
        } catch (error) {
            if (signal || version < versions.applied) return;
            console.error("API request failed", error.response?.status);
            setError({ key: "feedback.loadGamesFailed" });
        }
    }, []);


    const loadPublicGames = async () => {
        try {
            const response = await api.get("games/public/");
            setPublicGames(response.data);
            return response.data;
        } catch (error) {
            console.error("API request failed", error.response?.status);
            setError({ key: "feedback.loadPublicGamesFailed" });
        }
    };


    const loadAllGames = async () => {
        const [own = []] = await Promise.all([loadGames(), loadPublicGames()]);
        setInitialTab((current) => current ?? (own.some((game) => game.status === "active" && !surrenderedAt(game)) ? "active"
            : own.some((game) => game.status === "waiting") ? "waiting" : "finished"));
        setLoaded(true);
    };


    useEffect(() => {
        loadAllGames();
    }, []);

    useEffect(() => {
        if (!loaded) return;
        const controller = new AbortController();
        let pending = false;
        const refresh = async () => {
            if (pending || document.visibilityState === "hidden") return;
            pending = true;
            try {
                await loadGames(controller.signal);
            } finally {
                pending = false;
            }
        };
        const timer = window.setInterval(refresh, 5000);
        document.addEventListener("visibilitychange", refresh);
        return () => {
            controller.abort();
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", refresh);
        };
    }, [loaded, loadGames]);


    const handleCreateGame = async (event) => {
        event.preventDefault();
        if (creationFlight.current) return;
        createPanel.current.open = true;

        setError(null);
        setMessage("");

        if (!name.trim()) {
            setError({ key: "feedback.missingName" });
            return;
        }
        if (availableTokens == null || settings.token_stake > availableTokens) {
            setError({ key: availableTokens == null ? "feedback.walletLoading" : "feedback.unaffordableStake" });
            return;
        }

        try {
            creationFlight.current = true;
            setCreating(true);
            await api.post("games/", {
                name: name,
                ...settings,
            });

            setName("");
            setSettings(defaultSettings);

            setMessage("feedback.gameCreated");

            await Promise.all([loadAllGames(), refreshWallet()]);

        } catch (error) {
            console.error("API request failed", error.response?.status);
            createPanel.current.open = true;
            setError({ key: "feedback.createFailed", data: error.response?.data });
        } finally {
            creationFlight.current = false;
            setCreating(false);
        }
    };


    const handleJoinGame = async (gameId) => {
        setError(null);
        setMessage("");

        try {
            await api.post(`games/${gameId}/join/`);

            setMessage("feedback.gameJoined");

            await Promise.all([loadAllGames(), refreshWallet()]);

        } catch (error) {
            console.error("API request failed", error.response?.status);

            const detail = error.response?.data?.detail;
            setError({ key: "feedback.joinFailed", data: detail ? { detail } : null });
        }
    };


    const handleJoinByCode = async (event) => {
        event.preventDefault();
        invitePanel.current.open = true;
        setError(null);
        setMessage("");
        try {
            await api.post("games/join-by-code/", { invite_code: inviteCode.trim() });
            setInviteCode("");
            setMessage("feedback.gameJoined");
            await Promise.all([loadAllGames(), refreshWallet()]);
        } catch (error) {
            setError({ key: "feedback.joinFailed", data: error.response?.data });
        }
    };

    return (
        <DashboardShell username={user?.username} accountType={user?.account_type} onLogout={logout} headquarters activeView={selectedTab} wallet={wallet} walletError={walletError}>
        <main className="home-page">
            <HomeHeading view={selectedTab} headquarters />
            <div className="home-feedback">
                {walletError && <p role="alert">{walletError} <button type="button" onClick={refreshWallet}>{t("common:retry")}</button></p>}
                {error && <p role="alert">{formatError(error, t)}</p>}
                {message && <p role="status">{t(message)}</p>}
                {!message && notice && <p role="status">{notice}</p>}
            </div>
            <TokenRefillNotice wallet={wallet} />
            <div className="dashboard-main-grid">
                <aside className="dashboard-quick-actions" aria-labelledby="quick-actions-title" ref={quickActions}>
                    <h2 id="quick-actions-title">{t("quickActions")}</h2>
            <div className="home-actions">
                <details className="home-action-panel" ref={createPanel}>
                    <summary>{t("create.open")}</summary>
            <form className="dashboard-create-form" onSubmit={handleCreateGame}>
                <div>
                    <label htmlFor="map-key">{t("create.map")}</label>
                    <select id="map-key" value={settings.map_key} onChange={event => {
                        const map = maps.find(item => item.key === event.target.value);
                        setSettings({...settings, map_key: map.key, max_players: map.max_players});
                    }}>
                        {maps.map(map => <option key={map.key} value={map.key}
                            disabled={map.key !== "standard" && (user?.account_type !== "premium" || !map.can_create)}>
                            {t(map.key !== "standard" && user?.account_type !== "premium" ? "create.premiumMapOption" : "create.mapOption", {
                                name: map === fallbackMap ? t("create.defaultMap") : map.name ?? "",
                                players: map.max_players ?? "",
                            })}
                        </option>)}
                    </select>
                    <small className="token-form-help">{t("create.premiumMapHelp")}</small>
                    {mapLoadFailed && <p role="status">{t("create.mapLoadFailed")}</p>}
                    <MapRules map={selectedMap.solo_centers ? selectedMap : null} />
                </div>
                <div>
                    <label htmlFor="game-name">{t("create.name")}</label>
                    <br />

                    <input
                        id="game-name"
                        maxLength={100}
                        type="text"
                        value={name}
                        onChange={(event) =>
                            setName(event.target.value)
                        }
                    />
                </div>

                <div>
                    <label htmlFor="max-players">{t("create.playerCount")}</label>{" "}
                    <select id="max-players" value={settings.max_players}
                        onChange={(event) => setSettings({ ...settings, max_players: Number(event.target.value) })}>
                        {Array.from({length: selectedMap.max_players - 1}, (_, index) => index + 2).map((count) => <option key={count} value={count}>{count}</option>)}
                    </select>
                </div>
                <div>
                    <label htmlFor="visibility">{t("create.visibility")}</label>{" "}
                    <select id="visibility" value={String(settings.is_public)}
                        onChange={(event) => setSettings({ ...settings, is_public: event.target.value === "true" })}>
                        <option value="true">{t("common:game.visibility.public")}</option>
                        <option value="false">{t("common:game.visibility.private")}</option>
                    </select>
                </div>
                <div>
                    <label htmlFor="token-stake">{t("create.playerStake")}</label>
                    <select id="token-stake" value={settings.token_stake}
                        onChange={(event) => setSettings({ ...settings, token_stake: Number(event.target.value) })}>
                        {TOKEN_STAKES.map((amount) => <option key={amount} value={amount}
                            disabled={availableTokens != null && amount > availableTokens}>{formatTokenAmount(amount, t)}</option>)}
                    </select>
                </div>
                <div>
                    <label htmlFor="scoring">{t("create.bankDistribution")}</label>
                    <select id="scoring" value={settings.scoring}
                        onChange={(event) => setSettings({ ...settings, scoring: event.target.value })}>
                        {SCORING_SYSTEMS.map((scoring) => <option key={scoring} value={scoring}>{t(`create.scoring.${scoring}`)}</option>)}
                    </select>
                </div>
                <fieldset className="game-mode-options">
                    <legend>{t("create.modes")}</legend>
                    <label><input id="gunboat" type="checkbox" checked={settings.gunboat}
                        onChange={(event) => setSettings({ ...settings, gunboat: event.target.checked })} /> {t("create.gunboat")}</label>
                    <label><input id="country-draft" type="checkbox" checked={settings.country_draft}
                        onChange={(event) => setSettings({ ...settings, country_draft: event.target.checked })} /> {t("create.draft")}</label>
                    <small>{t("create.draftHelp", { players: selectedMap.max_players ?? "" })}</small>
                </fieldset>
                <p className="token-form-help">{t("create.stakeHelp")}</p>
                {durationFields.map(([field, label, values]) => <div key={field}>
                    <label htmlFor={field}>{t(label)}</label>{" "}
                    <select id={field} value={settings[field]}
                        onChange={(event) => setSettings({ ...settings, [field]: Number(event.target.value) })}>
                        {values.map((minutes) => <option key={minutes} value={minutes}>{t("common:duration.shortHours", { hours: minutes / 60 })}</option>)}
                    </select>
                </div>)}

                {availableTokens != null && settings.token_stake > availableTokens && <p role="status">{t("create.insufficientStake")}</p>}
                <button type="submit" disabled={creating || availableTokens == null || settings.token_stake > availableTokens}>
                    {t(creating ? "create.submitting" : "create.submit")}
                </button>
            </form>

                </details>
                <details className="home-action-panel" ref={invitePanel}>
                    <summary>{t("join.byInvite")}</summary>
            <form onSubmit={handleJoinByCode}>
                <p className="token-form-help">{t("join.inviteHelp")}</p>
                <label htmlFor="invite-code">{t("join.inviteCode")}</label>{" "}
                <input id="invite-code" value={inviteCode} required
                    onChange={(event) => setInviteCode(event.target.value)} />{" "}
                <button type="submit">{t("join.submit")}</button>
            </form>

                </details>
                <details className="home-action-panel">
                    <summary>{t("notifications.title")}</summary>
                    <NotificationSettings key={user?.username} />
                    <AccountLogin key={`account-${user?.username}`} />
                </details>
                {user?.premium_test_price_czk > 0 && <PremiumCheckout key={`premium-${user.username}`}
                    accountType={user.account_type} price={user.premium_test_price_czk}
                    outcome={new URLSearchParams(location.search).get("premium")} />}
            </div>
                </aside>
                <section className="dashboard-owned" aria-label={t("gamesOverview")}>
            {!loaded ? <p role="status">{t("loadingGames")}</p> : <>
                {tabs.map((tab) => <section key={tab.id} className="dashboard-view-panel" role="region"
                    id={`home-panel-${tab.id}`} aria-labelledby={`home-nav-${tab.id}`} hidden={selectedTab !== tab.id} tabIndex={0}>
                    {tab.id === "ranking" ? selectedTab === "ranking" && <Leaderboard username={user?.username} />
                        : tab.games.length ? <div className="game-card-grid">
                        {tab.games.map((game) => <HomeGameCard key={game.id} game={game} variant={tab.id === "public" ? "join" : tab.id}
                            currentUsername={user?.username} availableTokens={availableTokens} onJoin={handleJoinGame} />)}
                    </div> : <p className="home-empty-state">{t(`views.${tab.id}.empty`)}</p>}
                </section>)}
            </>}
                </section>

            </div>
        </main>
        </DashboardShell>
    );
}

export default function Home() {
    const { user, logout } = useAuth();
    return user ? <SignedInHome user={user} logout={logout} /> : <PublicLayout>
        <main className="home-page public-ranking">
            <HomeHeading view="ranking" />
            <Leaderboard />
        </main>
    </PublicLayout>;
}
