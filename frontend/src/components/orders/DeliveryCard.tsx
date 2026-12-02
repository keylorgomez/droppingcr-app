import { useState } from "react";
import { MapPin, Pencil, Loader2 } from "lucide-react";
import CopyButton from "../ui/CopyButton";
import WhatsAppIcon from "../ui/WhatsAppIcon";
import { useToast } from "../ui/Toast";
import { shippingLabel } from "./UserOrderCard";
import { CR_PROVINCES, getCantons, getDistricts } from "../../config/crLocations";
import { cleanPhoneInput, displayPhone, formatPhone } from "../../lib/formatters";
import { phoneForCopy } from "../../lib/clipboard";
import type { DeliveryContactPatch } from "../../services/ordersService";

export interface DeliveryContact extends DeliveryContactPatch {
  shipping_method: string;
}

const fieldCls =
  "w-full h-10 rounded-btn border border-ink-200 bg-white px-3 text-[13px] text-ink-900 " +
  "outline-none focus:border-ink-900 disabled:bg-ink-50 disabled:text-ink-300";

/** Dirección en el orden en que la pide Correos y la lee un mensajero. */
function addressLines(contact: DeliveryContactPatch): string[] {
  const place = [contact.district, contact.canton, contact.province].filter(Boolean).join(", ");
  return [contact.address_detail?.trim() ?? "", place].filter(Boolean);
}

function textForCopy(contact: DeliveryContactPatch): string {
  return [
    contact.guest_name?.trim() ?? "",
    contact.guest_phone ? `Tel. ${phoneForCopy(contact.guest_phone)}` : "",
    ...addressLines(contact),
  ].filter(Boolean).join("\n");
}

/**
 * Cliente y dirección de un pedido o venta, con copiar y corregir en el lugar.
 * Antes la dirección ni se veía en el detalle y, si el cliente la cambiaba por
 * chat, no había cómo arreglarla: la guía salía con la vieja.
 */
