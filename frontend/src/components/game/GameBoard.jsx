import GameMap from "./GameMap";
import VariantMap from "./VariantMap";

export default function GameBoard({ mapKey = "standard", mapInfo, ...props }) {
    return mapKey === "standard" ? <GameMap {...props} /> : <VariantMap key={mapKey} mapKey={mapKey} mapInfo={mapInfo} {...props} />;
}
