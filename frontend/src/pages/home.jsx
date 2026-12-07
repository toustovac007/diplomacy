import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";
import DashboardShell from "../components/DashboardShell";
import HomeGameCard from "../components/game/HomeGameCard";
import { compareActiveGames, compareLobbyOccupancy, readGameVisits } from "../components/game/dashboardGameOrder";
import NotificationSettings from "../components/NotificationSettings";
import AccountLogin from "../components/AccountLogin";
import Leaderboard from "../components/Leaderboard";
import useTokenWallet from "../hooks/useTokenWallet";
import { TokenRefillNotice } from "../components/tokens/WalletBalance";
import { TOKEN_STAKES } from "../components/tokens/tokenRules";
import MapRules from "../components/game/MapRules";

const defaultSettings = {
    map_key: "standard",
    max_players: 7,
    is_public: true,
    gunboat: false,
    country_draft: false,
    token_stake: 100,
    scoring: "dss",
    movement_duration_minutes: 1440,
    retreat_duration_minutes: 720,
    adjustment_duration_minutes: 720,
};
const durationFields = [
    ["movement_duration_minutes", "Pohyby", [60, 360, 720, 1440, 2880, 4320]],
    ["retreat_duration_minutes", "Ústupy", [60, 360, 720, 1440]],
    ["adjustment_duration_minutes", "Zimní úpravy", [60, 360, 720, 1440]],
];
const fieldLabels = Object.fromEntries([
    ["name", "Název hry"], ["max_players", "Počet hráčů"], ["is_public", "Viditelnost"],
    ["invite_code", "Pozvánka"], ...durationFields.map(([field, label]) => [field, label]),
    ["token_stake", "Sázka"], ["scoring", "Bodování"],
    ["gunboat", "Gunboat"], ["country_draft", "Draftování národů"],
]);
function backendError(error, fallback) {
    const data = error.response?.data;
    if (!data || typeof data !== "object") return fallback;
    if (data.detail) return data.detail;
    return Object.entries(data).map(([field, messages]) =>
        `${fieldLabels[field] || field}: ${Array.isArray(messages) ? messages.join(" ") : messages}`
    ).join(" ") || fallback;
}


