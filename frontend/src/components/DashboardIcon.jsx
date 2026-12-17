const paths = {
    feedback: "M3 4h18v13H10l-6 4v-4H3Z M7 9h10 M7 13h6",
    moderation: "M12 2 3 6v5q0 7 9 11 9-4 9-11V6Z M8 12l3 3 5-6",
    bug: "M7 9q0-5 5-5t5 5v6a5 5 0 0 1-10 0Z M7 10h10 M12 10v10 M9 5 7 2 M15 5l2-3 M7 10 3 7 M7 14H2 M7 17l-4 3 M17 10l4-3 M17 14h5 M17 17l4 3",
    idea: "M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9Z M9 20h6 M11 23h2",
    games: "M8 5V3h13v13h-2 M3 8h13v13H3Z",
    public: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M2 12h20 M12 2c-6 5-6 15 0 20 6-5 6-15 0-20Z",
    ranking: "M6 3h12v5a6 6 0 0 1-12 0Z M6 5H2q0 7 6 7 M18 5h4q0 7-6 7 M12 14v5 M8 21h8 M10 19h4",
    controls: "M3 5h18 M3 12h18 M3 19h18 M8 3v4 M16 10v4 M10 17v4",
    rules: "M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15",
    crown: "M4 17 2 5l6 6 4-9 4 9 6-6-2 12Z M5 21h14",
    expand: "m5 6 6 6-6 6 M13 6l6 6-6 6",
    menu: "M3 5h18M3 12h18M3 19h18",
    key: "M21 8a5 5 0 1 1-10 0 5 5 0 0 1 10 0 M12 12 3 21v-4h3v-3h3l2-2",
    plus: "M12 4v16 M4 12h16",
    down: "m6 9 6 6 6-6",
    right: "m9 6 6 6-6 6",
    arrow: "M3 12h18m-7-7 7 7-7 7",
    close: "M5 5l14 14M19 5 5 19",
    pending: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M12 6v6l4 2",
    done: "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M7 12l3 3 7-7",
};

export default function DashboardIcon({ name, size = 21 }) {
    return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8">
        <path d={paths[name]} />
    </svg>;
}
