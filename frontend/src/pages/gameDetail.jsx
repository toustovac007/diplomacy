import { formatFeedback, Trans, useTranslation } from "../i18n";
import WaitingLobby from "../components/game/WaitingLobby";
import { GameReport } from "../feedback/ReportForm";
import LanguageSwitcher from "../components/LanguageSwitcher";
import PhaseReadinessPanel from "../components/game/PhaseReadinessPanel";
import GameHistory, { PhaseSummary } from "../components/game/GameHistory";
import historicalOrderLabel, { historicalOrderReason, phaseColors } from "../components/game/historicalOrderLabel";
import formatCountryName, { formatUnitCountryName } from "../components/game/formatCountryName";
import formatPhaseLabel from "../components/game/formatPhaseLabel";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";

import api from "../services/api";
import { useAuth } from "../context/AuthContext";


import OrderDraftBar from "../components/game/OrderDraftBar";
import OrderPanel from "../components/game/OrderPanel";

import {
    getOrders,
    getPreviousResolvedOrders,
    submitOrder,
    getRetreatOrders,
    submitRetreatOrder,
    getAdjustmentOrders,
    getAdjustmentStatus,
    submitAdjustmentOrder,
    cancelAdjustmentOrder,
    cancelMovementOrder,
} from "../services/orders";

import GameMap from "../components/game/GameBoard";
import { recordGameVisit } from "../components/game/dashboardGameOrder";
import GameSettingsSummary from "../components/game/GameSettingsSummary";
import VictorySummary from "../components/game/VictorySummary";
import BoardCountsTable from "../components/game/BoardCountsTable";
import GameTrends from "../components/game/GameTrends";
import boardCounts from "../components/game/boardCounts";
import GameChat from "../components/game/GameChat";
import DrawProposalPanel from "../components/game/DrawProposalPanel";
import SurrenderPanel from "../components/game/SurrenderPanel";
import { DeskIcon, PanelTools, TurnClock, UnitOrders } from "../components/game/PlayDesk";
import { PlayerFlag } from "../components/game/GameFacts";
import "./gameDetail.css";
import "./playDesk.css";

const COMPACT_SCREEN = "(max-width: 850px), (max-width: 1150px) and (max-height: 540px)";
const MULTI_COASTS = {
    SPA: ["nc", "sc"],
    STP: ["nc", "sc"],
    BUL: ["ec", "sc"],
};



