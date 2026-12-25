// =====================================================
// backend/sysGoogleDrive.js · v0.1.7
// SCaD SYS · GOOGLE DRIVE POR EO · Núcleo
// v0.1.7: lectura binaria por rangos y metadatos de revisión para GESTIÓN.
// v0.1.2: la autorización de Google (refresh token) se guarda CIFRADA con
//         AES-256-GCM y la clave GOOGLE_DRIVE_CIFRADO de Secrets Manager.
//         Las conexiones guardadas antes en texto siguen funcionando y se
//         cifran solas en su siguiente uso (no hay que reconectar).
// v0.1.1: conectar y desconectar Drive es atribución exclusiva del
//         admPrincipal (dueño de la app en la EO); se exporta
//         sysEsAdmPrincipal para que otras apps apliquen la misma regla.
// v0.1.0: conexión OAuth (permiso drive.file), carpeta raíz de la EO,
//         carpetas por registro, sesiones de carga directa desde el
//         navegador, lectura de archivos, estado y desconexión.
// =====================================================
// IMPORTANTE: este archivo es .js (NO .jsw ni .web.js) a propósito.
// Sólo lo usan otros archivos del backend. La autorización de Google
// (refresh token) nunca sale del backend ni llega al navegador.
//
// Secretos (Wix Secrets Manager):
//   GOOGLE_OAUTH_CLIENT_ID
//   GOOGLE_OAUTH_CLIENT_SECRET
//   NEXUS_TOKEN_SECRET (firma del parámetro state, vía backend/nexusAuth)
//   GOOGLE_DRIVE_CIFRADO (clave para cifrar la autorización; texto
//                         aleatorio de 32 caracteres o más; no debe cambiarse)
//
// Colecciones:
//   SCaD_GoogleConexiones (una por EO; campo autorizacion cifrado:
//                          enc:v1:<iv>.<tag>.<datos>; permisos sólo Admin)
//   SCaD_EO / SCaD_USR    (validación del administrador de la EO)
// =====================================================

import wixData from 'wix-data';
import { fetch } from 'wix-fetch';
import { getSecret } from 'wix-secrets-backend';
import { signNexusToken, verifyNexusToken } from 'backend/nexusAuth';
import crypto from 'crypto';
import { get as httpsGet } from 'https';

const VERSION = 'SYS_GOOGLE_DRIVE_v0.1.7';

const CMS_CONEXIONES = 'SCaD_GoogleConexiones';
const CMS_EO = 'SCaD_EO';
const CMS_USR = 'SCaD_USR';
const OPT = { suppressAuth: true };

const SCOPE_DRIVE = 'https://www.googleapis.com/auth/drive.file';
const REDIRECT_URI = 'https://www.scad.mx/_functions/sysGoogleCallback';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const STATE_TTL_SEC = 10 * 60; // 10 minutos para completar la autorización
const RETORNO_DEFAULT = 'https://www.scad.mx/';

