import GameMap from "./GameMap";

export default function GameBoard({ mapKey = "standard", ...props }) {
    return <GameMap key={mapKey} mapKey={mapKey} {...props} />;
}
