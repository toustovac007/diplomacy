// Small in-game emblems. Use the country's code on a banner for fictional and historical factions.
const stripes = {
    FRA: ["#173d89", "white", "#e32b3b"], ITA: ["#078354", "white", "#d62b3e"],
    RUS: ["white", "#1650a3", "#df2838"], GER: ["#14151a", "white", "#d12237"],
    GERMANY: ["#151519", "#e11e28", "#ffcb00"], AUS: ["#ce2339", "white", "#ce2339"],
    POLAND: ["white", "#da1641"], UKRAINE: ["#006bc2", "#ffdb28"],
    SPAIN: ["#c7202f", "#ffcd16", "#c7202f"],
};
const aliases = { FRANCE: "FRA", ITALY: "ITA", BRITAIN: "ENG", RUSSIA: "RUS", TURKEY: "TUR" };

export default function CountryFlag({ code, name }) {
    const key = code?.toUpperCase() ?? "";
    const country = aliases[key] ?? key;
    const bands = stripes[country];
    const vertical = country === "FRA" || country === "ITA";
    let art;
    if (bands) {
        art = bands.map((color, i) => <rect key={i} fill={color}
            x={vertical ? i * 36 / bands.length : 0} y={vertical ? 0 : i * 24 / bands.length}
            width="36" height="24" />);
    } else if (country === "ENG") {
        art = <>
            <path stroke="white" strokeWidth="5" d="M0 0l36 24M0 24 36 0" />
            <path stroke="#d11e34" strokeWidth="2" d="M0 0l36 24M0 24 36 0" />
            <path stroke="white" strokeWidth="8" d="M18 0v24M0 12h36" />
            <path stroke="#d11e34" strokeWidth="5" d="M18 0v24M0 12h36" />
        </>;
    } else if (country === "TUR" || country === "USSR") {
        art = <>
            <rect width="36" height="24" fill="#d41325" />
            {country === "TUR" ? <path fill="white" d="M17 5a8 8 0 1 0 0 14 7 7 0 1 1 0-14M22 8l1 3h4l-3 2 1 3-3-2-3 2 1-3-3-2h4Z" />
                : <path fill="#ffda38" d="M9 2l1.5 4H15l-3.7 2.7 1.5 4.3L9 10.3 5.2 13l1.5-4.3L3 6h4.5Z" />}
        </>;
    } else if (country === "NATO") {
        art = <>
            <circle cx="18" cy="12" r="7" stroke="white" fill="none" />
            <path fill="white" d="M18 1l2 9 10 2-10 2-2 9-2-9-10-2 10-2Z" />
        </>;
    } else {
        art = <>
            <path fill="#a63c43" d="M0 0h36L0 24Z" />
            <text x="18" y="16" textAnchor="middle" fill="white" fontSize="11" fontWeight="bold">{key.slice(0, 3)}</text>
        </>;
    }
    return <svg className="hq-flag" viewBox="0 0 36 24" role="img" aria-label={name}>
        <rect width="36" height="24" fill="#133469" />{art}
    </svg>;
}