// ── Utilidades ───────────────────────────────────────────────
function clean(v) { return String(v ?? '').trim(); }
function upper(v, max = 30) { return clean(v).toUpperCase().slice(0, max); }
function refId(v) {
  if (!v) return '';
  if (typeof v === 'object') return clean(v._id || v.id);
  return clean(v);
}
function rolesDe(v) {
  return (Array.isArray(v) ? v : []).map(r => upper(r, 30)).filter(Boolean);
}
function fallo(code, mensaje) {
  return Object.assign(new Error(mensaje), { code });
}
function toB64url(s) {
  return Buffer.from(String(s), 'utf8').toString('base64')
    .replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function fromB64url(s) {
  const b = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
  const pad = b.length % 4 ? '='.repeat(4 - (b.length % 4)) : '';
  return Buffer.from(b + pad, 'base64').toString('utf8');
}

// Sólo direcciones https de scad.mx o sus subdominios (igual que sys-autenticacion).
export function sysDriveRetornoSeguro(url) {
  try {
    const u = new URL(clean(url));
    const host = u.hostname.toLowerCase();
    if (u.protocol === 'https:' && (host === 'scad.mx' || host.endsWith('.scad.mx'))) {
      return u.toString();
    }
  } catch (_) { /* dirección inválida */ }
  return RETORNO_DEFAULT;
}

function origenSeguro(origen) {
  try {
    const u = new URL(clean(origen));
    const host = u.hostname.toLowerCase();
    if (u.protocol === 'https:' && (host === 'scad.mx' || host.endsWith('.scad.mx'))) {
      return u.origin;
    }
  } catch (_) { /* origen inválido */ }
  return '';
}

async function credenciales() {
  const [clientId, clientSecret] = await Promise.all([
    getSecret('GOOGLE_OAUTH_CLIENT_ID'),
    getSecret('GOOGLE_OAUTH_CLIENT_SECRET')
  ]);
  if (!clientId || !clientSecret) {
    throw fallo('DRIVE_CONFIG', 'Faltan GOOGLE_OAUTH_CLIENT_ID o GOOGLE_OAUTH_CLIENT_SECRET en Secrets Manager.');
  }
  return { clientId: clean(clientId), clientSecret: clean(clientSecret) };
}

// ── Cifrado de la autorización (AES-256-GCM) ─────────────────
// La clave se deriva (SHA-256) del secreto GOOGLE_DRIVE_CIFRADO. Si ese
// secreto cambia o se pierde, las autorizaciones guardadas no se pueden
// leer y el admPrincipal debe reconectar Drive (los archivos no se pierden).
const PREFIJO_CIFRADO = 'enc:v1:';
let claveCache = null;

async function claveCifrado() {
  if (claveCache) return claveCache;
  let secreto = '';
  try { secreto = clean(await getSecret('GOOGLE_DRIVE_CIFRADO')); } catch (_) { secreto = ''; }
  if (secreto.length < 32) {
    throw fallo('DRIVE_CONFIG', 'Falta GOOGLE_DRIVE_CIFRADO (32 caracteres o más) en Secrets Manager.');
  }
  claveCache = crypto.createHash('sha256').update(secreto, 'utf8').digest();
  return claveCache;
}
function bufB64url(buf) {
  return buf.toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function bufDeB64url(s) {
  const b = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(b + '='.repeat((4 - (b.length % 4)) % 4), 'base64');
}
function estaCifrado(valor) {
  return clean(valor).startsWith(PREFIJO_CIFRADO);
}
async function cifrar(texto) {
  const clave = await claveCifrado();
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', clave, iv);
  const datos = Buffer.concat([c.update(String(texto), 'utf8'), c.final()]);
  return `${PREFIJO_CIFRADO}${bufB64url(iv)}.${bufB64url(c.getAuthTag())}.${bufB64url(datos)}`;
}
// Devuelve la autorización en claro. Un valor sin prefijo es un registro
// anterior a v0.1.2 (texto) y se devuelve tal cual.
async function descifrar(valor) {
  const v = clean(valor);
  if (!estaCifrado(v)) return v;
  const clave = await claveCifrado();
  try {
    const [iv, tag, datos] = v.slice(PREFIJO_CIFRADO.length).split('.');
    const d = crypto.createDecipheriv('aes-256-gcm', clave, bufDeB64url(iv));
    d.setAuthTag(bufDeB64url(tag));
    return Buffer.concat([d.update(bufDeB64url(datos)), d.final()]).toString('utf8');
  } catch (_) {
    throw fallo('DRIVE_CIFRADO', 'No fue posible leer la autorización guardada de Google Drive. El administrador de la EO debe reconectarla.');
  }
}

async function postForm(url, datos) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(datos).toString()
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw fallo('GOOGLE_OAUTH', `Google OAuth ${res.status}: ${clean(json.error)} ${clean(json.error_description)}`.trim());
  }
  return json;
}

async function driveJson(accessToken, url, opciones = {}) {
  const res = await fetch(url, {
    ...opciones,
    headers: { Authorization: `Bearer ${accessToken}`, ...(opciones.headers || {}) }
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw fallo('GOOGLE_DRIVE', `Google Drive ${res.status}: ${clean(json?.error?.message)}`.trim());
  }
  return json;
}

async function crearCarpeta(accessToken, nombre, parentId) {
  const meta = { name: clean(nombre).slice(0, 200) || 'SCaD', mimeType: FOLDER_MIME };
  if (parentId) meta.parents = [parentId];
  return driveJson(accessToken, `${DRIVE_API}/files?supportsAllDrives=true&fields=id,name`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify(meta)
  });
}

