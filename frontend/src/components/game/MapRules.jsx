export default function MapRules({ map }) {
    if (!map) return null;
    return <details className="map-rules">
        <summary>Pravidla mapy {map.name}</summary>
        <p>Sólo vítězství: {map.solo_centers} zásobovacích center. Začíná se rokem {map.initial_year}.</p>
        <p>{map.build_anywhere ? "Stavět lze v libovolném volném vlastním zásobovacím centru."
            : "Stavět lze pouze ve volných vlastních domovských zásobovacích centrech."}</p>
        <p>Po vzdání hry přejdou jednotky a zásobovací centra hráče pod neutrální správu. Neutrální armády a flotily vždy drží pozici. Při vytlačení se automaticky rozpustí.</p>
        {map.neutral_armies && <p>V zimě se v prázdných původních neutrálních centrech bez vlastníka obnovují neutrální armády.</p>}
        {map.transform_units && <p>Armádu a flotilu lze přeměnit v pobřežním zásobovacím centru. Přeměnu zablokuje i neúspěšný útok během stejného tahu.</p>}
        {map.key !== "standard" && <p><a href={`/maps/variants/${encodeURIComponent(map.key)}-rules.html`} target="_blank" rel="noreferrer">Úplná původní pravidla mapy (anglicky)</a></p>}
    </details>;
}
