/* ==========================================================
   TIPO:      BACKEND (módulo compartido SYS)
   ARCHIVO:   sysComercial.js  →  en Wix: backend/sysComercial.js
   VERSIÓN:   v1.0 · 2026-10-25
   USO:       import { comercial } from 'backend/sysComercial';
              const C = comercial(CFG_DE_LA_APP);
              await C.vigenciaEO(eo); await C.registrarEO(ident, datos); …
   DEPENDE:   paquetes @wix/pricing-plans y @wix/essentials instalados en el
              sitio (los mismos que ya usa REDES), y backend/sysComercialCore.js.
   ========================================================== */
import wixData from 'wix-data';
import { orders } from '@wix/pricing-plans';
import { auth } from '@wix/essentials';
import { crearComercial } from 'backend/sysComercialCore';

const listarOrdenes = auth.elevate(orders.managementListOrders);
const instancias = new Map();

/** Una instancia por APP (la configuración la declara cada APP). */
export function comercial(cfg) {
  const key = String(cfg && cfg.APP || '').toUpperCase();
  if (!instancias.has(key)) instancias.set(key, crearComercial({ cfg, data: wixData, listarOrdenes: o => listarOrdenes(o) }));
  return instancias.get(key);
}
