import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { invitationCode } from "../services/invitation";
import api from "../services/api";
import DashboardShell from "../components/DashboardShell";
import PublicLayout from "../components/PublicLayout";
import { compareActiveGames, compareLobbyOccupancy, readGameVisits } from "../components/game/dashboardGameOrder";
import DashboardDialog from "../components/DashboardDialog";
import DashboardIcon from "../components/DashboardIcon";
import GameWorkspace from "../components/game/GameWorkspace";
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


function Replacements() {
    const { t } = useTranslation("dashboard");
    const navigate = useNavigate();
    const [seats, setSeats] = useState([]);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        const controller = new AbortController();
        api.get("games/replacements/", { signal: controller.signal })
            .then(({ data }) => setSeats(data))
            .catch(() => { if (!controller.signal.aborted) setFailed(true); });
        return () => controller.abort();
    }, []);
    async function claim(seat) {
        if (!window.confirm(t("claimConfirm", seat))) return;
        setBusy(true);
        try {
            await api.post("games/" + seat.game + "/replace/" + seat.id + "/", { stake: seat.stake });
            navigate("/games/" + seat.game);
        } catch { setFailed(true); }
        finally { setBusy(false); }
    }
    return <>
        {failed && <p role="alert">{t("claimFailed")}</p>}
        {seats.length > 0 && <section className="home-feedback">
            <h2>{t("openSeats")}</h2>
            {seats.map(seat => <p key={seat.id}>
                {t("seatInfo", seat)} · {new Date(seat.deadline).toLocaleString()}{" "}
                <button disabled={busy} onClick={() => claim(seat)}>{t("claim")}</button>
            </p>)}
        </section>}
    </>;
}

function HomeHeading({ view, children }) {
    const { t } = useTranslation("dashboard");
    return <header className="home-header">
        <div>
            <h1>{t(view === "games" ? "menu.games" : `views.${view}.title`)}</h1>
            {view !== "games" && <p>{t(`views.${view}.subtitle`)}</p>}
        </div>
        {children}
    </header>;
}

