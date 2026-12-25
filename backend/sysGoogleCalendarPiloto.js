import wixData from 'wix-data';
import { secrets } from 'wix-secrets-backend.v2';
import { elevate } from 'wix-auth';
import { fetch } from 'wix-fetch';
import { createHash, createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { crearGoogleCalendarOAuth } from 'backend/sysGoogleCalendarOAuth';
import { conBloqueo, gestionGcalEstaConectado } from 'backend/sysGoogleCalendarConexion';

const CONEXIONES = 'SCaD_GCalConexiones';
const ESCRITURA = { suppressAuth: true };
const BASE = 'https://www.googleapis.com/calendar/v3';
const ZONA = 'America/Mexico_City';

function aad(conexion) {
  return Buffer.from(JSON.stringify([conexion._id, conexion.googleSubject]));
}

function descifrar(conexion, clave) {
  const [iv, etiqueta, contenido] = conexion.tokenCifrado
    .split('.').map(fragmento => Buffer.from(fragmento, 'base64'));
  const dec = createDecipheriv('aes-256-gcm', clave, iv);
  dec.setAAD(aad(conexion));
  dec.setAuthTag(etiqueta);
  return Buffer.concat([dec.update(contenido), dec.final()]).toString('utf8');
}

function cifrar(conexion, clave, token) {
  const iv = randomBytes(12);
  const enc = createCipheriv('aes-256-gcm', clave, iv);
  enc.setAAD(aad(conexion));
  const contenido = Buffer.concat([enc.update(token, 'utf8'), enc.final()]);
  return [iv, enc.getAuthTag(), contenido].map(b => b.toString('base64')).join('.');
}

async function guardarConexion(conexion, cambios) {
  await wixData.update(CONEXIONES, { ...conexion, ...cambios }, ESCRITURA);
  Object.assign(conexion, cambios);
}

async function google(accessToken, metodo, ruta, datos = null, etag = '') {
  const solicitud = datos === null ? {} : {
    body: JSON.stringify(datos)
  };
  const respuesta = await fetch(BASE + ruta, {
    ...solicitud,
    method: metodo,
    redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + accessToken,
      ...(etag ? { 'If-Match': etag } : {}),
      ...(datos === null ? {} : { 'Content-Type': 'application/json' })
    }
  });
  if (!respuesta.ok) {
    const error = new Error('GCAL_HTTP_' + respuesta.status);
    Object.assign(error, { status: respuesta.status });
    throw error;
  }
  return respuesta.status === 204 ? null : respuesta.json();
}

async function asegurarCalendario(conexion, accessToken, nombre) {
  if (conexion.calendarId) return conexion.calendarId;
  if (conexion.calendarProvision === 'PENDIENTE') {
    throw new Error('GCAL_CALENDARIO_PENDIENTE');
  }

  await guardarConexion(conexion, { calendarProvision: 'PENDIENTE' });
  let calendario;
  try {
    calendario = await google(accessToken, 'POST', '/calendars', {
      summary: nombre,
      timeZone: conexion.timeZone || ZONA
    });
  } catch (error) {
    if ([400, 401, 403, 429].includes(Number(error?.status))) {
      await guardarConexion(conexion, { calendarProvision: '' });
    }
    throw error;
  }
  if (typeof calendario?.id !== 'string' || !calendario.id) {
    throw new Error('GCAL_CALENDARIO_PENDIENTE');
  }
  await guardarConexion(conexion, {
    calendarId: calendario.id,
    calendarProvision: ''
  });
  return calendario.id;
}

const DIA = 86400000;
const MAX_CAMBIOS = 8;
const MAX_CONEXIONES = 3;
const CONSISTENTE = { ...ESCRITURA, consistentRead: true };
const HEX = /^[a-f0-9]{64}$/;

function claveGoogle(partes) {
  return createHash('sha256').update(JSON.stringify(partes)).digest('hex');
}