async function carpetaAccesible(accessToken, carpetaId) {
  try {
    const f = await driveJson(accessToken, `${DRIVE_API}/files/${encodeURIComponent(carpetaId)}?fields=id,trashed`);
    return !!f && f.trashed !== true;
  } catch (_) {
    return false;
  }
}

async function obtenerConexion(eoId) {
  const r = await wixData.query(CMS_CONEXIONES).eq('eoId', clean(eoId)).limit(2).find({ ...OPT, consistentRead:true });
  if(r.items.length>1)throw fallo('DRIVE_DUPLICADO','Hay más de una conexión para esta EO. Requiere revisión de SYS.');
  return r.items[0] || null;
}

// ── Administrador de la EO ───────────────────────────────────
// ¿El USR es el admPrincipal (dueño de la app) de la EO?
export function sysEsAdmPrincipal(eo, usr) {
  return !!usr && refId(eo?.admPrincipal) === clean(usr._id);
}

// memberId debe venir de la sesión real de Wix o de un token SYS verificado.
// opciones.soloPrincipal = true → sólo el admPrincipal (atribuciones de dueño).
export async function sysDriveResolverAdmin(app, codigoEO, memberId, opciones = {}) {
  const appCode = upper(app);
  const eoCode = upper(codigoEO, 60);
  const mid = clean(memberId);
  if (!appCode || !eoCode || !mid) {
    throw fallo('DRIVE_DATOS', 'Datos de acceso incompletos.');
  }
  const eoRes = await wixData.query(CMS_EO).eq('app', appCode).eq('codigoEO', eoCode).limit(2).find(OPT);
  if (eoRes.items.length !== 1) {
    throw fallo('DRIVE_EO', 'La Empresa Operadora no existe en esta APP.');
  }
  const eo = eoRes.items[0];
  if (eo.activo !== true) {
    throw fallo('DRIVE_EO', 'La Empresa Operadora está inactiva.');
  }
  const usrRes = await wixData.query(CMS_USR)
    .eq('app', appCode)
    .eq('memberId', mid)
    .eq('enteOperador', clean(eo.codigoContexto))
    .limit(2)
    .find(OPT);
  if (usrRes.items.length !== 1) {
    throw fallo('DRIVE_USR', 'El miembro no tiene identidad SCaD_USR en esta EO.');
  }
  const usr = usrRes.items[0];
  const esAdm = refId(eo.admPrincipal) === clean(usr._id) ||
    refId(eo.admSys) === clean(usr._id) ||
    rolesDe(usr.roles).includes('ADM');
  if (usr.activo !== true || !esAdm) {
    throw fallo('DRIVE_NO_ADM', 'Sólo el administrador de la EO puede administrar la conexión con Google Drive.');
  }
  const esPrincipal = sysEsAdmPrincipal(eo, usr);
  if (opciones.soloPrincipal === true && !esPrincipal) {
    throw fallo('DRIVE_NO_PRINCIPAL', 'Sólo el administrador principal (dueño de la app) puede realizar esta acción.');
  }
  return { app: appCode, eo, usr, esPrincipal };
}

// ── Conectar: dirección de autorización de Google ────────────
export async function sysDriveUrlAutorizacion({ app, codigoEO, memberId, retorno }) {
  if (upper(app) === 'GESTION') await sysDriveResolverAdmin(app, codigoEO, memberId, { soloPrincipal: true });
  const { clientId } = await credenciales();
  const firmado = await signNexusToken({
    memberId: clean(memberId),
    eo: upper(codigoEO, 60),
    app: upper(app),
    ttlSec: STATE_TTL_SEC
  });
  const state = `${firmado.token}~${toB64url(sysDriveRetornoSeguro(retorno))}`;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    response_type: 'code',
    scope: SCOPE_DRIVE,
    access_type: 'offline',
    prompt: 'consent',
    state
  });
  return `${AUTH_URL}?${params.toString()}`;
}

