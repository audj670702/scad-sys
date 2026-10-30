// SCaD / TV DIGITAL · Catálogo público de canales (v1.0, 2026-10-30)
// Destino Wix Studio: backend/http-functions.js
// Si ya existe el archivo, incorporar importaciones y esta función: NO reemplazar otras HTTP functions.
// CH00 no pertenece al Panel TV. No publica tokenVps, claves RTMPS ni configuraciones privadas.

import wixData from 'wix-data';
import { ok, serverError } from 'wix-http-functions';
import { COL, OPC } from 'backend/tvdNucleo';

const RESPUESTA_PUBLICA = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': 'https://cfcx.scad.mx',
  'Vary': 'Origin',
  'Cache-Control': 'public, max-age=60'
};

export async function get_tvdCanalesPublicos(request) {
  try {
    const result = await wixData.query(COL.CANALES)
      .eq('activo', true)
      .ascending('orden')
      .limit(100)
      .find(OPC);

    // La respuesta es una proyección explícita de los campos públicos.
    const canales = result.items
      .filter((c) => /^CH\d{2,}$/.test(String(c.codigo || '').toUpperCase()))
      .filter((c) => {
        const n = Number(String(c.codigo).slice(2));
        const tipo = String(c.tipo || '').toUpperCase();
        return (n === 1 || n === 2) ? tipo === 'VPS' : n >= 3 && tipo === 'VIRTUAL';
      })
      .map((c) => ({
        codigo: String(c.codigo).toUpperCase(),
        nombre: String(c.nombre || ''),
        tipo: String(c.tipo || '').toUpperCase(),
        rutaHls: String(c.tipo).toUpperCase() === 'VPS' ? String(c.rutaHls || '') : '',
        playlistYoutube: String(c.tipo).toUpperCase() === 'VIRTUAL' ? String(c.playlistYoutube || '') : '',
        espacio: String(c.espacio || ''),
        orden: Number(c.orden) || Number(String(c.codigo).slice(2)),
        activo: true
      }))
      .sort((a, b) => Number(a.codigo.slice(2)) - Number(b.codigo.slice(2)));

    return ok({
      headers: RESPUESTA_PUBLICA,
      body: { ok: true, canales }
    });
  } catch (err) {
    console.error('TVD_CANALES_PUBLICOS', err);
    return serverError({
      headers: { ...RESPUESTA_PUBLICA, 'Cache-Control': 'no-store' },
      body: { ok: false, error: 'CATALOGO_NO_DISPONIBLE' }
    });
  }
}