function Home() {
    const location = useLocation();
    const { user, logout } = useAuth();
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
        { id: "active", label: "Aktivní", games: activeGames, empty: "Momentálně nemáš žádnou rozehranou hru." },
        { id: "waiting", label: "Čekající", games: waitingGames, empty: "Nemáš žádnou hru čekající na spuštění." },
        { id: "finished", label: "Dokončené", games: finishedGames, empty: "Zatím nemáš žádnou dokončenou hru." },
        { id: "public", label: "Veřejné hry", games: publicGames.toSorted(compareLobbyOccupancy), empty: "Momentálně nejsou žádné veřejné hry, ke kterým se můžeš připojit." },
        { id: "ranking", label: "Žebříček", games: [] },
    ];
    const requestedView = new URLSearchParams(location.search).get("view");
    const selectedTab = location.pathname.replace(/\/+$/, "") === "/ranking" ? "ranking"
        : tabs.some((tab) => tab.id !== "ranking" && tab.id === requestedView) ? requestedView : initialTab ?? "active";
    const selectedTitle = selectedTab === "ranking" ? "Žebříček hráčů"
        : selectedTab === "public" ? "Veřejné hry" : `${tabs.find((tab) => tab.id === selectedTab).label} hry`;
    const subtitles = {
        active: "Tvá tažení, aliance a další kroky na mapě Evropy.",
        waiting: "Tvé plány a ambice čekající na uskutečnění.",
        finished: "Záznam o tvých prohrách a triumfech",
        public: "Najdi nové spoluhráče a přidej se k jednání.",
        ranking: "Top 10 hráčů podle součtu tokenů.",
    };

    const [name, setName] = useState("");
    const [settings, setSettings] = useState(defaultSettings);
    const [maps, setMaps] = useState([{key: "standard", name: "Standard Diplomacy", max_players: 7}]);
    const [mapError, setMapError] = useState("");
    const selectedMap = maps.find(map => map.key === settings.map_key) ?? maps[0];
    useEffect(() => {
        let current = true;
        api.get("games/maps/").then(({data}) => {if (current) {setMaps(data); setMapError("");}})
            .catch(() => {if (current) setMapError("Variantní mapy se nepodařilo načíst. Standardní mapa je dostupná.");});
        return () => {current = false;};
    }, []);
    const [inviteCode, setInviteCode] = useState("");

    const [error, setError] = useState("");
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
            setError("Nepodařilo se načíst tvoje hry.");
        }
    }, []);


    const loadPublicGames = async () => {
        try {
            const response = await api.get("games/public/");
            setPublicGames(response.data);
            return response.data;
        } catch (error) {
            console.error("API request failed", error.response?.status);
            setError("Nepodařilo se načíst veřejné hry.");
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

        setError("");
        setMessage("");

        if (!name.trim()) {
            setError("Zadej název hry.");
            return;
        }
        if (availableTokens == null || settings.token_stake > availableTokens) {
            setError(availableTokens == null ? "Počkej na načtení zůstatku tokenů." : "Na tuto sázku nemáš dostatek dostupných tokenů.");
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

            setMessage("Hra byla vytvořena.");

            await Promise.all([loadAllGames(), refreshWallet()]);

        } catch (error) {
            console.error("API request failed", error.response?.status);
            createPanel.current.open = true;
            setError(backendError(error, "Hru se nepodařilo vytvořit."));
        } finally {
            creationFlight.current = false;
            setCreating(false);
        }
    };


    const handleJoinGame = async (gameId) => {
        setError("");
        setMessage("");

        try {
            await api.post(`games/${gameId}/join/`);

            setMessage("Úspěšně ses připojil ke hře.");

            await Promise.all([loadAllGames(), refreshWallet()]);

        } catch (error) {
            console.error("API request failed", error.response?.status);

            const backendMessage =
                error.response?.data?.detail;

            if (backendMessage) {
                setError(backendMessage);
            } else {
                setError("Ke hře se nepodařilo připojit.");
            }
        }
    };


    const handleJoinByCode = async (event) => {
        event.preventDefault();
        invitePanel.current.open = true;
        setError("");
        setMessage("");
        try {
            await api.post("games/join-by-code/", { invite_code: inviteCode.trim() });
            setInviteCode("");
            setMessage("Úspěšně ses připojil ke hře.");
            await Promise.all([loadAllGames(), refreshWallet()]);
        } catch (error) {
            setError(backendError(error, "Ke hře se nepodařilo připojit."));
        }
    };

    return (
        <DashboardShell username={user?.username} accountType={user?.account_type} onLogout={logout} headquarters activeView={selectedTab} wallet={wallet} walletError={walletError}>
        <main className="home-page">
            <header className="home-header">
                <div><p className="dashboard-eyebrow">VELITELSTVÍ</p><h1>{selectedTitle}</h1>
                    <p>{subtitles[selectedTab]}</p></div>
            </header>
            <div className="home-feedback">
                {walletError && <p role="alert">{walletError} <button type="button" onClick={refreshWallet}>Zkusit znovu</button></p>}
                {error && <p role="alert">{error}</p>}
                {message && <p role="status">{message}</p>}
                {!message && location.state?.notice && <p role="status">{location.state.notice}</p>}
            </div>
            <TokenRefillNotice wallet={wallet} />
            <div className="dashboard-main-grid">
                <aside className="dashboard-quick-actions" aria-labelledby="quick-actions-title" ref={quickActions}>
                    <h2 id="quick-actions-title">Rychlé akce</h2>
            <div className="home-actions">
                <details className="home-action-panel" ref={createPanel}>
                    <summary>+ Vytvořit hru</summary>
            <form className="dashboard-create-form" onSubmit={handleCreateGame}>
                <div>
                    <label htmlFor="map-key">Mapa</label>
                    <select id="map-key" value={settings.map_key} onChange={event => {
                        const map = maps.find(item => item.key === event.target.value);
                        setSettings({...settings, map_key: map.key, max_players: map.max_players});
                    }}>
                        {maps.map(map => <option key={map.key} value={map.key}
                            disabled={map.key !== "standard" && (user?.account_type !== "premium" || !map.can_create)}>
                            {map.name} ({map.max_players} hráčů){map.key !== "standard" && user?.account_type !== "premium" ? " · Premium" : ""}
                        </option>)}
                    </select>
                    <small className="token-form-help">Variantní hry zakládají pouze premium účty. Basic se může připojit za dvojnásobný vklad.</small>
                    {mapError && <p role="status">{mapError}</p>}
                    <MapRules map={selectedMap.solo_centers ? selectedMap : null} />
                </div>
                <div>
                    <label htmlFor="game-name">Název hry</label>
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
                    <label htmlFor="max-players">Počet hráčů</label>{" "}
                    <select id="max-players" value={settings.max_players}
                        onChange={(event) => setSettings({ ...settings, max_players: Number(event.target.value) })}>
                        {Array.from({length: selectedMap.max_players - 1}, (_, index) => index + 2).map((count) => <option key={count} value={count}>{count}</option>)}
                    </select>
                </div>
                <div>
                    <label htmlFor="visibility">Viditelnost</label>{" "}
                    <select id="visibility" value={String(settings.is_public)}
                        onChange={(event) => setSettings({ ...settings, is_public: event.target.value === "true" })}>
                        <option value="true">Veřejná</option>
                        <option value="false">Soukromá</option>
                    </select>
                </div>
                <div>
                    <label htmlFor="token-stake">Sázka každého hráče</label>
                    <select id="token-stake" value={settings.token_stake}
                        onChange={(event) => setSettings({ ...settings, token_stake: Number(event.target.value) })}>
                        {TOKEN_STAKES.map((amount) => <option key={amount} value={amount}
                            disabled={availableTokens != null && amount > availableTokens}>{amount} tokenů</option>)}
                    </select>
                </div>
                <div>
                    <label htmlFor="scoring">Rozdělení banku</label>
                    <select id="scoring" value={settings.scoring}
                        onChange={(event) => setSettings({ ...settings, scoring: event.target.value })}>
                        <option value="dss">DSS – stejný díl spoluvítězům</option>
                        <option value="sos">SoS – podle druhé mocniny center</option>
                        <option value="unranked">Unranked – vrácení sázky všem</option>
                    </select>
                </div>
                <fieldset className="game-mode-options">
                    <legend>Herní režimy</legend>
                    <label><input id="gunboat" type="checkbox" checked={settings.gunboat}
                        onChange={(event) => setSettings({ ...settings, gunboat: event.target.checked })} /> Gunboat – bez chatu</label>
                    <label><input id="country-draft" type="checkbox" checked={settings.country_draft}
                        onChange={(event) => setSettings({ ...settings, country_draft: event.target.checked })} /> Draftování národů</label>
                    <small>U draftu hráči v lobby seřadí všech {selectedMap.max_players} národů této mapy podle svých preferencí.</small>
                </fieldset>
                <p className="token-form-help">Sázka se zmrazí při založení i připojení. U DSS a SoS získá sólový vítěz celý bank.</p>
                {durationFields.map(([field, label, values]) => <div key={field}>
                    <label htmlFor={field}>{label}</label>{" "}
                    <select id={field} value={settings[field]}
                        onChange={(event) => setSettings({ ...settings, [field]: Number(event.target.value) })}>
                        {values.map((minutes) => <option key={minutes} value={minutes}>{minutes / 60} h</option>)}
                    </select>
                </div>)}

                {availableTokens != null && settings.token_stake > availableTokens && <p role="status">Na tuto sázku nemáš dost tokenů.</p>}
                <button type="submit" disabled={creating || availableTokens == null || settings.token_stake > availableTokens}>
                    {creating ? "Vytvářím..." : "Vytvořit hru"}
                </button>
            </form>

                </details>
                <details className="home-action-panel" ref={invitePanel}>
                    <summary>Připojit se pomocí pozvánky</summary>
            <form onSubmit={handleJoinByCode}>
                <p className="token-form-help">Ve variantní hře platí basic účet dvojnásobný vklad. Premium účet platí základní vklad.</p>
                <label htmlFor="invite-code">Kód pozvánky</label>{" "}
                <input id="invite-code" value={inviteCode} required
                    onChange={(event) => setInviteCode(event.target.value)} />{" "}
                <button type="submit">Připojit se</button>
            </form>

                </details>
                <details className="home-action-panel">
                    <summary>E-mailová upozornění</summary>
                    <NotificationSettings key={user?.username} />
                    <AccountLogin key={`account-${user?.username}`} />
                </details>
            </div>
                </aside>
                <section className="dashboard-owned" aria-label="Přehled her">
            {!loaded ? <p role="status">Načítám hry…</p> : <>
                {tabs.map((tab) => <section key={tab.id} className="dashboard-view-panel" role="region"
                    id={`home-panel-${tab.id}`} aria-labelledby={`home-nav-${tab.id}`} hidden={selectedTab !== tab.id} tabIndex={0}>
                    {tab.id === "ranking" ? selectedTab === "ranking" && <Leaderboard username={user?.username} />
                        : tab.games.length ? <div className="game-card-grid">
                        {tab.games.map((game) => <HomeGameCard key={game.id} game={game} variant={tab.id === "public" ? "join" : tab.id}
                            currentUsername={user?.username} availableTokens={availableTokens} onJoin={handleJoinGame} />)}
                    </div> : <p className="home-empty-state">{tab.empty}</p>}
                </section>)}
            </>}
                </section>

            </div>
        </main>
        </DashboardShell>
    );
}

export default Home;