// ── Regreso de Google (lo llama get_sysGoogleCallback) ───────
// Nunca lanza error: siempre devuelve la dirección a la que se regresa al usuario.
export async function sysDriveProcesarRegreso(query) {
  const q = query || {};
  const partes = clean(q.state).split('~');
  const tokenState = partes[0] || '';
  let retorno = RETORNO_DEFAULT;
  try { retorno = sysDriveRetornoSeguro(fromB64url(partes[1] || '')); } catch (_) { retorno = RETORNO_DEFAULT; }

  const regresar = (estado, detalle = '') => {
    const u = new URL(retorno);
    u.searchParams.set('googleDrive', estado);
    if (detalle) u.searchParams.set('detalle', detalle);
    return u.toString();
  };

  try {
    if (q.error) return regresar('cancelado', clean(q.error).slice(0, 60));
    if (!clean(q.code)) return regresar('error', 'SIN_CODIGO');

    const v = await verifyNexusToken(tokenState, {});
    if (!v.ok) return regresar('error', 'STATE_INVALIDO');

    const { eo, usr } = await sysDriveResolverAdmin(v.app, v.eo, v.memberId, { soloPrincipal: true });
    const { clientId, clientSecret } = await credenciales();

    const t = await postForm(TOKEN_URL, {
      code: clean(q.code),
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: REDIRECT_URI,
      grant_type: 'authorization_code'
    });
    if (!t.refresh_token) return regresar('error', 'SIN_AUTORIZACION_PERMANENTE');

    const about = await driveJson(t.access_token, `${DRIVE_API}/about?fields=user(emailAddress,displayName)`);

    const existente = await obtenerConexion(eo._id);
    const nombreCarpeta = `SCaD · ${clean(eo.nombreVisible || eo.nombre || eo.codigoEO)}`;
    const cuenta = clean(about?.user?.emailAddress).toLowerCase();
    if (!cuenta) throw fallo('DRIVE_IDENTIDAD', 'Google no confirmó la cuenta.');
    const cambioCuenta = upper(v.app) === 'GESTION' && !!existente && clean(existente.cuentaEmail).toLowerCase() !== cuenta;
    let carpetaId = cambioCuenta ? '' : clean(existente?.carpetaRaizId);
    let carpetaNombre = clean(existente?.carpetaRaizNombre) || nombreCarpeta;
    // Si la carpeta anterior ya no es accesible (otra cuenta o eliminada), se crea una nueva.
    if(carpetaId && upper(v.app)==='GESTION'){
      try{
        const f=await driveJson(t.access_token,`${DRIVE_API}/files/${encodeURIComponent(carpetaId)}?supportsAllDrives=true&fields=id,trashed,capabilities(canAddChildren)`);
        if(f.trashed===true||f.capabilities?.canAddChildren!==true)carpetaId='';
      }catch(e){
        if(/Google Drive 404:/.test(e.message||''))carpetaId='';
        else throw e; // No crear un repositorio distinto por una falla temporal.
      }
    }else if (carpetaId && !(await carpetaAccesible(t.access_token, carpetaId))) carpetaId = '';
    if (!carpetaId) {
      const carpeta = await crearCarpeta(t.access_token, nombreCarpeta, null);
      carpetaId = clean(carpeta.id);
      carpetaNombre = clean(carpeta.name) || nombreCarpeta;
    }

    const ahora = new Date();
    const datos = {
      ...(existente || {}),
      eoId: clean(eo._id),
      codigoEO: clean(eo.codigoEO),
      cuentaEmail: cuenta,
      carpetaRaizId: carpetaId,
      carpetaRaizNombre: carpetaNombre,
      autorizacion: await cifrar(clean(t.refresh_token)),
      permisos: clean(t.scope).split(' ').filter(Boolean),
      estado: 'CONECTADO',
      ultimoError: '',
      conectadoPorUsrId: clean(usr._id),
      fechaConexion: ahora,
      fechaActualizacion: ahora
    };
    if (existente?._id) await wixData.update(CMS_CONEXIONES, datos, OPT);
    else await wixData.insert(CMS_CONEXIONES, datos, OPT);

    return regresar('ok');
  } catch (error) {
    console.error(VERSION, 'regreso', error?.code || '', error?.message || error);
    return regresar('error', clean(error?.code) || 'CONEXION');
  }
}