function SignedInHome({ user, logout }) {
    const { t } = useTranslation("dashboard");
    const location = useLocation();
    const isGuest = user.account_type === "guest";
    const notice = location.state?.noticeKey ? t(location.state.noticeKey) : location.state?.notice;
    const { wallet, walletError, refreshWallet } = useTokenWallet();
    const availableTokens = walletError ? null : wallet?.available;

    const [games, setGames] = useState([]);
    const [publicGames, setPublicGames] = useState([]);
    const [initialTab, setInitialTab] = useState(null);
    const loaded = initialTab !== null;
    const [gameVisits] = useState(() => readGameVisits(user?.username));
    const [pendingOnly, setPendingOnly] = useState(false);
    const premiumPanel = useRef(null);
    const premiumOutcome = new URLSearchParams(location.search).get("premium");
    const hasPremiumCheckout = !isGuest && user?.premium_test_price_czk > 0;
    useEffect(() => {
        if (hasPremiumCheckout && ["returned", "cancelled"].includes(premiumOutcome)) {
            premiumPanel.current.showModal();
        }
    }, [hasPremiumCheckout, premiumOutcome]);
    const createPanel = useRef(null);
    const invitePanel = useRef(null);
    const surrenderedAt = useCallback(game => game.players?.find(player =>
        player.username === user.username)?.surrendered_at, [user.username]);
    const activeGames = games.filter((game) => game.status === "active" && !surrenderedAt(game))
        .sort((a, b) => compareActiveGames(a, b, gameVisits));
    const waitingGames = games.filter((game) => game.status === "waiting").sort(compareLobbyOccupancy);
    const finishedGames = games.filter((game) => game.status === "finished" || surrenderedAt(game))
        .sort((a, b) => (Date.parse(surrenderedAt(b) || b.finished_at) || 0) - (Date.parse(surrenderedAt(a) || a.finished_at) || 0));
    const guestGames = [...activeGames, ...waitingGames];
    const guestFull = isGuest && guestGames.length >= 2;
    const ownTabs = isGuest ? [{ id: "games", games: guestGames }] : [
        { id: "active", games: activeGames },
        { id: "waiting", games: waitingGames },
        { id: "finished", games: finishedGames },
    ];
    const tabs = [
        ...ownTabs,
        { id: "public", games: publicGames.toSorted(compareLobbyOccupancy) },
        { id: "ranking", games: [] },
    ];
    const requestedView = new URLSearchParams(location.search).get("view");
    const selectedTab = location.pathname.replace(/\/+$/, "") === "/ranking" ? "ranking"
        : isGuest && ["active", "waiting", "finished"].includes(requestedView) ? "games"
        : tabs.some((tab) => tab.id !== "ranking" && tab.id === requestedView) ? requestedView : initialTab ?? (isGuest ? "games" : "active");
    const [name, setName] = useState("");
    const [settings, setSettings] = useState(defaultSettings);
    const [maps, setMaps] = useState([fallbackMap]);
    const [mapLoadFailed, setMapLoadFailed] = useState(false);
    const selectedMap = maps.find(map => map.key === settings.map_key) ?? maps[0];
    useEffect(() => {
        if (isGuest) return;
        let current = true;
        api.get("games/maps/").then(({data}) => {if (current) {setMaps(data); setMapLoadFailed(false);}})
            .catch(() => {if (current) setMapLoadFailed(true);});
        return () => {current = false;};
    }, [isGuest]);
    const navigate = useNavigate();
    const inviteInput = useRef(null);
    useEffect(() => {
        const code = invitationCode(location.hash);
        if (!loaded || !code) return;
        inviteInput.current.value = code;
        invitePanel.current.showModal();
        navigate(location.pathname + location.search, { replace: true });
    }, [loaded, location.hash, location.pathname, location.search, navigate]);

    const [formError, setFormError] = useState(null);
    const [error, setError] = useState(null);
    const [message, setMessage] = useState("");
    const [creating, setCreating] = useState(false);
    const creationFlight = useRef(false);


    const gameListVersion = useRef({ requested: 0, applied: 0 });
    const loadGames = useCallback((signal) => {
        const versions = gameListVersion.current;
        const version = ++versions.requested;
        return api.get("games/", { signal }).then(({ data }) => {
            if (!signal?.aborted && version > versions.applied) {
                versions.applied = version;
                setGames(data);
            }
            return data;
        }).catch(error => {
            if (signal || version < versions.applied) return;
            console.error("API request failed", error.response?.status);
            setError({ key: "feedback.loadGamesFailed" });
        });
    }, []);

    const loadPublicGames = useCallback(() => api.get("games/public/").then(({ data }) => {
        setPublicGames(data);
        return data;
    }).catch(error => {
        console.error("API request failed", error.response?.status);
        setError({ key: "feedback.loadPublicGamesFailed" });
    }), []);

    const loadAllGames = useCallback(() => Promise.all([loadGames(), loadPublicGames()]), [loadGames, loadPublicGames]);

    useEffect(() => {
        let current = true;
        loadAllGames().then(([own = []]) => {
            if (!current) return;
            if (isGuest) {
                setInitialTab(own.some(game => ["active", "waiting"].includes(game.status) && !surrenderedAt(game)) ? "games" : "public");
                return;
            }
            setInitialTab(own.some(game => game.status === "active" && !surrenderedAt(game)) ? "active" : "public");
        });
        return () => { current = false; };
    }, [loadAllGames, surrenderedAt, isGuest]);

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

        setError(null);
        setFormError(null);
        setMessage("");

        if (!name.trim()) {
            setFormError({ panel: "create", key: "feedback.missingName" });
            return;
        }
        if (availableTokens == null || settings.token_stake > availableTokens) {
            setFormError({ panel: "create", key: availableTokens == null ? "feedback.walletLoading" : "feedback.unaffordableStake" });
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

            createPanel.current.close();
            setMessage("feedback.gameCreated");

            await Promise.all([loadAllGames(), refreshWallet()]);

        } catch (error) {
            console.error("API request failed", error.response?.status);
            setFormError({ panel: "create", key: "feedback.createFailed", data: error.response?.data });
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
        setError(null);
        setFormError(null);
        setMessage("");
        try {
            const { data } = await api.post("games/join-by-code/", { invite_code: inviteInput.current.value.trim() });
            invitePanel.current.close();
            inviteInput.current.value = "";
            if (data?.id) return navigate(`/games/${data.id}`);
            setMessage("feedback.gameJoined");
            await Promise.all([loadAllGames(), refreshWallet()]);
        } catch (error) {
            setFormError({ panel: "join", key: "feedback.joinFailed", data: error.response?.data });
        }
    };

    const ownView = ownTabs.some(tab => tab.id === selectedTab);
    const showForm = panel => {
        setFormError(null);
        panel.current.showModal();
    };
    const formFeedback = formError && <p role="alert">{formatError(formError, t)}</p>;

    function renderGames(tab) {
        if (tab.id === "ranking") return selectedTab === "ranking" && <Leaderboard username={user.username} />;
        if (!tab.games.length) return <p className="home-empty-state">
            {t(tab.id === "games" ? "guest.empty" : `views.${tab.id}.empty`)}
        </p>;
        return <GameWorkspace games={tab.games} view={tab.id} username={user.username}
            pendingOnly={tab.id === "active" && pendingOnly} availableTokens={availableTokens} onJoin={guestFull ? null : handleJoinGame} />;
    }

    return (
        <DashboardShell onPremium={hasPremiumCheckout ? () => premiumPanel.current.showModal() : undefined}
            username={user?.username} accountType={user?.account_type} guestCode={user.guest_code} onLogout={logout} headquarters activeView={selectedTab} wallet={wallet} walletError={walletError}>
        <main className="home-page">
            <HomeHeading view={ownView ? "games" : selectedTab}>
                {selectedTab !== "ranking" && <div className="hq-actions">
                    <button className="hq-join" disabled={guestFull} onClick={() => showForm(invitePanel)}>
                        <DashboardIcon name="key" />{t("menu.join")}
                    </button>
                    {!isGuest && <button className="hq-create" onClick={() => showForm(createPanel)}>
                        <DashboardIcon name="plus" />{t("menu.create")}
                    </button>}
                </div>}
            </HomeHeading>
            {isGuest && loaded && selectedTab !== "ranking" && <p className="hq-guest-status" role="status">
                {t("guest.slots", { used: guestGames.length })} {guestFull && t("guest.full")}
            </p>}
            {!isGuest && <div className="hq-tabs" hidden={!ownView}>
                <nav aria-label={t("menu.games")}>
                    {ownTabs.map(({ id, games }, index) => <Link key={id} id={`home-nav-${id}`} to={`/?view=${id}`}
                        aria-current={selectedTab === id ? "page" : undefined}
                        onKeyDown={event => {
                            const next = event.key === "ArrowRight" ? (index + 1) % ownTabs.length
                                : event.key === "ArrowLeft" ? (index + ownTabs.length - 1) % ownTabs.length
                                : event.key === "Home" ? 0 : event.key === "End" ? ownTabs.length - 1 : null;
                            if (next === null) return;
                            event.preventDefault();
                            const target = event.currentTarget.parentElement.children[next];
                            target.focus();
                            target.click();
                        }}>{t(`views.${id}.tab`)} {loaded && games.length}</Link>)}
                </nav>
                {selectedTab === "active" && <label>
                    <input type="checkbox" checked={pendingOnly} onChange={event => setPendingOnly(event.target.checked)} />
                    {t("menu.filter")}
                </label>}
            </div>}
            <div className="home-feedback">
                {walletError && <p role="alert">{walletError} <button type="button" onClick={refreshWallet}>{t("common:retry")}</button></p>}
                {error && <p role="alert">{formatError(error, t)}</p>}
                {message && <p role="status">{t(message)}</p>}
                {!message && notice && <p role="status">{notice}</p>}
            </div>
            {!isGuest && <TokenRefillNotice wallet={wallet} />}
            {!isGuest && <DashboardDialog ref={createPanel} title={t("menu.create")}>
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
                    {formError?.panel === "create" && formFeedback}
                    <button type="submit" disabled={creating || availableTokens == null || settings.token_stake > availableTokens}>
                        {t(creating ? "create.submitting" : "create.submit")}
                    </button>
                </form>
            </DashboardDialog>}
            <DashboardDialog ref={invitePanel} title={t("menu.join")}>
                <form onSubmit={handleJoinByCode}>
                    <p className="token-form-help">{t("join.inviteHelp")}</p>
                    {guestFull && <p role="alert">{t("guest.full")}</p>}
                    <label htmlFor="invite-code">{t("join.inviteCode")}</label>{" "}
                    <input id="invite-code" ref={inviteInput} required />{" "}
                    {formError?.panel === "join" && formFeedback}
                    <button type="submit" disabled={guestFull}>{t("join.submit")}</button>
                </form>
            </DashboardDialog>
            {hasPremiumCheckout && <DashboardDialog ref={premiumPanel} title={t("common:accountTypes.premium")}>
                <PremiumCheckout key={user.username} accountType={user.account_type}
                    price={user.premium_test_price_czk} outcome={premiumOutcome} />
            </DashboardDialog>}
            <section className="dashboard-owned" aria-label={t("gamesOverview")}>
                {!loaded ? <p role="status">{t("loadingGames")}</p> : tabs.map(tab =>
                    <section key={tab.id} className="dashboard-view-panel" role="region" id={`home-panel-${tab.id}`}
                        aria-labelledby={`home-nav-${tab.id}`} hidden={selectedTab !== tab.id} tabIndex={0}>
                        {selectedTab === "public" && tab.id === "public" && !guestFull && <Replacements />}
                        {renderGames(tab)}
                    </section>
                )}
            </section>
        </main>
        </DashboardShell>
    );
}

export default function Home() {
    const { user, logout } = useAuth();
    return user ? <SignedInHome key={user.username} user={user} logout={logout} /> : <PublicLayout>
        <main className="home-page public-ranking">
            <HomeHeading view="ranking" />
            <Leaderboard />
        </main>
    </PublicLayout>;
}