export default function DeliveryCard({
  contact, onSave, locked = false, onSaved,
}: {
  contact: DeliveryContact;
  onSave: (patch: DeliveryContactPatch) => Promise<void>;
  /** Cancelada: se puede copiar pero no editar. */
  locked?: boolean;
  /** Avisa al modal los datos nuevos (la guía se imprime con estos). */
  onSaved?: (patch: DeliveryContactPatch) => void;
}) {
  const { showToast } = useToast();
  const [current, setCurrent] = useState<DeliveryContactPatch>(contact);
  const [editing, setEditing] = useState(false);
  const [saving,  setSaving]  = useState(false);
  const [draft,   setDraft]   = useState<DeliveryContactPatch>(contact);

  const isPersonal = contact.shipping_method === "personal_grecia";
  const lines      = addressLines(current);
  const waNumber   = formatPhone(current.guest_phone);

  function startEdit() {
    setDraft({ ...current, guest_phone: current.guest_phone ? cleanPhoneInput(current.guest_phone) : null });
    setEditing(true);
  }

  async function save() {
    const phone = draft.guest_phone ? cleanPhoneInput(draft.guest_phone) : "";
    if (phone && phone.length !== 8) {
      showToast("El WhatsApp debe tener 8 dígitos", "error");
      return;
    }
    const patch: DeliveryContactPatch = {
      guest_name:     draft.guest_name?.trim() || null,
      guest_phone:    phone || null,
      province:       draft.province || null,
      canton:         draft.canton || null,
      district:       draft.district || null,
      address_detail: draft.address_detail?.trim() || null,
    };
    setSaving(true);
    try {
      await onSave(patch);
      setCurrent(patch);
      onSaved?.(patch);
      setEditing(false);
      showToast("Datos de entrega actualizados", "success");
    } catch (err) {
      showToast((err as Error).message, "error");
    } finally {
      setSaving(false);
    }
  }

  const cantons   = draft.province ? getCantons(draft.province) : [];
  const districts = draft.province && draft.canton ? getDistricts(draft.province, draft.canton) : [];

  return (
    <div className="rounded-card border border-ink-200 px-4 py-3">
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="text-xs font-medium text-ink-500 uppercase tracking-wider">
          Entrega · {shippingLabel(contact.shipping_method)}
        </p>
        {!locked && !editing && (
          <button
            type="button"
            onClick={startEdit}
            className="flex items-center gap-1 text-[12px] text-ink-600 hover:text-ink-900 px-2 h-7 rounded-btn hover:bg-ink-50"
          >
            <Pencil size={12} strokeWidth={2} />
            Editar
          </button>
        )}
      </div>

      {!editing ? (
        <div className="flex flex-col gap-1.5">
          <p className="text-[13.5px] font-medium text-ink-900">{current.guest_name ?? "Cliente sin nombre"}</p>

          {current.guest_phone ? (
            <div className="flex items-center gap-1">
              <span className="text-[13px] text-ink-700 tnum">{displayPhone(current.guest_phone)}</span>
              <CopyButton text={phoneForCopy(current.guest_phone)} label="Copiar teléfono" toastText="Teléfono copiado" />
              {waNumber && (
                <a
                  href={`https://wa.me/${waNumber}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Abrir chat de WhatsApp"
                  title="Abrir chat de WhatsApp"
                  className="inline-flex items-center justify-center w-7 h-7 rounded-btn text-ink-400 hover:text-ink-900 hover:bg-ink-100"
                >
                  <WhatsAppIcon size={14} />
                </a>
              )}
            </div>
          ) : (
            <p className="text-[12.5px] text-ink-400">Sin teléfono</p>
          )}

          {lines.length > 0 ? (
            <div className="flex items-start gap-1.5 mt-1">
              <MapPin size={14} strokeWidth={1.8} className="text-ink-400 mt-0.5 shrink-0" />
              <p className="flex-1 text-[13px] text-ink-700 leading-snug whitespace-pre-line">{lines.join("\n")}</p>
              <CopyButton text={textForCopy(current)} label="Copiar datos de entrega" toastText="Datos de entrega copiados" />
            </div>
          ) : !isPersonal ? (
            <button
              type="button"
              onClick={startEdit}
              disabled={locked}
              className="self-start text-[12.5px] text-ink-900 underline underline-offset-2 mt-1 disabled:no-underline disabled:text-ink-400"
            >
              Falta la dirección: agregarla
            </button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-2">
            <input
              aria-label="Nombre"
              placeholder="Nombre"
              value={draft.guest_name ?? ""}
              onChange={(e) => setDraft({ ...draft, guest_name: e.target.value })}
              className={fieldCls}
            />
            <input
              aria-label="WhatsApp"
              placeholder="WhatsApp (8 dígitos)"
              inputMode="numeric"
              value={draft.guest_phone ?? ""}
              onChange={(e) => setDraft({ ...draft, guest_phone: cleanPhoneInput(e.target.value) })}
              className={`${fieldCls} tnum`}
            />
          </div>
          <select
            aria-label="Provincia"
            value={draft.province ?? ""}
            onChange={(e) => setDraft({ ...draft, province: e.target.value, canton: null, district: null })}
            className={`${fieldCls} select-ink`}
          >
            <option value="">Provincia</option>
            {CR_PROVINCES.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Cantón"
              value={draft.canton ?? ""}
              disabled={!draft.province}
              onChange={(e) => setDraft({ ...draft, canton: e.target.value, district: null })}
              className={`${fieldCls} select-ink`}
            >
              <option value="">Cantón</option>
              {cantons.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select
              aria-label="Distrito"
              value={draft.district ?? ""}
              disabled={!draft.canton}
              onChange={(e) => setDraft({ ...draft, district: e.target.value })}
              className={`${fieldCls} select-ink`}
            >
              <option value="">Distrito</option>
              {districts.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <textarea
            aria-label="Señas"
            placeholder="Señas: de la iglesia 200 m norte, casa portón negro…"
            rows={2}
            value={draft.address_detail ?? ""}
            onChange={(e) => setDraft({ ...draft, address_detail: e.target.value })}
            className="w-full rounded-btn border border-ink-200 bg-white px-3 py-2 text-[13px] text-ink-900 outline-none focus:border-ink-900 resize-none"
          />
          <p className="text-[11.5px] text-ink-500">
            Cambia solo los datos de contacto y dirección; el costo de envío queda igual.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="flex-1 h-10 rounded-btn border border-ink-200 text-[13px] text-ink-600 hover:border-ink-900"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="flex-1 h-10 rounded-btn bg-ink-900 text-bone text-[13px] font-medium flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              Guardar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