// ── Token de acceso de corta duración (sólo backend) ─────────
async function accesoDrive(eoId) {
  const conexion = await obtenerConexion(eoId);
  if (!conexion || conexion.estado !== 'CONECTADO' || !clean(conexion.autorizacion)) {
    throw fallo('DRIVE_NO_CONECTADO', 'La Empresa Operadora no tiene Google Drive conectado.');
  }
  const { clientId, clientSecret } = await credenciales();
  try {
    const refreshToken = await descifrar(conexion.autorizacion);
    const t = await postForm(TOKEN_URL, {
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token'
    });
    let vigente = conexion;
    // Registro anterior a v0.1.2: se cifra ahora, sin reconectar.
    if (!estaCifrado(conexion.autorizacion)) {
      try {
        const actual=await obtenerConexion(eoId);
        if(actual?.autorizacion===conexion.autorizacion && actual.estado==='CONECTADO')vigente = await wixData.update(CMS_CONEXIONES, {
          ...actual,
          autorizacion: await cifrar(refreshToken),
          fechaActualizacion: new Date()
        }, OPT);
      } catch (e) {
        console.warn(VERSION, 'no se pudo cifrar la autorización existente', e?.code || '', e?.message || e);
      }
    }
    const actual=await obtenerConexion(eoId);
    if(actual?.estado!=='CONECTADO'||actual.autorizacion!==vigente.autorizacion)throw fallo('DRIVE_REPOSITORIO','La conexión cambió. Intenta nuevamente.');
    return { accessToken: t.access_token, conexion: vigente };
  } catch (error) {
    if (error?.code === 'DRIVE_CIFRADO' || /invalid_grant/i.test(error?.message || '')) {
      const actual=await obtenerConexion(eoId);
      if(actual?.autorizacion===conexion.autorizacion && actual.estado==='CONECTADO')await wixData.update(CMS_CONEXIONES, {
        ...actual,
        estado: 'REVOCADO',
        ultimoError: error?.code === 'DRIVE_CIFRADO'
          ? 'La autorización guardada no se pudo leer (cambió la clave de cifrado). El administrador debe reconectar Drive.'
          : 'Google rechazó la autorización (revocada o vencida). El administrador debe reconectar Drive.',
        fechaActualizacion: new Date()
      }, OPT);
      if (error?.code === 'DRIVE_CIFRADO') throw error;
      throw fallo('DRIVE_REVOCADO', 'La conexión con Google Drive ya no es válida. El administrador de la EO debe reconectarla.');
    }
    throw error;
  }
}

// ── Estado (nunca devuelve la autorización) ──────────────────
// Identidad estable del repositorio: no depende del usuario administrador ni de la fecha OAuth.
function repositorioDrive(c) {
  const cuenta = clean(c?.cuentaEmail).toLowerCase(), raiz = clean(c?.carpetaRaizId);
  return cuenta && raiz ? crypto.createHash('sha256').update(cuenta+'|'+raiz).digest('hex') : '';
}
function validarRepositorio(c, esperado) {
  if (esperado !== undefined && (!esperado || repositorioDrive(c) !== esperado))
    throw fallo('DRIVE_REPOSITORIO', 'La conexión cambió. Vuelve a configurar la carpeta antes de cargar.');
}
export async function sysDriveEstado(eoId) {
  const c = await obtenerConexion(eoId);
  if (!c) return { conectado: false, estado: 'SIN_CONEXION' };
  return {
    conectado: c.estado === 'CONECTADO',
    estado: clean(c.estado),
    cuentaEmail: clean(c.cuentaEmail),
    repositorioId: repositorioDrive(c),
    carpetaRaizId: clean(c.carpetaRaizId),
    carpetaRaizNombre: clean(c.carpetaRaizNombre),
    fechaConexion: c.fechaConexion || null,
    ultimoError: clean(c.ultimoError)
  };
}

