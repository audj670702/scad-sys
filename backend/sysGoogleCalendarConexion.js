// Wix Backend: sysGoogleCalendarConexion.js
// Estado local de la autorización de Google Calendar en GESTIÓN.

import wixData from 'wix-data';
import { createHash, randomBytes } from 'crypto';

const CONEXIONES = 'SCaD_GCalConexiones';
const ESTADOS = 'SCaD_GCalOAuthEstados';
const ESCRITURA = { suppressAuth: true };
const LECTURA = { ...ESCRITURA, consistentRead: true };

function idConexion({ app, eoId, usrId }) {
  return createHash('sha256')
    .update(JSON.stringify([app, eoId, usrId]))
    .digest('hex');
}

function nuevaGeneracion() {
  return randomBytes(16).toString('hex');
}

export async function gestionGcalLeerConexion(identidad) {
  const conexion = await wixData.get(
    CONEXIONES,
    idConexion(identidad),
    LECTURA
  );

  if (conexion && conexion.memberId !== identidad.memberId) {
    throw new Error('GCAL_IDENTIDAD_INVALIDA');
  }

  return conexion;
}

export function gestionGcalEstaConectado(conexion) {
  return conexion?.estado === 'AUTORIZADO' && Boolean(conexion.tokenCifrado);
}

export async function conBloqueo(identidad, operar) {
  const id = 'l-' + idConexion(identidad);

  // El ID único evita escrituras simultáneas sobre la misma conexión.
  try {
    await wixData.insert(ESTADOS, { _id: id }, ESCRITURA);
  } catch (error) {
    if (await wixData.get(ESTADOS, id, LECTURA)) {
      throw new Error('GCAL_CONEXION_OCUPADA');
    }
    throw error;
  }

  try {
    return await operar(await gestionGcalLeerConexion(identidad));
  } finally {
    await wixData.remove(ESTADOS, id, ESCRITURA);
  }
}

export async function gestionGcalRegistrarConexion(identidad, registro) {
  return conBloqueo(identidad, async actual => {
    if ((actual?.generacion || '') !== (identidad.generacion || '')) {
      throw new Error('GCAL_ESTADO_CAMBIO');
    }

    if (actual && actual.estado !== 'DESCONECTADO') {
      throw new Error('GCAL_ESTADO_CAMBIO');
    }

    const siguiente = {
      ...actual,
      ...registro,
      estado: 'AUTORIZADO',
      generacion: nuevaGeneracion()
    };

    if (actual && actual.googleSubject !== registro.googleSubject) {
      delete siguiente.calendarId;
      delete siguiente.calendarProvision;
    }

    if (actual) {
      return wixData.update(CONEXIONES, siguiente, ESCRITURA);
    }

    return wixData.insert(CONEXIONES, siguiente, ESCRITURA);
  });
}

export async function gestionGcalDesconectarConexion(identidad) {
  return conBloqueo(identidad, async actual => {
    if (actual?.estado === 'DESCONECTADO') return;

    if (actual) {
      await wixData.update(CONEXIONES, {
        ...actual,
        estado: 'DESCONECTADO',
        tokenCifrado: '',
        generacion: nuevaGeneracion()
      }, ESCRITURA);
      return;
    }

    // Invalida intentos pendientes cuando todavía no existe un token.
    const { app, eoId, usrId, memberId } = identidad;
    await wixData.insert(CONEXIONES, {
      _id: idConexion(identidad),
      app,
      eoId,
      usrId,
      memberId,
      estado: 'DESCONECTADO',
      generacion: nuevaGeneracion()
    }, ESCRITURA);
  });
}