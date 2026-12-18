export const phaseColors = { movement: "#111827", retreat: "#b45309", adjustment: "#7e22ce" };

export default function historicalOrderLabel(order, t) {
    const unit = order.unit_type === "army" ? "A" : "F";
    const origin = `${order.origin ?? "?"}${order.origin_coast_code ? `/${order.origin_coast_code}` : ""}`;
    const target = `${order.target_code ?? "?"}${order.saved_target_coast ? `/${order.saved_target_coast}` : ""}`;
    if (order.order_type === "build" || order.order_type === "disband") {
        return t(`orders:notation.${order.order_type}`, { unit, origin });
    }
    const prefix = `${unit} ${origin}`;
    if (order.order_type === "support") {
        const action = order.supported_origin === order.support_target_code
            ? t("orders:notation.supportHold") : t("orders:notation.supportMove", { target: String(order.support_target_code) });
        return t("orders:notation.support", {
            unit: prefix,
            supportedUnit: order.supported_unit_type === "army" ? "A" : "F",
            origin: String(order.supported_origin),
            action,
        });
    }
    if (order.order_type === "convoy") return t("orders:notation.convoy", {
        unit: prefix, origin: String(order.convoyed_origin), target: String(order.convoy_target_code),
    });
    if (order.order_type === "hold") return t("orders:notation.hold", { unit: prefix });
    if (order.order_type === "transform") return t("orders:notation.transform", {
        unit: prefix, result: order.transform_to === "army" ? "A" : "F",
    });
    const key = order.order_type === "retreat" ? "retreat" : order.via_convoy ? "viaConvoy" : "move";
    return t(`orders:notation.${key}`, { unit: prefix, target });
}

export function historicalOrderReason(order, t) {
    if (order.result_reason === "gunboat_signal") return t("orders:signal");
    if (order.result !== "failed" || !order.result_reason) return "";
    return t(`orders:resultReasons.${order.result_reason}`, { defaultValue: order.result_reason });
}