export async function sysDriveConfiguracionPicker({ app, codigoEO, memberId }) {
  const { eo } = await sysDriveResolverAdmin(app, codigoEO, memberId, { soloPrincipal: true });
  return configuracionPicker(eo._id);
}
async function configuracionPicker(eoId) {
  const estado = await sysDriveEstado(eoId);
  if (!estado.conectado || !estado.cuentaEmail) {
    throw fallo('DRIVE_SIN_CONEXION', 'Conecta Google Drive para la EO desde su configuración.');
  }
  const [clientId, apiKey, appId] = (await Promise.all([
    getSecret('GOOGLE_OAUTH_CLIENT_ID'),
    getSecret('GOOGLE_PICKER_API_KEY').catch(() => ''),
    getSecret('GOOGLE_PICKER_APP_ID').catch(() => getSecret('GOOGLE_PROJECT_NUMBER').catch(() => ''))
  ])).map(clean);
  if (!clientId || !apiKey || !/^\d+$/.test(appId)) {
    throw fallo('DRIVE_CONFIG', 'Configura GOOGLE_PICKER_API_KEY y GOOGLE_PROJECT_NUMBER (o GOOGLE_PICKER_APP_ID) en SYS.');
  }
  return { clientId, apiKey, appId, projectNumber: appId, cuentaEmail: estado.cuentaEmail, repositorioId: estado.repositorioId };
}

export async function sysDriveVerificarCarpeta({ app, codigoEO, memberId, carpetaId }) {
  const { eo } = await sysDriveResolverAdmin(app, codigoEO, memberId, { soloPrincipal: true });
  return verificarCarpeta(eo._id, carpetaId);
}
// Sólo GESTION: permiso adicional otorgado por AdmPrincipal, dentro del bloque correspondiente.
async function gestorDocumentalGestion(codigoEO, memberId, bloque) {
  if (!['PROYECTOS','CONFIGURACION'].includes(bloque)) throw fallo('DRIVE_ALCANCE','Alcance inválido.');
  const ctx = await sysDriveResolverAdmin('GESTION', codigoEO, memberId);
  if (ctx.esPrincipal) return ctx.eo;
  const r = await wixData.query('GES_Catalogos').eq('eoId', clean(ctx.eo._id)).eq('catalogo','ADM_ALCANCE').eq('clave',clean(ctx.usr._id)).limit(2).find(OPT);
  const fila = r.items.length === 1 ? r.items[0] : null;
  const permisos = fila && fila.activo !== false ? clean(fila.etiqueta).split(',').map(x=>upper(x)) : [];
  if (!permisos.includes('DOCUMENTAL') || !permisos.includes(bloque))
    throw fallo('DRIVE_ALCANCE','No tienes permiso de gestión documental para este bloque.');
  return ctx.eo;
}
export async function sysDrivePickerGestion({codigoEO,memberId,bloque}) {
  const eo = await gestorDocumentalGestion(codigoEO,memberId,bloque);
  return configuracionPicker(eo._id);
}
export async function sysDriveCarpetaGestion({codigoEO,memberId,bloque,carpetaId,repositorioId}) {
  const eo = await gestorDocumentalGestion(codigoEO,memberId,bloque);
  return verificarCarpeta(eo._id,carpetaId,clean(repositorioId));
}
async function verificarCarpeta(eoId,carpetaId,esperado) {
  const id = clean(carpetaId);
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(id)) {
    throw fallo('DRIVE_CARPETA', 'Selecciona una carpeta válida de Google Drive.');
  }
  const { accessToken, conexion } = await accesoDrive(eoId);
  validarRepositorio(conexion, esperado);
  const carpeta = await driveJson(accessToken,
    `${DRIVE_API}/files/${encodeURIComponent(id)}?supportsAllDrives=true&fields=id,name,mimeType,trashed,capabilities(canAddChildren)`);
  if (carpeta.mimeType !== FOLDER_MIME || carpeta.trashed || carpeta.capabilities?.canAddChildren !== true) {
    throw fallo('DRIVE_CARPETA', 'La cuenta conectada de la EO debe poder agregar archivos a la carpeta.');
  }
  return { id: clean(carpeta.id), nombre: clean(carpeta.name), eoId:clean(eoId), repositorioId:repositorioDrive(conexion) };
}

