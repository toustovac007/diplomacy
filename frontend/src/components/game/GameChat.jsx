import { ChatMap, ChatText } from "./ChatMap";
import { PlayerFlag } from "./GameFacts";
import { formatFeedback, useTranslation } from "../../i18n";
import { Fragment, useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createConversation, getConversations, getMessages, markConversationRead, sendMessage } from "../../services/chat";
import { COUNTRY_COLORS } from "./countryColors";
import { chatError, conversationName, mergeMessages, nextCursor } from "./chatUtils";
import formatCountryName from "./formatCountryName";
import { phaseLabelParts } from "./formatPhaseLabel";

function ChatThread({ game, gameId, conversation, currentPlayer, active, onRead, visible }) {
    const { t, i18n } = useTranslation("game");
    const locale = i18n.resolvedLanguage;
    const [messages, setMessages] = useState([]);
    const [cursor, setCursor] = useState(null);
    const [loading, setLoading] = useState(true);
    const [loadingOlder, setLoadingOlder] = useState(false);
    const [error, setError] = useState("");
    const [plan, setPlan] = useState(null);
    const [text, setText] = useState("");
    const [sending, setSending] = useState(false);
    const [failedMessages, setFailedMessages] = useState([]);
    const composer = useRef(null);
    const history = useRef([]);
    const scrollBox = useRef(null);
    const scrollPlan = useRef(null);
    const loadRef = useRef(null);
    const sendBusy = useRef(false);
    const alive = useRef(false);
    const conversationId = conversation.id;
    const isPanelVisible = useEffectEvent(() => visible);

    useLayoutEffect(() => {
        const box = scrollBox.current;
        const plan = scrollPlan.current;
        if (box && plan) {
            box.scrollTop = plan === "bottom" ? box.scrollHeight : plan.top + box.scrollHeight - plan.height;
            scrollPlan.current = null;
        }
    }, [messages]);

    useEffect(() => {
        alive.current = true;
        let disposed = false;
        let busy = false;
        let olderCursor = null;
        let lastFetchedId = null;
        const controller = new AbortController();
        const load = async (older = false) => {
            if (busy || disposed || document.visibilityState === "hidden" || (older && !olderCursor)) return;
            busy = true;
            if (older) setLoadingOlder(true);
            try {
                let page = await getMessages(gameId, conversationId, older ? olderCursor : null, controller.signal);
                let incoming = page.results;
                // Catch up to the known history even if more than one page arrived
                // between polls. Initial opening still fetches just 50 messages.
                const known = new Set(history.current.map((message) => message.id));
                while (!older && lastFetchedId !== null && page.next && page.results.every((message) => message.id > lastFetchedId)) {
                    page = await getMessages(gameId, conversationId, nextCursor(page), controller.signal);
                    incoming = [...incoming, ...page.results];
                }
                if (disposed) return;
                if (older || lastFetchedId === null) {
                    olderCursor = nextCursor(page);
                    setCursor(olderCursor);
                }
                if (!older) lastFetchedId = incoming[0]?.id ?? 0;
                const box = scrollBox.current;
                const hasNew = incoming.some((message) => !known.has(message.id));
                if (hasNew) {
                    if (older && box) scrollPlan.current = { top: box.scrollTop, height: box.scrollHeight };
                    else if (!known.size || (box && box.scrollHeight - box.scrollTop - box.clientHeight < 60)) scrollPlan.current = "bottom";
                    history.current = mergeMessages(history.current, incoming);
                    setMessages(history.current);
                }
                setError("");
                setLoading(false);
                if (!older && document.visibilityState === "visible" && isPanelVisible()) {
                    await markConversationRead(gameId, conversationId, controller.signal);
                    if (!disposed) onRead(conversationId);
                }
            } catch (err) {
                if (!disposed) setError(chatError(err));
            } finally {
                busy = false;
                if (!disposed) { setLoading(false); setLoadingOlder(false); }
            }
        };
        loadRef.current = load;
        void load();
        const timer = setInterval(() => { void load(); }, 5000);
        const visible = () => { if (document.visibilityState === "visible") void load(); };
        document.addEventListener("visibilitychange", visible);
        return () => {
            disposed = true;
            alive.current = false;
            controller.abort();
            clearInterval(timer);
            document.removeEventListener("visibilitychange", visible);
            loadRef.current = null;
        };
    }, [gameId, conversationId, onRead]);

    useEffect(() => {
        if (visible) void loadRef.current?.();
    }, [visible]);

    const submit = async (event) => {
        event.preventDefault();
        if (!active || sendBusy.current || !text.trim() || text.length > 4000) return;
        const submitted = text;
        sendBusy.current = true;
        setSending(true);
        setText("");
        composer.current?.focus();
        try {
            const message = await sendMessage(gameId, conversationId, submitted);
            if (!alive.current) return;
            scrollPlan.current = "bottom";
            history.current = mergeMessages(history.current, [message]);
            setMessages(history.current);
            void loadRef.current?.();
        } catch (err) {
            if (alive.current) setFailedMessages((previous) => [...previous, { text: submitted, error: chatError(err) }]);
        } finally {
            sendBusy.current = false;
            if (alive.current) setSending(false);
        }
    };

    return <section className="chat-thread" aria-label={t("chat.thread")}>
        <h3>{conversationName(conversation, currentPlayer.id, t, locale)}</h3>
        <p className="chat-participants">{conversation.participants.map((p) => {
            const name = formatCountryName(p.country, p.country_name, t, locale) || t("dashboard:ranking.player");
            return `${name} — ${p.username}`;
        }).join(", ")}</p>
        {error && <p role="alert">{formatFeedback(error, t)}</p>}
        <div className="chat-history" ref={scrollBox} aria-label={t("chat.history")} tabIndex={0}>
            {cursor && <button type="button" disabled={loadingOlder} onClick={() => loadRef.current?.(true)}>
                {loadingOlder ? t("chat.loadingOlder") : t("chat.loadOlder")}
            </button>}
            {loading ? <p>{t("chat.loadingMessages")}</p> : !messages.length && <p>{t("chat.noMessages")}</p>}
            {messages.map((message, index) => <Fragment key={message.id}>
                {(index === 0 || messages[index - 1].phase?.id !== message.phase?.id) && <p className="chat-phase">
                    {message.phase ? t("chat.phase", phaseLabelParts(message.phase, t)) : t("chat.withoutPhase")}
                </p>}
                <article className={`chat-message ${message.sender === currentPlayer.id ? "chat-own" : ""}`}
                    style={{ "--chat-country": COUNTRY_COLORS[message.sender_country] || "var(--border)" }}>
                    <strong>{formatCountryName(message.sender_country, message.sender_country_name, t, locale) || t("dashboard:ranking.player")} — {message.sender_username}</strong>
                    <p className="chat-text"><ChatText text={message.text} provinces={game.geography?.provinces} onView={setPlan} /></p>
                    <time dateTime={message.created_at}>{new Date(message.created_at).toLocaleString(locale)}</time>
                </article>
            </Fragment>)}
        </div>
        {plan && visible && <ChatMap game={game} plan={plan} onClose={() => setPlan(null)}
            remaining={4000 - text.length - (text && !/\s$/.test(text) ? 1 : 0)}
            onInsert={token => {
                setText(text + (text && !/\s$/.test(text) ? " " : "") + token);
                setPlan(null);
                composer.current?.focus();
            }} />}
        {active ? <form onSubmit={submit} className="chat-compose">
            <label htmlFor={`chat-text-${conversationId}`}>{t("chat.message")}</label>
            {game.geography?.provinces && <button className="chat-draw" type="button" disabled={loading}
                onClick={() => setPlan({ editing: true, arrows: [], point: "" })}>{t("chat.draw")}</button>}
            <textarea id={`chat-text-${conversationId}`} ref={composer} value={text} disabled={loading} rows={3}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
                }} />
            <span>{t("chat.composeHelp", { length: text.length ?? "" })}</span>
            <button type="submit" disabled={loading || sending || !text.trim() || text.length > 4000}>{sending ? t("chat.sending") : t("chat.send")}</button>
            {failedMessages.map((message, index) => <div key={index} className="chat-send-error">
                <p role="alert">{formatFeedback(message.error, t)}</p>
                <p className="chat-text">{message.text}</p>
                <button type="button" disabled={Boolean(text)} onClick={() => {
                    setText(message.text);
                    setFailedMessages((previous) => previous.filter((item) => item !== message));
                    composer.current?.focus();
                }}>{t("chat.restoreMessage")}</button>
            </div>)}
        </form> : <p>{t("chat.readOnly")}</p>}
    </section>;
}