async function abrirGoogle(conexion, nombreCalendario) {
  const { value } = await elevate(secrets.getSecretValue)('GESTION_GCAL_OAUTH_CONFIG');
  const { clientId, clientSecret, tokenKeyHex } = JSON.parse(value);
  if (typeof tokenKeyHex !== 'string' || !/^[a-f\d]{64}$/i.test(tokenKeyHex)) {
    throw new Error('GCAL_CONFIG');
  }
  const clave = Buffer.from(tokenKeyHex, 'hex');
  const oauth = crearGoogleCalendarOAuth({
    clientId, clientSecret, fetchGoogle: fetch,
    redirectUri: 'https://www.scad.mx/_functions/gestionGoogleCalendarCallback',
    estados: {}
  });
  const token = await oauth.renovar(descifrar(conexion, clave));
  if (token.refreshTokenNuevo) {
    await guardarConexion(conexion, { tokenCifrado: cifrar(conexion, clave, token.refreshTokenNuevo) });
  }
  const calendarId = await asegurarCalendario(conexion, token.accessToken, nombreCalendario);
  return {
    ruta: '/calendars/' + encodeURIComponent(calendarId) + '/events',
    solicitar: (metodo, ruta, datos = null, etag = '') =>
      google(token.accessToken, metodo, ruta, datos, etag)
  };
}

async function listarEspejo({ solicitar, ruta }, owner) {
  const eventos = new Map();
  const paginas = new Set();
  let pagina = '';
  do {
    if (paginas.has(pagina) || paginas.size >= 10) throw new Error('GCAL_ESPEJO_INCOMPLETO');
    paginas.add(pagina);
    const consulta = new URLSearchParams({ maxResults: '2500', showDeleted: 'false' });
    if (pagina) consulta.set('pageToken', pagina);
    const respuesta = await solicitar('GET', ruta + '?' + consulta.toString());
    if (!Array.isArray(respuesta?.items)) throw new Error('GCAL_ESPEJO_INCOMPLETO');
    for (const evento of respuesta.items) {
      const datos = evento.extendedProperties?.private;
      if (evento.status === 'cancelled' || !(typeof evento.id === 'string' && HEX.test(evento.id)) || datos?.scadKey !== evento.id) continue;
      if (datos.scadOwner && datos.scadOwner !== owner) continue;
      if (eventos.has(evento.id)) throw new Error('GCAL_ESPEJO_INCONSISTENTE');
      const gestionado = datos.scadOwner === owner;
      if (gestionado && (!HEX.test(datos.scadOcurrencia) || !HEX.test(datos.scadSource) ||
          !Number.isFinite(Date.parse(datos.scadInicio)))) {
        throw new Error('GCAL_ESPEJO_INCONSISTENTE');
      }
      eventos.set(evento.id, {
        evento, datos, gestionado,
        ocurrencia: gestionado ? datos.scadOcurrencia : evento.id,
        inicio: gestionado ? Date.parse(datos.scadInicio) : Date.parse(evento.start?.dateTime)
      });
    }
    pagina = respuesta.nextPageToken || '';
  } while (pagina);
  return [...eventos.values()];
}

function proyectar(actividad, owner) {
  const { id, titulo, inicio, fin, recurrente, cumplida, recordatorio } = actividad;
  const inicioMs = Date.parse(inicio);
  const finMs = fin ? Date.parse(fin) : inicioMs + 60000;
  if (!id || !Number.isFinite(inicioMs) || !Number.isFinite(finMs) || finMs <= inicioMs) {
    throw new Error('GCAL_HORARIO_INVALIDO');
  }
  const limite = fin || new Date(inicioMs + 60000).toISOString();
  return {
    inicioMs, recurrente, cumplida,
    campos: {
      summary: titulo, start: { dateTime: inicio }, end: { dateTime: limite },
      ...(recordatorio ? { description: recordatorio, transparency: 'transparent' } : {})
    },
    recordatorio,
    datos: {
      scadOwner: owner,
      scadSource: claveGoogle([owner, id]),
      scadOcurrencia: claveGoogle([owner, id, inicio]),
      scadInicio: inicio
    }
  };
}

function necesitaActualizar(actual, deseado) {
  const { campos, datos } = deseado;
  return !actual.gestionado ||
    actual.ocurrencia !== datos.scadOcurrencia ||
    actual.datos.scadSource !== datos.scadSource ||
    actual.datos.scadInicio !== datos.scadInicio ||
    actual.evento.summary !== campos.summary ||
    (deseado.recordatorio && (actual.evento.description !== campos.description ||
      actual.evento.transparency !== campos.transparency)) ||
    Date.parse(actual.evento.start?.dateTime) !== Date.parse(campos.start.dateTime) ||
    Date.parse(actual.evento.end?.dateTime) !== Date.parse(campos.end.dateTime);
}