// ── Desconectar (revoca en Google y borra la autorización) ───
export async function sysDriveDesconectar(eoId) {
  const c = await obtenerConexion(eoId);
  if (!c) return { conectado: false, estado: 'SIN_CONEXION' };
  if (clean(c.autorizacion)) {
    try { await postForm(REVOKE_URL, { token: await descifrar(c.autorizacion) }); } catch (_) { /* ya revocada en Google o ilegible */ }
  }
  await wixData.update(CMS_CONEXIONES, {
    ...c,
    autorizacion: '',
    estado: 'DESCONECTADO',
    ultimoError: '',
    fechaActualizacion: new Date()
  }, OPT);
  // Los archivos y carpetas permanecen en el Drive de la EO.
  return sysDriveEstado(eoId);
}

// ── Carpeta por registro (busca y, si no existe, la crea) ────
export async function sysDriveAsegurarCarpeta(eoId, nombre, carpetaPadreId = '', repositorioId) {
  const { accessToken, conexion } = await accesoDrive(eoId);
  validarRepositorio(conexion, repositorioId);
  const padre = clean(carpetaPadreId) || clean(conexion.carpetaRaizId);
  const nombreLimpio = clean(nombre).slice(0, 200);
  const nombreQ = nombreLimpio.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const q = `name='${nombreQ}' and '${padre}' in parents and mimeType='${FOLDER_MIME}' and trashed=false`;
  const r = await driveJson(accessToken, `${DRIVE_API}/files?q=${encodeURIComponent(q)}&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=files(id,name)&pageSize=1`);
  if (r.files && r.files[0]) return { id: clean(r.files[0].id), nombre: clean(r.files[0].name) };
  const nueva = await crearCarpeta(accessToken, nombreLimpio, padre);
  return { id: clean(nueva.id), nombre: clean(nueva.name) };
}

// ── Sesión de carga reanudable (el navegador sube directo a Google) ──
// origen = dirección de la app que sube (p. ej. https://gestion.scad.mx);
// Google lo exige para permitir la carga desde el navegador.
export async function sysDriveCrearSesionCarga({ eoId, carpetaId, nombreArchivo, mimeType, tamano, origen, repositorioId }) {
  const { accessToken, conexion } = await accesoDrive(eoId);
  validarRepositorio(conexion, repositorioId);
  const padre = clean(carpetaId) || clean(conexion.carpetaRaizId);
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json; charset=UTF-8',
    'X-Upload-Content-Type': clean(mimeType) || 'application/octet-stream'
  };
  if (Number(tamano) > 0) headers['X-Upload-Content-Length'] = String(Number(tamano));
  const origin = origenSeguro(origen);
  if (origin || clean(origen) === 'https://www-scad-mx.filesusr.com') {
    headers.Origin = origin || 'https://www-scad-mx.filesusr.com';
  }

  const res = await fetch(`${DRIVE_UPLOAD}/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,mimeType,size`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ name: clean(nombreArchivo).slice(0, 250) || 'archivo', parents: [padre] })
  });
  if (!res.ok) {
    throw fallo('DRIVE_CARGA', `No se pudo abrir la sesión de carga en Google Drive (${res.status}).`);
  }
  const uploadUrl = res.headers.get('location') || res.headers.get('Location');
  if (!uploadUrl) throw fallo('DRIVE_CARGA', 'Google Drive no devolvió la dirección de carga.');
  return { uploadUrl, carpetaId: padre };
}

// ── Datos de un archivo (para confirmar una carga) ───────────
export async function sysDriveInfoArchivo(eoId, fileId, repositorioId) {
  const { accessToken, conexion } = await accesoDrive(eoId);
  validarRepositorio(conexion, repositorioId);
  return driveJson(accessToken, `${DRIVE_API}/files/${encodeURIComponent(clean(fileId))}?supportsAllDrives=true&fields=id,name,mimeType,size,parents,createdTime,webViewLink,version,md5Checksum,capabilities(canDownload)`);
}