export default function GameChat({ game, currentPlayer, visible = true, onUnreadCountChange }) {
    const { t, i18n } = useTranslation("game");
    const locale = i18n.resolvedLanguage;
    const [conversations, setConversations] = useState([]);
    const [selected, setSelected] = useState(null);
    const [creating, setCreating] = useState(false);
    const [participants, setParticipants] = useState([]);
    const [title, setTitle] = useState("");
    const [busy, setBusy] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const unreadCount = conversations.reduce((total, item) => total + (item.unread_count ?? 0), 0);
    useEffect(() => { onUnreadCountChange?.(unreadCount); }, [unreadCount, onUnreadCountChange]);
    useEffect(() => {
        if (!unreadCount) return;
        const original = document.title;
        const title = "(" + unreadCount + ") " + original;
        document.title = title;
        return () => { if (document.title === title) document.title = original; };
    }, [unreadCount]);
    const active = game.status === "active";
    const gameId = game.id;
    const listVersion = useRef(0);
    const pinKey = `diplomacie:pins:${gameId}:${currentPlayer.id}`;
    const [pins, setPins] = useState(() => {
        try {
            const ids = JSON.parse(window.localStorage.getItem(pinKey));
            return Array.isArray(ids) ? ids : [];
        } catch { return []; }
    });
    function togglePin(id) {
        const next = pins.includes(id) ? pins.filter(item => item !== id) : [...pins, id];
        setPins(next);
        try { window.localStorage.setItem(pinKey, JSON.stringify(next)); }
        catch { /* Session-only when browser storage is disabled. */ }
    }
    const [unreadOnly, setUnreadOnly] = useState(false);
    const sorted = [...conversations].filter(item => !unreadOnly || item.unread_count || item.id === selected).sort((a,b) => Number(pins.includes(b.id)) - Number(pins.includes(a.id)));

    useEffect(() => {
        let disposed = false;
        let pending = false;
        const controller = new AbortController();
        const load = async () => {
            if (pending || document.visibilityState === "hidden") return;
            pending = true;
            const version = listVersion.current;
            try {
                const data = await getConversations(gameId, controller.signal);
                if (!disposed && version === listVersion.current) { setConversations(data); setError(""); }
            } catch (err) {
                if (!disposed) setError(chatError(err));
            } finally {
                pending = false;
                if (!disposed) setLoading(false);
            }
        };
        void load();
        const timer = setInterval(() => { void load(); }, 10000);
        const visible = () => { if (document.visibilityState === "visible") void load(); };
        document.addEventListener("visibilitychange", visible);
        return () => { disposed = true; controller.abort(); clearInterval(timer); document.removeEventListener("visibilitychange", visible); };
    }, [gameId]);

    const onRead = useCallback((id) => {
        listVersion.current += 1;
        setConversations((items) => items.map((item) => item.id === id ? { ...item, unread_count: 0 } : item));
    }, []);

    const create = async (event) => {
        event.preventDefault();
        if (busy || !participants.length || !active) return;
        setBusy(true);
        setError("");
        try {
            const conversation = await createConversation(gameId, {
                conversation_type: participants.length === 1 ? "direct" : "group",
                participant_ids: participants, title: participants.length > 1 ? title : "",
            });
            listVersion.current += 1;
            setConversations((items) => [conversation, ...items.filter((item) => item.id !== conversation.id)]);
            setSelected(conversation.id);
            setCreating(false); setParticipants([]); setTitle("");
        } catch (err) { setError(chatError(err)); }
        finally { setBusy(false); }
    };
    const selectedConversation = conversations.find((item) => item.id === selected);

    return <section className="game-chat" aria-label={t("chat.label")}>
        <h2>{t("chat.title")}</h2>
        <div className="chat-unread-tools">
        <span role="status">{t("chat.unreadMessages", { unreadCount })}</span>
        <label><input type="checkbox" checked={unreadOnly} onChange={event => setUnreadOnly(event.target.checked)} />
            {t("onlyUnread")}
        </label>
        {sorted.some(item => item.unread_count && item.id !== selected) && <button type="button" onClick={() => {
            const next = sorted.find(item => item.unread_count && item.id !== selected);
            if (next) { setSelected(next.id); setCreating(false); }
        }}>{t("nextUnread")}</button>}
        </div>
        {error && <p role="alert">{formatFeedback(error, t)}</p>}
        <div className="chat-layout">
            <aside className="chat-sidebar" aria-label={t("chat.conversations")}>
                {active && <button type="button" onClick={() => setCreating(!creating)}>{t("chat.new")}</button>}
                {active && creating && <form onSubmit={create} className="chat-create">
                    <fieldset disabled={busy}><legend>{t("chat.choosePlayers")}</legend>
                        {game.players.filter((player) => player.id !== currentPlayer.id && !player.surrendered_at).map((player) => <label key={player.id}>
                            <input type="checkbox" checked={participants.includes(player.id)} onChange={(event) =>
                                setParticipants(event.target.checked ? [...participants, player.id] : participants.filter((id) => id !== player.id))} />
                            {formatCountryName(player.country, player.country_name, t, locale)} — {player.username}
                        </label>)}
                        {participants.length > 1 && <label>{t("chat.groupName")}
                            <input value={title} maxLength={100} onChange={(event) => setTitle(event.target.value)} />
                        </label>}
                        <button type="submit" disabled={!participants.length || busy}>{busy ? t("chat.opening") : t("chat.open")}</button>
                    </fieldset>
                </form>}
                {loading && <p>{t("chat.loadingConversations")}</p>}
                {!loading && !conversations.length && <p>{t("chat.noConversations")}</p>}
                <ul>{sorted.map((conversation) => <li key={conversation.id} className={conversation.unread_count ? "has-unread" : ""}>
                    <button type="button" aria-pressed={selected === conversation.id} onClick={() => setSelected(conversation.id)}>
                        {conversation.participants.filter(p => p.id !== currentPlayer.id).slice(0, 3)
                            .map(p => <PlayerFlag key={p.id} player={p} />)}
                        <strong>{conversationName(conversation, currentPlayer.id, t, locale)}</strong>
                        {conversation.unread_count > 0 && <span className="chat-unread">{t("chat.unread", { unreadCount: conversation.unread_count ?? "" })}</span>}
                        {conversation.last_message && <span className="chat-preview">{conversation.last_message.text}</span>}
                    </button>
                    <button className="chat-pin" type="button" aria-pressed={pins.includes(conversation.id)}
                        title={t(pins.includes(conversation.id) ? "chat.unpin" : "chat.pin")}
                        aria-label={t(pins.includes(conversation.id) ? "chat.unpin" : "chat.pin") + " · " + conversationName(conversation, currentPlayer.id, t, locale)}
                        onClick={() => togglePin(conversation.id)}>{pins.includes(conversation.id) ? "★" : "☆"}</button>
                </li>)}</ul>
            </aside>
            {selectedConversation ? <ChatThread game={game} key={selectedConversation.id} gameId={gameId} conversation={selectedConversation}
                currentPlayer={currentPlayer} active={active} onRead={onRead} visible={visible} /> : <p>{t("chat.chooseConversation")}
                {!active && <>{" "}{t("chat.readOnly")}</>}</p>}
        </div>
    </section>;
}