function GameDetail() {
    const { t, i18n } = useTranslation("game");
    const locale = i18n.resolvedLanguage;
    const countryName = (entry) => formatCountryName(entry.country, entry.country_name, t, locale);

    const [draftOrderType, setDraftOrderType] = useState(null);
    const [supportedUnit, setSupportedUnit] = useState(null);
    const [convoyedUnit, setConvoyedUnit] = useState(null);
    const [coastSelection, setCoastSelection] = useState(null);

    const [mapOrderMessage, setMapOrderMessage] =
        useState("");

    const [mapOrderError, setMapOrderError] =
        useState("");
    const [selectedUnit, setSelectedUnit] =
        useState(null);
    const [mapTarget, setMapTarget] =
        useState("");
    // The result outlives the draft, without becoming a zoom anchor or a selectable order.
    const [targetFeedback, setTargetFeedback] = useState(null);
    useEffect(() => {
        if (!targetFeedback) return;
        const timer = setTimeout(() => setTargetFeedback(null), 1000);
        return () => clearTimeout(timer);
    }, [targetFeedback]);
    const { gameId } = useParams();
    const navigate = useNavigate();
    const { user, logout } = useAuth();
    const [starting, setStarting] = useState(false);
    const startPending = useRef(false);
    const [deleting, setDeleting] = useState(false);
    const deletePending = useRef(false);

    const [game, setGame] = useState(null);
    const username = user?.username;
    const isGuest = user?.account_type === "guest";
    const currentPlayer = game?.players?.find((player) => player.username === username);
    const surrendered = Boolean(currentPlayer?.surrendered_at);
    const activeGameId = game?.status === "active" && !surrendered ? game.id : null;
    useEffect(() => {
        if (!isGuest && username && activeGameId != null && String(activeGameId) === gameId) {
            recordGameVisit(username, activeGameId);
        }
    }, [username, activeGameId, gameId, isGuest]);
    const [lobbyRefreshError, setLobbyRefreshError] = useState(null);
    useEffect(() => {
        if (game?.status !== "waiting" || String(game.id) !== gameId || starting || deleting) return;
        const controller = new AbortController();
        let pending = false;
        const refreshLobby = async () => {
            if (pending || controller.signal.aborted) return;
            pending = true;
            try {
                const response = await api.get(`games/${gameId}/`, {
                    signal: controller.signal,
                    timeout: 15000,
                });
                if (controller.signal.aborted) return;
                // A delayed lobby response must not replace an already started game.
                setGame((current) => current?.status === "waiting" && String(current.id) === gameId
                    ? response.data : current);
                setLobbyRefreshError(null);
            } catch (error) {
                if (!controller.signal.aborted && error.response?.status === 404) {
                    navigate("/", { replace: true, state: { noticeKey: "game:lobby.expired" } });
                    return;
                }
                if (!controller.signal.aborted) {
                    setLobbyRefreshError({ gameId, message: { key: "lobby.refreshFailed" } });
                }
            } finally {
                pending = false;
            }
        };
        const timer = setInterval(refreshLobby, 5000);
        return () => {
            clearInterval(timer);
            controller.abort();
        };
    }, [gameId, game?.id, game?.status, starting, deleting, navigate]);

    const [focusGameId, setFocusGameId] = useState(null);
    const [focusPaneSelection, setFocusPane] = useState("map");
    const focusPane = game?.gunboat && focusPaneSelection === "diplomacy" ? "map" : focusPaneSelection;
    const [expanded, setExpanded] = useState(false);
    const [locate, setLocate] = useState(null);
    const menuRef = useRef(null);
    const panelRef = useRef(null);
    const live = activeGameId != null && Boolean(game.current_phase);
    const [narrowFocus, setNarrowFocus] = useState(() => window.matchMedia?.(COMPACT_SCREEN).matches ?? false);
    useEffect(() => {
        if (!narrowFocus || !mapOrderMessage) return;
        const timer = setTimeout(() => setMapOrderMessage(""), 2600);
        return () => clearTimeout(timer);
    }, [mapOrderMessage, narrowFocus]);

    const focusMode = focusGameId === gameId && String(game?.id) === gameId
        && activeGameId != null && Boolean(game.current_phase);
    const pageRef = useRef(null);
    const focusEntryRef = useRef(null);
    useEffect(() => {
        function closeMenu(event) {
            const menu = menuRef.current;
            if (menu?.open && !menu.contains(event.target) && !document.querySelector("dialog[open]")) menu.open = false;
        }
        document.addEventListener("pointerdown", closeMenu);
        return () => document.removeEventListener("pointerdown", closeMenu);
    }, []);
    useEffect(() => {
        const media = window.matchMedia?.(COMPACT_SCREEN);
        const update = (event) => setNarrowFocus(event.matches);
        media?.addEventListener("change", update);
        return () => media?.removeEventListener("change", update);
    }, []);
    useEffect(() => {
        if (!focusMode) return;
        const bodyOverflow = document.body.style.overflow;
        const htmlOverflow = document.documentElement.style.overflow;
        const entry = focusEntryRef.current;
        const page = pageRef.current;
        document.body.style.overflow = "hidden";
        document.documentElement.style.overflow = "hidden";
        entry?.focus();
        const keydown = (event) => {
            if (event.key === "Tab") {
                const controls = [...pageRef.current.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex="0"]')]
                    .filter((node) => node.getClientRects().length && !node.closest('[hidden]'));
                const first = controls[0], last = controls.at(-1);
                if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
                if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
            }
        };
        document.addEventListener("keydown", keydown);
        return () => {
            document.body.style.overflow = bodyOverflow;
            document.documentElement.style.overflow = htmlOverflow;
            document.removeEventListener("keydown", keydown);
            // After React has restored normal visibility (or rendered the result).
            queueMicrotask(() => (entry?.isConnected ? entry : page)?.focus());
        };
    }, [focusMode]);
    const [readiness, setReadiness] = useState(null);
    const ordersLocked = Boolean(game?.current_phase?.paused_at) || !["retreat", undefined].includes(game?.current_phase?.phase_type)
        && readiness?.phase?.id === game?.current_phase?.id
        && (readiness.is_ready || readiness.pending || readiness.phase_resolved);
    const clearDraft = (unit = null, feedback = null) => {
        setTargetFeedback(feedback);
        setSelectedUnit(unit);
        setMapTarget("");
        setDraftOrderType(null);
        setSupportedUnit(null);
        setConvoyedUnit(null);
        setCoastSelection(null);
    };

    const handleReadinessChange = (value) => {
        setReadiness(value);
        if (value.is_ready || value.pending) clearDraft();
    };

    const [tabSelection, setTabSelection] = useState(null);
    const [unreadCount, setUnreadCount] = useState(0);
    const tabScope = gameId + ":" + game?.status;
    const activeTab = tabSelection?.scope === tabScope && !((game?.gunboat || surrendered) && tabSelection.tab === "diplomacy") ? tabSelection.tab : "game";
    const floating = focusMode || (live && narrowFocus);
    const pane = focusMode ? focusPane : activeTab === "map" && !floating ? "game" : activeTab;
    const chatVisible = !game?.gunboat && pane === "diplomacy";
    const historyVisited = tabSelection?.scope === tabScope && tabSelection.historyVisited;
    const selectNormalTab = (tab) => setTabSelection({
        scope: tabScope, tab, historyVisited: historyVisited || tab === "history",
    });
    const selectTab = tab => {
        setExpanded(false);
        if (!focusMode) return selectNormalTab(tab);
        setFocusPane(tab);
        if (tab === "history") selectNormalTab(tab);
    };
    const [previousHistory, setPreviousHistory] = useState(null);
    // Cache is scoped to the game and current phase; stale requests cannot replace it.
    const historyKey = `${gameId}:${game?.status}:${game?.current_phase?.id ?? "none"}`;
    const history = previousHistory?.key === historyKey ? previousHistory : null;
    const showPreviousOrders = history?.show === true;
    const previousPhases = useMemo(() => history?.data?.history_available
        ? [...(history.data.earlier_phases ?? []), history.data] : [], [history?.data]);
    const previousMapOrders = useMemo(() => previousPhases.flatMap(({ phase, orders }) =>
        (orders ?? []).map(order => ({ ...order, historyPhase: phase.phase_type }))), [previousPhases]);
    const loadPrevious = async (show) => {
        if (!show && (history?.loading || history?.data)) return;
        if (show && live && !history?.show) selectTab("game");
        if (history?.show || history?.data || history?.loading) {
            setPreviousHistory({ ...history, show: !history.show });
            return;
        }
        setPreviousHistory({ key: historyKey, show, loading: true, error: "", data: null });
        try {
            const data = await getPreviousResolvedOrders(gameId);
            setPreviousHistory((current) => current?.key === historyKey
                ? { ...current, loading: false, data } : current);
        } catch (error) {
            setPreviousHistory((current) => current?.key === historyKey
                ? { ...current, loading: false, error: error.response?.data?.detail || { key: "previousOrders.failed" } } : current);
        }
    };
    const togglePreviousOrders = () => loadPrevious(true);
    const isRetreat = game?.current_phase?.phase_type === "retreat";
    const isAdjustment = game?.current_phase?.phase_type === "adjustment";
    const [adjustmentStatus, setAdjustmentStatus] = useState(null);
    const [mapSaving, setMapSaving] = useState(false);
    const [loading, setLoading] = useState(true);

    const [error, setError] = useState("");
    const [message, setMessage] = useState("");
    const [orders, setOrders] = useState([]);
    const [ordersLoading, setOrdersLoading] =
        useState(false);
    const gameRefresh = useRef({ request: 0, phaseKey: null });

    const mapVisible = pane !== "history" && !(narrowFocus && pane === "diplomacy");
    const editingDraft = activeGameId != null && game?.current_phase && mapVisible && !showPreviousOrders
        && !ordersLocked && Boolean(selectedUnit || coastSelection || (isAdjustment && mapTarget));

    const selectMapUnit = (unit) => {
        if (ordersLocked || mapSaving) return;
        clearDraft(unit);
        setMapOrderError("");
        setMapOrderMessage("");
    };

    const cancelDraft = () => selectMapUnit(null);

    const rejectDraft = (error, target) => {
        clearDraft(null, target ? { code: target, accepted: false } : null);
        setMapOrderMessage("");
        setMapOrderError(error);
    };

    const stepBack = () => {
        if (ordersLocked || mapSaving) return;
        if (coastSelection) {
            setCoastSelection(null);
            // A build starts at a center, not at a unit. Keep its build menu open.
            if (coastSelection.mode !== "build") setMapTarget("");
        } else if (draftOrderType === "support-target") {
            setDraftOrderType("support-mode");
        } else if (draftOrderType === "support-mode") {
            setSupportedUnit(null);
            setDraftOrderType("support-unit");
        } else if (draftOrderType === "convoy-target") {
            setConvoyedUnit(null);
            setDraftOrderType("convoy-unit");
        } else {
            clearDraft(selectedUnit);
        }
    };

    const handleEscape = useEffectEvent(event => {
        if (event.key !== "Escape" || event.isComposing || event.defaultPrevented || event.repeat) return;
        if (event.target.closest?.("dialog, [role=alertdialog]")) return;
        if (menuRef.current?.open) {
            menuRef.current.open = false;
            return;
        }
        if (showPreviousOrders && mapVisible) {
            event.preventDefault();
            togglePreviousOrders();
        } else if (editingDraft) {
            if (event.target.closest?.("input:not([type=range]), textarea, select, [contenteditable=true]")) return;
            event.preventDefault();
            cancelDraft();
        } else if (focusMode) {
            event.preventDefault();
            setExpanded(false);
            selectNormalTab(pane === "map" ? "game" : pane);
            setFocusGameId(null);
        }
    });
    useEffect(() => {
        const keydown = event => handleEscape(event);
        document.addEventListener("keydown", keydown);
        return () => document.removeEventListener("keydown", keydown);
    }, []);

    const loadGame = async () => {
        const request = ++gameRefresh.current.request;
        const isCurrent = () => request === gameRefresh.current.request;
        try {
            const response = await api.get(`games/${gameId}/`);
            if (!isCurrent()) return;

            // Readiness polling and the last retreat can refresh the same phase concurrently.
            const phaseKey = `${gameId}:${response.data.current_phase?.id ?? ""}`;
            if (gameRefresh.current.phaseKey !== phaseKey) {
                gameRefresh.current.phaseKey = phaseKey;
                setOrders([]);
                setAdjustmentStatus(null);
                setMapOrderError("");
                setMapOrderMessage("");
                clearDraft();
            }
            setGame(response.data);
        } catch (error) {
            if (!isCurrent()) return;
            console.error("API request failed", error.response?.status);

            if (error.response?.status === 404) {
                if (isGuest && game?.status === "active") {
                    navigate("/", { replace: true, state: { noticeKey: "guest.ended" } });
                    return;
                }
                setError(
                    { key: "feedback.unavailable" }
                );
            } else {
                setError({ key: "feedback.loadFailed" });
            }
        } finally {
            if (isCurrent()) setLoading(false);
        }
    };


    const loadOrders = async () => {
        try {
            setOrdersLoading(true);

            let data;
            if (isAdjustment) {
                const [savedOrders, status] = await Promise.all([
                    getAdjustmentOrders(gameId), getAdjustmentStatus(gameId),
                ]);
                data = savedOrders;
                setAdjustmentStatus(status);
            } else {
                data = await (isRetreat ? getRetreatOrders : getOrders)(gameId);
            }


            setOrders(data);

        } catch (error) {
            if (isAdjustment) setAdjustmentStatus(null);
            setMapOrderError({ key: "orders:feedback.loadFailed" });
            console.error(
                "Nepodařilo se načíst rozkazy:",
                error.response?.status
            );

        } finally {
            setOrdersLoading(false);
        }
    };


    const handleOrderSaved = async () => {
        clearDraft();
        await loadOrders();
    };

    const loadGameOnNavigation = useEffectEvent(loadGame);
    const loadPhaseOrders = useEffectEvent(loadOrders);

    useEffect(() => {
        const refresh = gameRefresh.current;
        loadGameOnNavigation();
        return () => { refresh.request++; };
    }, [gameId]);

    useEffect(() => {
        if (activeGameId != null && ["movement", "retreat", "adjustment"].includes(game?.current_phase?.phase_type)) {
            loadPhaseOrders();
        }
    }, [gameId, activeGameId, game?.current_phase?.id, game?.current_phase?.phase_type]);

    const saveMapOrder = async (data) => {
        if (ordersLocked || mapSaving) return;
        const phaseKey = gameRefresh.current.phaseKey;
        const target = data.target ?? data.support_target ?? data.convoy_target ?? data.province
            ?? (data.order_type === "support" ? supportedUnit?.province_code : null);
        setMapSaving(true);
        setMapOrderError("");
        setMapOrderMessage("");

        try {
            const submit = isAdjustment ? submitAdjustmentOrder : isRetreat ? submitRetreatOrder : submitOrder;
            const savedOrder = await submit(gameId, data);
            if (phaseKey !== gameRefresh.current.phaseKey) return;

            const signal = savedOrder?.result_reason === "gunboat_signal";
            clearDraft(null, target ? { code: target, accepted: !signal } : null);
            if (isRetreat && savedOrder.phase_resolved === true) {
                setOrders([]);
                await loadGame();
                setMapOrderMessage({ key: "orders:feedback.lastRetreatSaved" });
            } else {
                await loadOrders();
                if (phaseKey === gameRefresh.current.phaseKey) setMapOrderMessage({ key: signal ? "orders:signal" : "orders:feedback.saved" });
            }
        } catch (error) {
            if (phaseKey !== gameRefresh.current.phaseKey) return;
            const payload = error.response?.data;
            const reason = typeof payload === "string" ? payload : Object.values(payload ?? {}).flat().join(" ");
            rejectDraft(reason || { key: "orders:feedback.saveFailed" }, target);
        } finally {
            setMapSaving(false);
        }
    };

    const handleCancelOrder = async (orderId) => {
        if (ordersLocked) return;
        if (mapSaving) return;
        setMapSaving(true);
        setMapOrderError("");
        setMapOrderMessage("");
        try {
            const cancel = isAdjustment ? cancelAdjustmentOrder : cancelMovementOrder;
            await cancel(gameId, orderId);
            clearDraft();
            await loadOrders();
            setMapOrderMessage({ key: "orders:feedback.cancelled" });
        } catch (error) {
            setMapOrderError(error.response?.data?.detail || { key: "orders:feedback.cancelFailed" });
        } finally {
            setMapSaving(false);
        }
    };

    const handleBuild = async (unitType) => {
        if (ordersLocked) return;
        const center = adjustmentStatus?.buildable_home_centers.find((item) => item.code === mapTarget);
        if (!center || mapSaving || adjustmentStatus.builds_remaining <= 0) return;
        if (unitType === "fleet" && center.fleet_coast_codes.length) {
            setCoastSelection({ mode: "build", provinceCode: center.code, options: center.fleet_coast_codes });
            return;
        }
        await saveMapOrder({ order_type: "build", unit_type: unitType, province: center.code });
    };


    const handleMapProvinceClick = async (provinceCode, clickedUnit) => {
        if (ordersLocked || mapSaving) return;
        if (isAdjustment) {
            if (!adjustmentStatus || adjustmentStatus.builds_remaining <= 0) return;
            if (!adjustmentStatus.buildable_home_centers.some(center => center.code === provinceCode)) return;
            cancelDraft();
            setMapTarget(provinceCode);
            return;
        }
        if (!selectedUnit) return;

        if (draftOrderType === "convoy-unit") {
            if (clickedUnit?.unit_type !== "army") {
                rejectDraft({ key: "orders:instructions.convoyUnitError" }, provinceCode);
                return;
            }
            setConvoyedUnit(clickedUnit);
            setDraftOrderType("convoy-target");
            return;
        }
        if (draftOrderType === "support-unit") {
            if (!clickedUnit || clickedUnit.id === selectedUnit.id) {
                rejectDraft({ key: clickedUnit ? "orders:instructions.supportSelfError" : "orders:instructions.supportUnitError" }, provinceCode);
                return;
            }
            setSupportedUnit(clickedUnit);
            setDraftOrderType("support-mode");
            return;
        }

        const unit_id = selectedUnit.id;
        if (draftOrderType === "move-convoy") {
            await saveMapOrder({ unit_id, order_type: "move", target: provinceCode, via_convoy: true });
            return;
        }
        if (draftOrderType === "convoy-target" && convoyedUnit) {
            await saveMapOrder({ unit_id, order_type: "convoy", convoyed_unit_id: convoyedUnit.id, convoy_target: provinceCode });
            return;
        }

        const support = draftOrderType === "support-target";
        if (!support && draftOrderType !== "move" && draftOrderType !== "retreat") return;
        const movingUnit = support ? supportedUnit : selectedUnit;
        if (!movingUnit) return;
        const order = support
            ? { unit_id, order_type: "support", supported_unit_id: movingUnit.id, support_target: provinceCode }
            : { unit_id, order_type: draftOrderType, target: provinceCode };
        const options = (game.map_info?.coasts ?? MULTI_COASTS)[provinceCode];
        if (movingUnit.unit_type === "fleet" && options?.length) {
            setMapTarget(provinceCode);
            setCoastSelection({ mode: order.order_type, provinceCode, options, order });
            return;
        }
        await saveMapOrder(order);
    };

    const handleCoastSelect = async (coastCode) => {
        if (ordersLocked || mapSaving || !coastSelection) return;
        const { mode, provinceCode, order } = coastSelection;
        if (mode === "transform" && selectedUnit) {
            await saveMapOrder({ unit_id: selectedUnit.id, order_type: "transform", transform_to: "fleet", target_coast_code: coastCode });
        } else if (mode === "build" && isAdjustment) {
            await saveMapOrder({ order_type: "build", unit_type: "fleet", province: provinceCode, coast_code: coastCode });
        } else if (order) {
            const field = mode === "support" ? "support_target_coast_code" : "target_coast_code";
            await saveMapOrder({ ...order, [field]: coastCode });
        }
    };

    const handleMapOrderType = async (orderType) => {
        if (ordersLocked || mapSaving || !selectedUnit) return;
        selectMapUnit(selectedUnit);

        if (isAdjustment) {
            if (orderType === "disband" && !selectedUnit.is_dislodged && adjustmentStatus?.disbands_remaining > 0) {
                await saveMapOrder({ order_type: "disband", unit_id: selectedUnit.id });
            }
            return;
        }
        if (isRetreat) {
            if (!selectedUnit.is_dislodged) return;
            if (orderType === "disband") {
                await saveMapOrder({ unit_id: selectedUnit.id, order_type: "disband" });
            } else if (orderType === "retreat") {
                setDraftOrderType("retreat");
            }
            return;
        }

        if (game.current_phase.phase_type !== "movement") return;
        if (orderType === "transform" && game.map_info?.transform_units) {
            const kind = selectedUnit.unit_type === "army" ? "fleet" : "army";
            const options = game.map_info.coasts?.[selectedUnit.province];
            if (kind === "fleet" && options?.length) {
                setCoastSelection({mode: "transform", provinceCode: selectedUnit.province, options});
            } else {
                await saveMapOrder({unit_id: selectedUnit.id, order_type: "transform", transform_to: kind});
            }
            return;
        }
        if (orderType === "move-convoy" && selectedUnit.unit_type === "army" && selectedUnit.province_type === "coastal") {
            setDraftOrderType("move-convoy");
            return;
        }
        if (orderType === "convoy" && selectedUnit.unit_type === "fleet" && selectedUnit.province_type === "sea") {
            setDraftOrderType("convoy-unit");
            return;
        }

        if (orderType === "hold") {
            await saveMapOrder({
                unit_id: selectedUnit.id,
                order_type: "hold",
            });

            return;
        }


        if (orderType === "move") {
            setDraftOrderType("move");
            return;
        }

        if (orderType === "support") {
            setDraftOrderType("support-unit");
        }
    };



    const handleSupportModeSelect = async (mode) => {
        if (ordersLocked || mapSaving) return;
        if (!selectedUnit || !supportedUnit) {
            return;
        }

        if (mode === "hold") {
            await saveMapOrder({
                unit_id: selectedUnit.id,
                order_type: "support",
                supported_unit_id: supportedUnit.id,
            });

            return;
        }

        if (mode === "move") {
            setMapTarget("");
            setDraftOrderType("support-target");
        }
    };


    const handleStartGame = async () => {
        if (startPending.current || deletePending.current) return;
        startPending.current = true;
        setStarting(true);
        setError("");
        setMessage("");

        try {
            const response = await api.post(
                `games/${gameId}/start/`
            );

            setGame(response.data);
            setMessage({ key: "lobby.started" });

        } catch (error) {
            console.error("API request failed", error.response?.status);

            const backendMessage =
                error.response?.data?.detail;

            if (backendMessage) {
                setError(backendMessage);
            } else {
                setError({ key: "lobby.startFailed" });
            }
        } finally {
            startPending.current = false;
            setStarting(false);
        }
    };


    const handleDeleteGame = async () => {
        if (deletePending.current || startPending.current) return;
        deletePending.current = true;
        setDeleting(true);
        setError("");
        setMessage("");
        try {
            await api.delete(`games/${gameId}/`, { timeout: 15000 });
            navigate("/", { replace: true, state: { noticeKey: "game:lobby.deleted" } });
        } catch (failure) {
            if (failure.response?.status === 404) {
                navigate("/", { replace: true, state: { noticeKey: "game:lobby.expired" } });
            } else if (failure.response?.status === 409) {
                setError(failure.response.data?.detail || { key: "lobby.alreadyStarted" });
                try { const response = await api.get(`games/${gameId}/`); setGame(response.data); }
                catch { /* Keep the error and allow retry if the refresh fails. */ }
            } else setError(failure.response?.data?.detail || { key: "lobby.deleteFailed" });
        } finally {
            deletePending.current = false;
            setDeleting(false);
        }
    };

    if (loading) {
        return <p>{t("loading")}</p>;
    }


    if (!game) {
        return (
            <div>
                <p>{formatFeedback(error, t)}</p>

                <Link to="/">
                    {t("navigation.backToHome")}
                </Link>
            </div>
        );
    }


    if (game.status === "waiting") {
        return <WaitingLobby key={`${game.id}:${game.invite_code ?? ""}`} game={game}
            username={user?.username} onLogout={logout} onStart={handleStartGame}
            starting={starting} error={formatFeedback(error, t)} message={formatFeedback(message, t)}
            onDelete={handleDeleteGame} deleting={deleting}
            onPreferencesSaved={(preferences) => setGame((current) => String(current?.id) === gameId && current.status === "waiting"
                ? { ...current, country_preferences: preferences, players: current.players.map((player) =>
                    player.username === user?.username ? { ...player, preferences_submitted: true } : player) } : current)}
            refreshError={lobbyRefreshError?.gameId === gameId ? formatFeedback(lobbyRefreshError.message, t) : ""} />;
    }

    const previousOrdersButton = (
        <button type="button" onClick={togglePreviousOrders} aria-expanded={showPreviousOrders}
            aria-controls={showPreviousOrders ? "game-previous-orders" : undefined}>
            {showPreviousOrders ? t("previousOrders.hide") : t("previousOrders.show")}
        </button>
    );
    const previousOrdersPanel = showPreviousOrders && (
        <section id="game-previous-orders" className="game-card game-previous-orders" aria-label={t("previousOrders.label")}>
            {history.loading && <p>{t("previousOrders.loading")}</p>}
            {history.error && <p role="alert">{formatFeedback(history.error, t)}</p>}
            {history.data && (!history.data.history_available
                ? <p>{t("previousOrders.unavailable")}</p>
                : <>
                    <button onClick={togglePreviousOrders}>{t("previousOrders.hide")}</button>
                    <h3>{t("previousOrders.label")}</h3>
                    <p>{t("previousOrders.readOnly")}</p>
                    <div className="previous-legend">{previousPhases.map(({ phase }) =>
                        <span key={phase.id} style={{ borderColor: phaseColors[phase.phase_type] }}>
                            {formatPhaseLabel(phase, t)}
                        </span>)}</div>
                    {previousPhases.map(({ phase, orders, centers }) => <details key={phase.id} open>
                        <summary>{formatPhaseLabel(phase, t)} {orders && `(${orders.length})`}</summary>
                        <PhaseSummary data={{ orders, centers }} country={currentPlayer?.country} />
                        {!orders ? <p>{t("previousOrders.unavailable")}</p> :
                            <ul>{orders.map((order, index) => {
                                const reason = historicalOrderReason(order, t, locale);
                                return <li key={`${order.id}-${index}`} style={{ color: order.result === "failed" ? "#dc2626" : undefined }}>
                                    {order.result === "failed" ? "✗" : "✓"} {countryName(order)}: {historicalOrderLabel(order, t)}
                                    {reason && ` — ${reason}`}
                                </li>;
                            })}</ul>}
                    </details>)}
                </>)}
        </section>
    );
    const gameNotices = (error || message) && <div className="game-notices">
        {error && <p role="alert">{formatFeedback(error, t)}</p>}
        {message && <p role="status">{formatFeedback(message, t)}</p>}
    </div>;

    const myUnits = game.units?.filter(
        (unit) => unit.owner_username === user?.username
    ) ?? [];
    const canSurrender = currentPlayer && !surrendered && (myUnits.length > 0
        || (currentPlayer.country && game.supply_centers?.some((center) => center.owner_country === currentPlayer.country)));
    const orderableUnits = isRetreat
        ? myUnits.filter((unit) => unit.is_dislodged)
        : isAdjustment
            ? myUnits.filter((unit) => !unit.is_dislodged && adjustmentStatus?.disbands_remaining > 0 && !orders.some((order) => order.saved_unit_id === unit.id))
            : myUnits;
    const buildableCenters = isAdjustment && adjustmentStatus?.builds_remaining > 0
        ? adjustmentStatus.buildable_home_centers : [];






    const gameInfo = <>
        <p><Trans t={t} i18nKey="dashboard:gameCard.creator" components={{ name: <strong>{game.creator}</strong> }} /></p>
        <h3>{t("dashboard:gameCard.players")}</h3>
            <ul>
                {game.players.map((player) => (
                    <li key={player.id}>
                        <strong>{player.username}</strong>

                        {player.username === game.creator &&
                            t("settings.creatorTag")
                        }

                        {(player.country_name || player.country) && (
                            <>
                                {" — "}
                                {countryName(player)}
                            </>
                        )}
                        {player.surrendered_at && t("settings.surrenderedTag")}
                    </li>
                ))}
            </ul>
        <GameSettingsSummary game={game} />
    </>;
    const hasTabs = ["active", "finished"].includes(game.status);
    const gameInfoPanel = <details className="game-secondary-panel game-info-details">
        <summary>{t("settings.about")}</summary>
        {gameInfo}
    </details>;
    const tabs = [{ id: "game", label: game.status === "finished" || surrendered ? t("tabs.result") : live ? t("desk.orders") : t("tabs.game") },
        ...(currentPlayer && !surrendered ? [{ id: "diplomacy", label: live ? t("desk.messages") : t("tabs.diplomacy"), disabled: game.gunboat }] : []),
        ...(live ? [{ id: "overview", label: t("desk.overview") }] : []),
        ...(currentPlayer ? [{ id: "history", label: t("tabs.history") }] : [])];
    const tabKeyDown = (event, index) => {
        const enabled = tabs.map((tab, position) => ({ ...tab, position })).filter((tab) => !tab.disabled);
        const current = enabled.findIndex((tab) => tab.position === index);
        let next;
        if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (current + 1) % enabled.length;
        else if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (current + enabled.length - 1) % enabled.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = enabled.length - 1;
        else return;
        event.preventDefault();
        selectTab(enabled[next].id);
        event.currentTarget.parentElement.querySelectorAll('[role="tab"]')[enabled[next].position].focus();
    };

    const mapFeedback = <>
        {mapOrderError && (
            <p className="map-feedback-error" role="alert">
                {formatFeedback(mapOrderError, t)}
            </p>
        )}

        {mapOrderMessage && (
            <p className="map-feedback-success" role="status">
                {formatFeedback(mapOrderMessage, t)}
            </p>
        )}
    </>;

    const navigation = <div className="game-tabs" role="tablist" aria-label={t("tabs.label")}>
        {tabs.map((tab, index) => <button key={tab.id} type="button" role="tab"
            disabled={tab.disabled} title={tab.disabled ? t("tabs.gunboat") : tab.label}
            className="game-tab" id={"game-tab-" + tab.id} aria-controls={tab.disabled ? undefined : "game-panel-" + tab.id}
            aria-selected={pane === tab.id} tabIndex={pane === tab.id || (pane === "map" && !index) ? 0 : -1}
            onKeyDown={(event) => tabKeyDown(event, index)}
            onClick={() => selectTab(floating && pane === tab.id ? "map" : tab.id)}>
            {live && <DeskIcon name={tab.id} />}{tab.label}
            {tab.id === "diplomacy" && unreadCount > 0 && <span className="tab-badge"
                aria-label={t("chat.unreadMessages", { unreadCount })}>{unreadCount}</span>}
        </button>)}
    </div>;
    const chatPanel = currentPlayer && !surrendered && !game.gunboat &&
        <section key="messages" className="game-tab-panel" role="tabpanel" id="game-panel-diplomacy"
            aria-labelledby="game-tab-diplomacy" hidden={!chatVisible} tabIndex={0}>
            <GameChat key={"chat:" + game.id + ":" + currentPlayer.id} game={game} currentPlayer={currentPlayer}
                visible={chatVisible} onUnreadCountChange={setUnreadCount} />
        </section>;
    const historyPanel = currentPlayer && <section className="game-tab-panel" role="tabpanel" id="game-panel-history"
        aria-labelledby="game-tab-history" hidden={pane !== "history"} tabIndex={0}>
        {live && <button className="desk-return" onClick={() => selectTab(floating ? "map" : "game")}>
            ← {t("desk.live")}
        </button>}
        {historyVisited && <GameHistory game={game} key={"history:" + game.id + ":" + game.current_phase?.id + ":" + game.status}
            gameId={game.id} mapKey={game.map_key} mapInfo={game.map_info} geography={game.geography} embedded active={pane === "history"} country={currentPlayer.country} />}
    </section>;

    if (live) {
        const pickUnit = unit => {
            if (mapSaving || showPreviousOrders) return;
            selectMapUnit(unit);
            setLocate({ unit });
            if (floating) selectTab("map");
        };
        const toggleFocus = () => {
            setExpanded(false);
            if (focusMode) {
                selectNormalTab(pane === "map" ? "game" : pane);
                setFocusGameId(null);
            } else {
                setFocusPane(narrowFocus || activeTab === "game" ? "map" : activeTab);
                setFocusGameId(gameId);
            }
        };
        const closePanel = () => selectTab(floating ? "map" : "game");
        const showPanel = pane !== "map" && pane !== "history";
        const title = tabs.find(tab => tab.id === pane)?.label;
        return <div ref={pageRef} className={`game-detail-page play-desk${focusMode ? " focus-mode" : ""}${game.gunboat ? " gunboat-game" : ""}`}
            role={focusMode ? "dialog" : undefined} aria-modal={focusMode || undefined}
            aria-label={focusMode ? t("focus.label") : undefined} tabIndex={-1}>
            <header className="game-header focus-toolbar">
                <Link to="/" title={t("navigation.backToGames")}><span>{t("navigation.backToGames")}</span></Link>
                <div className="focus-title">
                    <strong title={game.name}>{game.name}</strong>
                    {currentPlayer && <span><PlayerFlag player={currentPlayer} />{countryName(currentPlayer)}</span>}
                </div>
                <span className="desk-phase">{formatPhaseLabel(game.current_phase, t)}</span>
                {game.current_phase.paused_at ? <strong>{t("feedback:manage.paused")}</strong> : <TurnClock deadline={game.current_phase.deadline} />}
                <button className="desk-full" type="button" ref={focusEntryRef} onClick={toggleFocus}
                    title={t(focusMode ? "focus.exit" : "focus.enter")}>
                    <DeskIcon name={focusMode ? "exit" : "enter"} />
                    <span>{t(focusMode ? "focus.exit" : "focus.enter")}</span>
                </button>
                <details className="desk-menu" ref={menuRef}>
                    <summary aria-label={t("desk.more")} title={t("desk.more")}>•••<span>{t("desk.vote")}</span></summary>
                    <div className="desk-options">
                        <LanguageSwitcher />
                        <GameReport game={game} />
                        <button onClick={() => {
                            menuRef.current.open = false;
                            selectTab("overview");
                            const info = pageRef.current.querySelector(".game-info-details");
                            info.open = true;
                            requestAnimationFrame(() => info.scrollIntoView({ block: "nearest" }));
                        }}>{t("settings.about")}</button>
                        <Link to="/controls" target="_blank" rel="noreferrer">{t("desk.controls")} ↗</Link>
                        <Link to="/rules" target="_blank" rel="noreferrer">{t("desk.rules")} ↗</Link>
                        {currentPlayer && <DrawProposalPanel key={"draw:" + game.id + ":" + currentPlayer.id}
                            gameId={game.id} currentPlayer={currentPlayer} onGameFinished={loadGame} />}
                        {canSurrender && <SurrenderPanel key={game.id} gameId={game.id}
                            onSurrendered={() => navigate(isGuest ? "/" : "/?view=finished", { state: { noticeKey: "game:surrender.completed" } })} />}
                    </div>
                </details>
            </header>
            <div key="stage" className="desk-stage" data-floating={floating} data-pane={pane} data-wide={expanded}>
                {navigation}
                <div className="focus-map-area" hidden={!mapVisible}>
                    {editingDraft && <OrderDraftBar
                        unit={selectedUnit} type={draftOrderType} target={mapTarget}
                        supported={supportedUnit} convoyed={convoyedUnit} coast={coastSelection}
                        saving={mapSaving} onBack={stepBack} onCancel={cancelDraft} />}
                    <GameMap
                        mapKey={game.map_key}
                        mapInfo={game.map_info}
                        focusMode={focusMode}
                        geography={game.geography}
                        locate={locate}
                        toolbarActions={previousOrdersButton}
                        ordersLocked={ordersLocked}
                        showHistoricalOrders={showPreviousOrders}
                        historicalOrders={previousMapOrders}
                        onBuildTypeSelect={handleBuild}
                        onCancelBuild={mapSaving ? undefined : handleCancelOrder}
                        buildableCenters={buildableCenters}
                        phaseType={game.current_phase.phase_type}
                        units={game.units}
                        myUnits={orderableUnits}
                        orders={orders}
                        supplyCenters={game.supply_centers ?? []}
                        selectedUnit={selectedUnit}
                        supportedUnit={supportedUnit}
                        convoyedUnit={convoyedUnit}
                        selectedTarget={mapTarget}
                        targetFeedback={targetFeedback}
                        draftOrderType={draftOrderType}
                        coastSelection={coastSelection}
                        onSelectUnit={selectMapUnit}
                        onOrderTypeSelect={handleMapOrderType}
                        onSupportModeSelect={handleSupportModeSelect}
                        onProvinceClick={handleMapProvinceClick}
                        onCoastSelect={handleCoastSelect}
                    />
                </div>
                <aside key="tools" className="desk-panel" ref={panelRef} hidden={!showPanel} aria-label={t("phase.sidebar")}>
                    {(floating || pane !== "game") && <PanelTools title={title} panelRef={panelRef}
                        floating={floating && !narrowFocus && !expanded} expanded={expanded}
                        onExpand={() => setExpanded(!expanded)} onClose={closePanel} />}
                    <section role="tabpanel" id="game-panel-game" aria-labelledby="game-tab-game" hidden={pane !== "game"}>
                        {!showPreviousOrders && <details className="desk-summary" key={historyKey}
                            onToggle={event => { if (event.currentTarget.open) loadPrevious(false); }}>
                            <summary>{t("history.summary")}</summary>
                            {history?.loading && <p>{t("previousOrders.loading")}</p>}
                            {history?.error && <p role="alert">{formatFeedback(history.error, t)}</p>}
                            {history?.data && (history.data.history_available ? <>
                                <strong>{formatPhaseLabel(history.data.phase, t)}</strong>
                                <PhaseSummary data={history.data} country={currentPlayer?.country} />
                                <button onClick={togglePreviousOrders}>{t("previousOrders.show")}</button>
                            </> : <p>{t("previousOrders.unavailable")}</p>)}
                        </details>}
                        {previousOrdersPanel}
                        {game.current_phase.phase_type === "movement" && !showPreviousOrders && (ordersLoading
                            ? <p>{t("orders:loading")}</p>
                            : <UnitOrders key={game.current_phase.id} units={myUnits} orders={orders}
                                allUnits={game.units} transformUnits={game.map_info?.transform_units}
                                selected={selectedUnit} locked={ordersLocked} saving={mapSaving}
                                compact={narrowFocus} onPick={pickUnit} onCancelOrder={handleCancelOrder} onCollapse={cancelDraft} onType={type => {
                                    handleMapOrderType(type);
                                    if (floating) selectTab("map");
                                }} />)}
                        {isAdjustment && !showPreviousOrders && (
                            <section className="game-card game-special-orders">
                                <h3>{t("dashboard:create.winterAdjustments")}</h3>
                                {ordersLoading && <p>{t("orders:winter.loading")}</p>}
                                {adjustmentStatus && <>
                                    <p>{t("orders:winter.centersAndUnits", { centers: adjustmentStatus.supply_center_count ?? "", units: adjustmentStatus.unit_count ?? "" })}</p>
                                    {adjustmentStatus.delta > 0 && <>
                                        <p>{t("orders:winter.buildCount", { allowed: adjustmentStatus.build_count ?? "", remaining: adjustmentStatus.builds_remaining ?? "" })}</p>
                                        <p>{t("orders:winter.chooseCenter")}</p>
                                        {buildableCenters.map((center) => <button type="button" key={center.code} disabled={ordersLocked || mapSaving} onClick={() => handleMapProvinceClick(center.code)}>{center.name} ({center.code})</button>)}
                                        {buildableCenters.length === 0 && <p>{t("orders:winter.noCenters")}</p>}
                                    </>}
                                    {adjustmentStatus.delta < 0 && <>
                                        <p>{t("orders:winter.disbandCount", { required: adjustmentStatus.disband_count ?? "", remaining: adjustmentStatus.disbands_remaining ?? "" })}</p>
                                        <p>{t("orders:winter.chooseDisbandUnit")}</p>
                                    </>}
                                    {adjustmentStatus.delta === 0 && <p>{t("orders:winter.none")}</p>}
                                </>}
                                <h4>{t("orders:winter.saved")}</h4>
                                <ul>{orders.map((order) => {
                                    const unit = game.units.find((item) => item.id === order.saved_unit_id);
                                    const label = order.order_type === "build"
                                        ? t("orders:notation.build", {
                                            unit: order.unit_type === "army" ? "A" : "F",
                                            origin: order.saved_coast_code
                                                ? `${order.province_code} (${order.saved_coast_code.toUpperCase()})`
                                                : String(order.province_code),
                                        })
                                        : t("orders:notation.disband", {
                                            unit: unit?.unit_type === "army" ? "A" : "F", origin: unit?.province_code ?? "?",
                                        });
                                    return <li key={order.id}>{label}{" "}<button type="button" disabled={ordersLocked || mapSaving} onClick={() => handleCancelOrder(order.id)}>{t("orders:cancel")}</button></li>;
                                })}</ul>
                                <p>{t("orders:winter.changeSaved")}</p>
                            </section>
                        )}

                        {isRetreat && !showPreviousOrders && (
                            <section className="game-card game-special-orders">
                                <h3>{t("orders:retreat.title")}</h3>
                                <p>{t("orders:retreat.help")}</p>
                                {ordersLoading && <p>{t("orders:loading")}</p>}
                                {orderableUnits.length === 0 && <p>{t("orders:retreat.noUnits")}</p>}
                                <ul>
                                    {orderableUnits.map((unit) => {
                                        const order = orders.find((item) => item.saved_unit_id === unit.id);
                                        return (
                                            <li key={unit.id}>
                                                <button type="button" disabled={mapSaving} onClick={() => pickUnit(unit)}>
                                                    {unit.unit_type === "army" ? "A" : "F"} {unit.province_name}
                                                    {unit.coast && ` (${unit.coast.toUpperCase()})`}
                                                </button>
                                                {" — "}{order
                                                    ? order.order_type === "disband"
                                                        ? t("orders:retreat.savedDisband")
                                                        : t("orders:retreat.savedRetreat", {
                                                            province: String(order.target_code),
                                                            coast: order.target_coast ? ` (${order.target_coast.toUpperCase()})` : "",
                                                        })
                                                    : t("orders:retreat.pending")}
                                            </li>
                                        );
                                    })}
                                </ul>
                            </section>
                        )}
                        {game.current_phase?.phase_type === "movement" && (
                            <details className="game-secondary-panel game-manual-orders">
                                <summary>{t("orders:form.manual", { units: myUnits.length })}</summary>
                                <p>{t("orders:form.manualHelp")}</p>

                                {ordersLoading ? (
                                    <p>{t("orders:loading")}</p>
                                ) : (
                                    myUnits.map((unit) => {
                                        const existingOrder = orders.find(
                                            (order) =>
                                                order.saved_unit_id === unit.id
                                        );

                                        return (
                                            <OrderPanel
                                                mapInfo={game.map_info}
                                                ordersLocked={ordersLocked}
                                                key={unit.id}
                                                gameId={gameId}
                                                unit={unit}
                                                allUnits={game.units}
                                                existingOrder={existingOrder}
                                                onOrderSaved={handleOrderSaved}
                                            />
                                        );
                                    })
                                )}
                            </details>
                        )}
                    </section>
                    {chatPanel}
                    <section role="tabpanel" id="game-panel-overview" aria-labelledby="game-tab-overview" hidden={pane !== "overview"}>
                        <section className="game-card game-live-counts">
                            <h3>{t("statistics.current")}</h3>
                            <div className="game-live-counts-scroll" role="region" aria-label={t("statistics.current")} tabIndex={0}>
                                <BoardCountsTable players={game.players}
                                    counts={boardCounts(game.units ?? [], game.supply_centers ?? [])} label={t("statistics.current")} />
                            </div>
                        </section>
                        <div className="game-secondary-panels">
                            <details className="game-secondary-panel game-all-units"><summary>{t("units.all")}</summary>

                            <ul>
                                {game.units.map((unit) => (
                                    <li key={unit.id}>
                                        <strong>
                                            {unit.unit_type === "army"
                                                ? "A"
                                                : "F"}
                                        </strong>
                                        {" "}
                                        {unit.province_name}

                                        {unit.coast &&
                                            ` (${unit.coast.toUpperCase()})`
                                        }

                                        {" — "}
                                        {formatUnitCountryName(unit, t, locale) || t("units.neutral")}

                                        {unit.owner_username && ` - ${unit.owner_username}`}
                                    </li>
                                ))}
                            </ul>



                            </details>
                            <details className="game-secondary-panel game-unit-details">
                                <summary>{t("units.mine", { units: myUnits.length })}</summary>
                                {myUnits.length > 0 ? <ul>
                                    {myUnits.map((unit) => <li key={unit.id}>
                                        <strong>{unit.unit_type === "army" ? "A" : "F"}</strong>{" "}
                                        {unit.province_name}{unit.coast && ` (${unit.coast.toUpperCase()})`}
                                    </li>)}
                                </ul> : <p>{t("units.none")}</p>}
                            </details>
                            {gameInfoPanel}
                        </div>
                        {currentPlayer && <GameTrends key={game.id} game={game} />}
                    </section>
                    <div className="desk-status" hidden={pane !== "game"}>
                        {currentPlayer && <PhaseReadinessPanel
                            key={"ready:" + game.id + ":" + game.current_phase.id + ":" + currentPlayer.id}
                            gameId={game.id} phaseId={game.current_phase.id} orders={orders} compact={narrowFocus}
                            deadline={game.current_phase.deadline} paused={game.current_phase.paused_at}
                            surrenderedCount={game.players.filter((player) => player.surrendered_at).length}
                            onChange={handleReadinessChange} onGameChange={loadGame} />}
                    </div>
                </aside>
                {historyPanel}
                <div className="game-map-feedback focus-status-panel" aria-live="polite" hidden={!mapVisible}>
                    {(mapOrderError || mapOrderMessage || error || message) && <button type="button"
                        aria-label={t("desk.dismiss")} onClick={() => {
                            setMapOrderError("");
                            setMapOrderMessage("");
                            setError("");
                            setMessage("");
                        }}>×</button>}
                    {mapFeedback}{gameNotices}
                </div>
            </div>
        </div>;
    }

    return <div ref={pageRef} className="game-detail-page" tabIndex={-1}>
        <header className="game-header">
            <Link className="game-back-link" to="/">{t("navigation.backToGames")}</Link>
            <div className="game-header-main">
                <h1>{game.name}</h1>
                <LanguageSwitcher />
                <GameReport game={game} />
            </div>
            {hasTabs && navigation}
        </header>
        {hasTabs && <section className="game-tab-panel" role="tabpanel" id="game-panel-game"
            aria-labelledby="game-tab-game" hidden={activeTab !== "game"} tabIndex={0}>
            {(game.status === "finished" || surrendered) && (
                <section className="victory-screen">
                    {surrendered && <section className="game-card"><h2>{t("common:game.status.surrendered")}</h2>
                        <p>{t("surrender.result")}</p></section>}
                    <section className="final-map-section" aria-label={game.status === "finished" ? t("result.finalMap") : t("mapLabel")}>
                        <GameMap mapKey={game.map_key} mapInfo={game.map_info} geography={game.geography} toolbarActions={previousOrdersButton}
                            showHistoricalOrders={showPreviousOrders} historicalOrders={previousMapOrders}
                            phaseType="finished" units={game.units ?? []} supplyCenters={game.supply_centers ?? []} />
                        {previousOrdersPanel}
                    </section>
                    {game.status === "finished" && <>
                        <VictorySummary game={game} />
                        {currentPlayer && <GameTrends key={game.id} game={game} />}
                    </>}
                </section>
            )}
            {activeGameId != null && <p>{t("phase.missing")}</p>}
        </section>}
        {/* Keep the conversation mounted when the last phase resolves. */}
        <div key="stage"><aside key="tools">{hasTabs && chatPanel}</aside></div>
        {hasTabs && historyPanel}
        {gameNotices}
        {hasTabs ? gameInfoPanel : gameInfo}
    </div>;
}

export default GameDetail;
