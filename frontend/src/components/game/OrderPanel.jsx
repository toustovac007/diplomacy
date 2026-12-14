import { formatFeedback, useTranslation } from "../../i18n";
import { useEffect, useState } from "react";

import { submitOrder } from "../../services/orders";
import { formatUnitCountryName } from "./formatCountryName";

function OrderPanel({
    gameId,
    unit,
    allUnits,
    existingOrder,
    onOrderSaved,
    mapInfo,
    ordersLocked = false,
}) {

    const { t, i18n } = useTranslation("orders");
    const locale = i18n.resolvedLanguage;
    const [supportedUnitId, setSupportedUnitId] = useState("");
    const [supportMode, setSupportMode] = useState("hold");
    const [supportTarget, setSupportTarget] = useState("");

    const [viaConvoy, setViaConvoy] = useState(false);
    const [convoyedUnitId, setConvoyedUnitId] = useState("");
    const [convoyTarget, setConvoyTarget] = useState("");

    const [orderType, setOrderType] = useState("hold");
    const [target, setTarget] = useState("");
    const [transformCoast, setTransformCoast] = useState("");
    const transformCoasts = mapInfo?.coasts?.[unit.province] ?? [];
    const variant = Boolean(mapInfo?.key && mapInfo.key !== "standard");
    const targetPlaceholder = variant ? t("form.provinceCode") : "BUR";

    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");



useEffect(() => {
    setTransformCoast(existingOrder?.saved_target_coast ?? "");
    setViaConvoy(existingOrder?.order_type === "move" && existingOrder.via_convoy === true);
    setConvoyedUnitId(existingOrder?.convoyed_unit_id?.toString() ?? "");
    setConvoyTarget(existingOrder?.convoy_target_code ?? "");
    if (!existingOrder) {
        setOrderType("hold");
        setTarget("");

        setSupportedUnitId("");
        setSupportMode("hold");
        setSupportTarget("");

        return;
    }

    setOrderType(existingOrder.order_type);

    if (existingOrder.order_type === "move") {
        setTarget(
            existingOrder.target_code ?? ""
        );
    } else {
        setTarget("");
    }

    if (existingOrder.order_type === "support") {
        setSupportedUnitId(
            existingOrder.supported_unit_id?.toString() ?? ""
        );

        if (existingOrder.support_target_code && existingOrder.support_target_code !== existingOrder.supported_origin) {
            setSupportMode("move");
            setSupportTarget(
                existingOrder.support_target_code
            );
        } else {
            setSupportMode("hold");
            setSupportTarget("");
        }
    } else {
        setSupportedUnitId("");
        setSupportMode("hold");
        setSupportTarget("");
    }
}, [existingOrder, unit.id]);


    const handleSubmit = async (event) => {
        event.preventDefault();
        if (ordersLocked) return;

        setError("");
        setMessage("");

        const data = {
            unit_id: unit.id,
            order_type: orderType,
        };

        if (orderType === "transform") {
            data.transform_to = unit.unit_type === "army" ? "fleet" : "army";
            if (data.transform_to === "fleet" && transformCoasts.length) {
                if (!transformCoast) {setError({ key: "form.chooseFleetCoast" }); return;}
                data.target_coast_code = transformCoast;
            }
        }

        if (orderType === "move") {
            const cleanedTarget = target
                .trim()
                .toUpperCase();

            if (!cleanedTarget) {
                setError(
                    { key: "form.targetCodeRequired" }
                );
                return;
            }

            data.target = cleanedTarget;
            data.via_convoy = unit.unit_type === "army" && viaConvoy;
        }

        if (orderType === "convoy") {
            if (!convoyedUnitId || !convoyTarget.trim()) {
                setError({ key: "form.convoyFieldsRequired" });
                return;
            }
            data.convoyed_unit_id = Number(convoyedUnitId);
            data.convoy_target = convoyTarget.trim().toUpperCase();
        }

        if (orderType === "support") {
            if (!supportedUnitId) {
                setError(
                    { key: "form.supportUnitRequired" }
                );
                return;
            }

            data.supported_unit_id =
                Number(supportedUnitId);

            if (supportMode === "move") {
                const cleanedSupportTarget =
                    supportTarget
                        .trim()
                        .toUpperCase();

                if (!cleanedSupportTarget) {
                    setError(
                        { key: "form.supportTargetRequired" }
                    );
                    return;
                }

                data.support_target =
                    cleanedSupportTarget;
            }
        }




        try {
            setSaving(true);

            const savedOrder = await submitOrder(
                gameId,
                data
            );

            console.log("ULOŽENÝ ORDER:", savedOrder);


            if (onOrderSaved) {
                await onOrderSaved(
                    savedOrder
                );
            }

            setMessage(
                { key: "feedback.saved" }
            );


        } catch (error) {
            console.error("API request failed", error.response?.status);

            const backendData =
                error.response?.data;

            if (backendData) {
                setError(
                    typeof backendData === "string"
                        ? backendData
                        : JSON.stringify(backendData)
                );
            } else {
                setError(
                    { key: "feedback.saveFailed" }
                );
            }

        } finally {
            setSaving(false);
        }
    };


    return (
        <div>
            <h4>
                {unit.unit_type === "army"
                    ? "A"
                    : "F"}{" "}
                {unit.province_name}

                {unit.coast &&
                    `/${unit.coast.toUpperCase()}`
                }
            </h4>

            {ordersLocked && <p>{t("form.locked")}</p>}
            <form onSubmit={handleSubmit}>
                <fieldset disabled={ordersLocked} style={{ border: 0, padding: 0, margin: 0 }}>
                <div>
                    {mapInfo?.transform_units && unit.is_supply_center && unit.province_type === "coastal" && <label>
                        <input type="radio" name={`order-${unit.id}`} value="transform" checked={orderType === "transform"}
                            onChange={() => setOrderType("transform")} />{t("form.transformPrefix")}{unit.unit_type === "army" ? "A → F" : "F → A"}
                    </label>}
                    {orderType === "transform" && unit.unit_type === "army" && transformCoasts.length > 0 && <label>{t("form.fleetCoast")}
                        <select value={transformCoast} onChange={event => setTransformCoast(event.target.value)}>
                            <option value="">{t("form.chooseCoast")}</option>{transformCoasts.map(coast => <option key={coast} value={coast}>{coast.toUpperCase()}</option>)}
                        </select></label>}
                    <label>
                        <input
                            type="radio"
                            name={`order-${unit.id}`}
                            value="hold"
                            checked={orderType === "hold"}
                            onChange={() =>
                                setOrderType("hold")
                            }
                        />

                        HOLD
                    </label>

                    {" "}

                    <label>
                        <input
                            type="radio"
                            name={`order-${unit.id}`}
                            value="move"
                            checked={orderType === "move"}
                            onChange={() =>
                                setOrderType("move")
                            }
                        />

                        MOVE
                    </label>



                    <label>
                        <input
                            type="radio"
                            name={`order-${unit.id}`}
                            value="support"
                            checked={orderType === "support"}
                            onChange={() =>
                                setOrderType("support")
                            }
                        />

                        SUPPORT
                    </label>
                    {unit.unit_type === "fleet" && unit.province_type === "sea" && (
                        <label>
                            <input type="radio" name={`order-${unit.id}`} value="convoy"
                                checked={orderType === "convoy"} onChange={() => setOrderType("convoy")} />
                            CONVOY
                        </label>
                    )}
                </div>


                {orderType === "move" && (
                    <div>
                        {unit.unit_type === "army" && unit.province_type === "coastal" && (
                            <label>
                                <input type="checkbox" checked={viaConvoy}
                                    onChange={(event) => setViaConvoy(event.target.checked)} />
                                {t("form.viaConvoy")}
                            </label>
                        )}
                        <label>
                            {t("form.target")}
                            <input
                                type="text"
                                value={target}
                                maxLength={64}
                                placeholder={targetPlaceholder}
                                onChange={(event) =>
                                    setTarget(
                                        event.target.value
                                    )
                                }
                            />
                        </label>
                    </div>
                )}


                {orderType === "convoy" && (
                    <div>
                        <label>
                            {t("form.convoyedArmy")}
                            <select value={convoyedUnitId} onChange={(event) => setConvoyedUnitId(event.target.value)}>
                                <option value="">{t("form.chooseArmy")}</option>
                                {allUnits.filter((other) => other.unit_type === "army").map((other) => (
                                    <option key={other.id} value={other.id}>
                                        A {other.province_name} — {formatUnitCountryName(other, t, locale)}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label>
                            {t("form.coastalTarget")}
                            <input type="text" value={convoyTarget} maxLength={64} placeholder={variant ? targetPlaceholder : "BEL"}
                                onChange={(event) => setConvoyTarget(event.target.value)} />
                        </label>
                    </div>
                )}

                {orderType === "support" && (
                    <div>
                        <div>
                            <label>
                                {t("form.supportedUnit")}
                                <select
                                    value={supportedUnitId}
                                    onChange={(event) =>
                                        setSupportedUnitId(
                                            event.target.value
                                        )
                                    }
                                >
                                    <option value="">
                                        {t("form.chooseUnit")}
                                    </option>

                                    {allUnits
                                        .filter(
                                            (otherUnit) =>
                                                otherUnit.id !== unit.id
                                        )
                                        .map((otherUnit) => (
                                            <option
                                                key={otherUnit.id}
                                                value={otherUnit.id}
                                            >
                                                {otherUnit.unit_type === "army"
                                                    ? "A"
                                                    : "F"}{" "}
                                                {otherUnit.province_name}
                                                {" — "}
                                                {formatUnitCountryName(otherUnit, t, locale)}
                                            </option>
                                        ))}
                                </select>
                            </label>
                        </div>

                        <div>
                            <label>
                                <input
                                    type="radio"
                                    checked={supportMode === "hold"}
                                    onChange={() =>
                                        setSupportMode("hold")
                                    }
                                />

                                {t("form.supportHold")}
                            </label>

                            {" "}

                            <label>
                                <input
                                    type="radio"
                                    checked={supportMode === "move"}
                                    onChange={() =>
                                        setSupportMode("move")
                                    }
                                />

                                {t("form.supportMove")}
                            </label>
                        </div>

                        {supportMode === "move" && (
                            <div>
                                <label>
                                    {t("form.target")}
                                    <input
                                        type="text"
                                        maxLength={64}
                                        value={supportTarget}
                                        placeholder={targetPlaceholder}
                                        onChange={(event) =>
                                            setSupportTarget(
                                                event.target.value
                                            )
                                        }
                                    />
                                </label>
                            </div>
                        )}
                    </div>
                )}





                <button
                    type="submit"
                    disabled={saving}
                >
                    {saving
                        ? t("form.saving")
                        : t("form.save")}
                </button>
            </fieldset>
            </form>

            {error && (
                <p>{formatFeedback(error, t)}</p>
            )}

            {message && (
                <p>{formatFeedback(message, t)}</p>
            )}

            {existingOrder && (
                <p>
                    {t("form.savedOrder")}
                    <strong>
                        {existingOrder.order_type.toUpperCase()}
                    </strong>

                    {existingOrder.order_type === "move" && existingOrder.via_convoy && " VIA CONVOY"}
                    {existingOrder.order_type === "convoy" &&
                        ` A ${existingOrder.convoyed_origin} → ${existingOrder.convoy_target_code}`}
                    {existingOrder.target_code &&
                        ` → ${existingOrder.target_code}`
                    }
                </p>
            )}

            <hr />
        </div>
    );
}


export default OrderPanel;
