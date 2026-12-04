const visitKey = (username) => `diplomacy:game-visits:${username}`;

export function readGameVisits(username) {
    try {
        return JSON.parse(window.localStorage.getItem(visitKey(username))) ?? {};
    } catch {
        return {};
    }
}

export function recordGameVisit(username, gameId) {
    try {
        const visits = readGameVisits(username);
        window.localStorage.setItem(visitKey(username), JSON.stringify({ ...visits, [gameId]: Date.now() }));
    } catch {
        // Order priority still works when browser storage is disabled.
    }
}

function occupancy(game) {
    return game.max_players > 0 ? (game.players?.length ?? 0) / game.max_players : 0;
}

export const compareLobbyOccupancy = (a, b) => occupancy(b) - occupancy(a);

function actionPriority(game) {
    if (game.pending_action === "build") return 1;
    return game.pending_action ? 2 : 0;
}

function deadline(game) {
    const time = Date.parse(game.current_phase?.deadline);
    return Number.isFinite(time) ? time : Number.MAX_SAFE_INTEGER;
}

export function compareActiveGames(a, b, visits) {
    const priority = actionPriority(a);
    const difference = actionPriority(b) - priority;
    if (difference) return difference;

    // Inside the same deadline hour, show the games last visited longest ago first.
    const byVisit = (Number(visits[a.id]) || 0) - (Number(visits[b.id]) || 0);
    if (!priority) return byVisit;
    const hour = 3600000;
    return Math.floor(deadline(a) / hour) - Math.floor(deadline(b) / hour)
        || byVisit || deadline(a) - deadline(b);
}