function planificar(espejo, lectura, owner, ahora, individual) {
  const exactos = new Map();
  const porOrigen = new Map();
  for (const actual of espejo) {
    if (exactos.has(actual.ocurrencia)) throw new Error('GCAL_ESPEJO_INCONSISTENTE');
    exactos.set(actual.ocurrencia, actual);
    if (actual.gestionado) {
      const grupo = porOrigen.get(actual.datos.scadSource) || [];
      grupo.push(actual);
      porOrigen.set(actual.datos.scadSource, grupo);
    }
  }

  const deseados = new Map();
  for (const actividad of lectura.actividades) {
    const deseado = proyectar(actividad, owner);
    if (deseados.has(deseado.datos.scadOcurrencia)) throw new Error('GCAL_ORIGEN_INCONSISTENTE');
    deseados.set(deseado.datos.scadOcurrencia, deseado);
  }

  const usados = new Set();
  const altas = [];
  const cambios = [];
  let total = 0;
  for (const deseado of deseados.values()) {
    const enPlazo = deseado.inicioMs >= ahora && deseado.inicioMs < ahora + 30 * DIA;
    if (enPlazo && !deseado.cumplida) total++;
    let actual = exactos.get(deseado.datos.scadOcurrencia);
    if (!actual && !deseado.recurrente) {
      const anteriores = (porOrigen.get(deseado.datos.scadSource) || [])
        .filter(copia => !deseados.has(copia.ocurrencia) && !usados.has(copia.evento.id));
      if (anteriores.length === 1) actual = anteriores[0];
    }
    if (actual) {
      if (actual.gestionado && actual.datos.scadSource !== deseado.datos.scadSource) {
        throw new Error('GCAL_ESPEJO_INCONSISTENTE');
      }
      usados.add(actual.evento.id);
      if ((individual || actual.inicio >= ahora || deseado.inicioMs >= ahora) &&
          necesitaActualizar(actual, deseado)) {
        cambios.push({ actual, deseado });
      }
    } else if (individual || (enPlazo && !deseado.cumplida)) {
      altas.push({ deseado });
    }
  }

  const bajas = individual ? [] : espejo.filter(actual => actual.gestionado &&
    actual.inicio >= ahora && actual.inicio < lectura.hasta && !usados.has(actual.evento.id))
    .map(actual => ({ actual }));
  return { operaciones: [...bajas, ...cambios, ...altas], bajas: bajas.length, total };
}

async function crearEvento(google, deseado) {
  let id = deseado.datos.scadOcurrencia;
  for (let intento = 0; intento < 4; intento++) {
    try {
      await google.solicitar('POST', google.ruta, {
        ...deseado.campos, id,
        extendedProperties: { private: { ...deseado.datos, scadKey: id } },
        reminders: { useDefault: false, overrides: [
          ...(deseado.recordatorio ? [{ method: 'popup', minutes: 0 }] : [
            { method: 'popup', minutes: 1440 }, { method: 'popup', minutes: 60 }
          ])
        ] }
      });
      return;
    } catch (error) {
      if (error?.status !== 409) throw error;
      const existente = await google.solicitar('GET', google.ruta + '/' + id).catch(fallo => {
        if (fallo?.status === 410) return { status: 'cancelled' };
        throw fallo;
      });
      if (existente?.status !== 'cancelled') throw new Error('GCAL_EVENTO_REINTENTAR');
      id = claveGoogle([id, 'reemplazo']);
    }
  }
  throw new Error('GCAL_EVENTO_REINTENTAR');
}

async function aplicar(google, { actual, deseado }) {
  if (!actual) {
    await crearEvento(google, deseado);
    return 'creados';
  }
  const ruta = google.ruta + '/' + actual.evento.id;
  const etag = actual.evento.etag;
  if (!etag) throw new Error('GCAL_ESPEJO_INCOMPLETO');
  if (deseado) {
    await google.solicitar('PATCH', ruta, {
      ...deseado.campos,
      extendedProperties: { private: { ...actual.datos, ...deseado.datos, scadKey: actual.evento.id } }
    }, etag);
    return 'actualizados';
  }
  await google.solicitar('DELETE', ruta, null, etag).catch(error => {
    if (![404, 410].includes(error?.status)) throw error;
  });
  return 'retirados';
}

