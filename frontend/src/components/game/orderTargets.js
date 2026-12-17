// Suggestions only. The server validates the submitted order and resolves convoy routes.
export function orderTargets(geography, type, unit, supported, passenger, units) {
    const board = geography?.provinces;
    if (!board || !unit || !type) return new Set();
    function reachable(piece) {
        const origin = board[piece?.province_code];
        if (!origin) return new Set();
        if (piece.unit_type === "army") return new Set(origin.army);
        return new Set(origin.fleet.filter(([, coast]) => !piece.coast || coast === piece.coast)
            .map(([code]) => code));
    }
    const adjacent = reachable(unit);
    if (type === "move") return adjacent;
    if (type === "retreat") {
        for (const code of geography.blocked?.[unit.id] ?? []) adjacent.delete(code);
        return adjacent;
    }
    const coastalArmy = piece => piece?.unit_type === "army" && board[piece.province_code]?.type === "coastal";
    const coastal = Object.keys(board).filter(code => board[code].type === "coastal");
    if (type === "move-convoy" || type === "convoy-target") {
        const army = type === "move-convoy" ? unit : passenger;
        return new Set(coastalArmy(army) ? coastal.filter(code => code !== army.province_code) : []);
    }
    const active = units.filter(piece => !piece.is_dislodged && piece.id !== unit.id);
    if (type === "convoy-unit") return new Set(active.filter(coastalArmy).map(piece => piece.province_code));
    function supportMoves(piece) {
        const moves = reachable(piece);
        if (coastalArmy(piece)) for (const code of coastal) moves.add(code);
        return [...adjacent].filter(code => code !== piece.province_code && moves.has(code));
    }
    if (type === "support-unit") return new Set(active.filter(piece =>
        adjacent.has(piece.province_code) || supportMoves(piece).length).map(piece => piece.province_code));
    if (type === "support-target" && supported) return new Set(supportMoves(supported));
    return new Set();
}
