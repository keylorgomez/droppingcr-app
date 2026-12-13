import { getDefaultCarrier, calculateShipping, type Carrier, type DeliveryKind } from "../config/shipping";

export interface ShippingChoice {
  province: string;
  canton:   string;
  district: string;
  carrier:  Carrier | null;
}

export const EMPTY_SHIPPING: ShippingChoice = { province: "", canton: "", district: "", carrier: null };

export const CARRIER_LABEL: Record<Carrier, string> = { mensajero: "Mensajero", correos: "Correos de CR" };

/** Costo del envío elegido, o null si la dirección todavía está incompleta. */
export function shippingQuote(
  choice: ShippingChoice,
  correosOnly = false,
): { cost: number; label: string; kind: DeliveryKind } | null {
  if (!choice.canton || !choice.district) return null;
  if (choice.canton === "Grecia") return { cost: 0, label: "Entrega personal en Grecia", kind: "personal" };
  // Con tenis en el pedido se ignora un "mensajero" elegido antes.
  const carrier = correosOnly ? "correos" : choice.carrier ?? getDefaultCarrier(choice.canton, choice.district);
  const { cost } = calculateShipping(choice.canton, carrier);
  return { cost, label: CARRIER_LABEL[carrier], kind: carrier };
}