async function conciliarConexion(conexion, { nombreCalendario, leerActividades, individual = false }) {
  const ahora = Date.now();
  const leer = async () => {
    const lectura = await leerActividades(ahora);
    if (!Array.isArray(lectura?.actividades) ||
        (!individual && (!Number.isFinite(lectura.hasta) || lectura.hasta <= ahora))) {
      throw new Error('GCAL_ORIGEN_INCOMPLETO');
    }
    return lectura;
  };
  let lectura = await leer();
  if (!conexion.calendarId && !lectura.actividades.some(a => individual ||
      (!a.cumplida && Date.parse(a.inicio) >= ahora && Date.parse(a.inicio) < ahora + 30 * DIA))) {
    return { creados: 0, actualizados: 0, retirados: 0, pendientes: 0, total: 0 };
  }
  const google = await abrirGoogle(conexion, nombreCalendario);
  const espejo = await listarEspejo(google, conexion._id);
  let plan = planificar(espejo, lectura, conexion._id, ahora, individual);
  if (plan.bajas) {
    const primeraBaja = new Set(plan.operaciones.slice(0, plan.bajas).map(o => o.actual.evento.id));
    lectura = await leer();
    plan = planificar(espejo, lectura, conexion._id, ahora, individual);
    const confirmadas = plan.operaciones.filter(o => o.deseado || primeraBaja.has(o.actual.evento.id));
    if (confirmadas.length !== plan.operaciones.length) throw new Error('GCAL_ORIGEN_CAMBIO');
  }
  const resultado = {
    calendario: nombreCalendario, creados: 0, actualizados: 0, retirados: 0,
    pendientes: Math.max(0, plan.operaciones.length - MAX_CAMBIOS), total: plan.total
  };
  for (const operacion of plan.operaciones.slice(0, MAX_CAMBIOS)) {
    resultado[await aplicar(google, operacion)]++;
  }
  return resultado;
}

export async function enviarLotePilotoGoogle({ identidad, nombreCalendario, leerActividades }) {
  return conBloqueo(identidad, conexion => {
    if (!gestionGcalEstaConectado(conexion)) throw new Error('GCAL_SIN_CONEXION');
    return conciliarConexion(conexion, { nombreCalendario, leerActividades });
  });
}

export async function enviarActividadPilotoGoogle({ identidad, nombreCalendario, leerActividad }) {
  return conBloqueo(identidad, async conexion => {
    if (!gestionGcalEstaConectado(conexion)) throw new Error('GCAL_SIN_CONEXION');
    const resultado = await conciliarConexion(conexion, {
      nombreCalendario, individual: true,
      leerActividades: async () => ({ actividades: [await leerActividad()] })
    });
    return { calendario: nombreCalendario, enviado: true, creado: resultado.creados > 0 };
  });
}

export function procesarGoogleCalendarGestion(resolverContexto) {
  return procesarGoogleCalendarApp('GESTION', resolverContexto);
}

export async function procesarGoogleCalendarApp(app, resolverContexto) {
  const conexiones = await wixData.query(CONEXIONES).eq('app', app).eq('estado', 'AUTORIZADO')
    .ascending('_updatedDate', '_id').limit(MAX_CONEXIONES).find(CONSISTENTE);

  await Promise.all(conexiones.items.map(async identidad => {
    try {
      await conBloqueo(identidad, async conexion => {
        if (!gestionGcalEstaConectado(conexion)) return;
        await guardarConexion(conexion, {});
        await conciliarConexion(conexion, await resolverContexto(conexion));
      });
    } catch (error) {
      const mensaje = String(error?.message || '');
      const codigo = /^GCAL_[A-Z_0-9]{1,60}$/.test(mensaje) ? mensaje : 'GCAL_JOB_ERROR';
      console.warn(app + ' Google Calendar', codigo);
    }
  }));
}
