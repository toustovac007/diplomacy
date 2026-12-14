export default function boardCounts(units = [], supplyCenters = []) {
    const counts = Object.create(null);
    const add = (country, metric) => {
        if (!country) return;
        counts[country] ??= { units: 0, centers: 0 };
        counts[country][metric] += 1;
    };
    for (const unit of units) add(unit.country, "units");
    for (const center of supplyCenters) add(center.owner_country, "centers");
    return counts;
}

export function boardStandings(players, counts) {
    return players.map((player) => ({
        ...player,
        centers: counts[player.country]?.centers ?? 0,
        units: counts[player.country]?.units ?? 0,
    })).sort((a, b) => b.centers - a.centers || a.id - b.id);
}