// wix-fetch no expone arrayBuffer(). HTTPS nativo conserva los bytes del archivo.
function driveLeerBinario(url, accessToken) {
  return new Promise((resolve, reject) => {
    const request = httpsGet(url, {
      headers: { Authorization: `Bearer ${accessToken}` }
    }, response => {
      const status = Number(response.statusCode) || 0;
      if (status < 200 || status >= 300) {
        response.resume();
        reject(fallo('DRIVE_LECTURA', `No se pudo leer el archivo de Google Drive (${status}).`));
        return;
      }
      const chunks = [];
      response.on('data', chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
      response.on('end', () => resolve(Buffer.concat(chunks)));
      response.on('error', () => reject(fallo('DRIVE_LECTURA', 'Se interrumpió la lectura del archivo de Google Drive.')));
      response.on('aborted', () => reject(fallo('DRIVE_LECTURA', 'Google Drive interrumpió la descarga del archivo.')));
    });
    request.on('error', () => reject(fallo('DRIVE_LECTURA', 'No se pudo completar la lectura del archivo de Google Drive.')));
    request.setTimeout(30000, () => {
      reject(fallo('DRIVE_LECTURA', 'Google Drive tardó demasiado en devolver el archivo.'));
      request.destroy();
    });
  });
}

// ── Leer un archivo (la app lo sirve tras validar el rol) ────
export async function sysDriveLeerArchivo(eoId, fileId) {
  const { accessToken } = await accesoDrive(eoId);
  const id = encodeURIComponent(clean(fileId));
  const meta = await driveJson(accessToken, `${DRIVE_API}/files/${id}?fields=id,name,mimeType,size`);
  const contenido = await driveLeerBinario(`${DRIVE_API}/files/${id}?alt=media`, accessToken);
  return {
    nombre: clean(meta.name),
    mimeType: clean(meta.mimeType) || 'application/octet-stream',
    tamano: Number(meta.size) || contenido.length,
    contenido
  };
}

// Lectura acotada: el backend consumidor valida el acceso al archivo.
export async function sysDriveLeerBloque(eoId, fileId, inicio, longitud, total) {
  if (!Number.isSafeInteger(total) || total <= 0 ||
      !Number.isSafeInteger(inicio) || inicio < 0 || inicio >= total ||
      !Number.isSafeInteger(longitud) || longitud < 1 || longitud > 4 * 1024 * 1024) {
    throw fallo('DRIVE_RANGO', 'El rango de lectura no es válido.');
  }
  const cantidad = Math.min(longitud, total - inicio);
  const fin = inicio + cantidad - 1;
  const { accessToken } = await accesoDrive(eoId);
  const url = `${DRIVE_API}/files/${encodeURIComponent(clean(fileId))}?alt=media&supportsAllDrives=true`;
  return new Promise((resolve, reject) => {
    const request = httpsGet(url, {
      headers: { Authorization: `Bearer ${accessToken}`, Range: `bytes=${inicio}-${fin}`, 'Accept-Encoding': 'identity' }
    }, response => {
      const rango = String(response.headers['content-range'] || '');
      if (response.statusCode !== 206 || rango !== `bytes ${inicio}-${fin}/${total}`) {
        response.destroy();
        reject(fallo('DRIVE_RANGO', 'Google Drive no devolvió el rango solicitado.'));
        return;
      }
      const chunks = [];
      let recibidos = 0;
      response.on('data', chunk => {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        recibidos += bytes.length;
        if (recibidos > cantidad) {
          response.destroy();
          reject(fallo('DRIVE_RANGO', 'Google Drive devolvió más bytes de los solicitados.'));
          return;
        }
        chunks.push(bytes);
      });
      response.on('end', () => {
        if (recibidos !== cantidad) reject(fallo('DRIVE_RANGO', 'La lectura del bloque quedó incompleta.'));
        else resolve(Buffer.concat(chunks, cantidad));
      });
      response.on('error', () => reject(fallo('DRIVE_LECTURA', 'Se interrumpió la lectura del bloque.')));
      response.on('aborted', () => reject(fallo('DRIVE_LECTURA', 'Google Drive interrumpió la descarga del bloque.')));
    });
    request.on('error', () => reject(fallo('DRIVE_LECTURA', 'No se pudo completar la lectura del bloque.')));
    request.setTimeout(30000, () => {
      reject(fallo('DRIVE_LECTURA', 'Google Drive tardó demasiado en devolver el bloque.'));
      request.destroy();
    });
  });
}
