// Wix backend: sysGoogleCalendarOAuth.js (módulo interno).
// Usar credenciales del proyecto Google Cloud dedicado a Calendar.
// Los puertos se conectan en el enrutador y almacenamiento privados de Wix.
// estados.guardar(hash, registro): crea estado con caducidad.
// estados.consumir(hash): lectura y consumo atómicos, devuelve el registro
// una sola vez o null. El adaptador limpia los estados vencidos.
// conexiones.guardarAutorizacion(registro): valida que la identidad SYS siga
// activa. Vincula por app + eoId + usrId y guarda el refresh token de forma
// protegida. Conserva calendarId únicamente para el mismo googleSubject.
// Si cambia googleSubject, invalida el vínculo anterior de forma atómica.
// Confirmar y comunicar al usuario cualquier cambio de cuenta en el llamador.
// El callback entrega al navegador solo un resultado genérico. Nunca devuelve
// credenciales, códigos OAuth ni el contenido de las respuestas de Google.

import { createHash, randomBytes } from 'crypto';

export const GOOGLE_CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';
const DISCOVERY = 'https://accounts.google.com/.well-known/openid-configuration';
const VIGENCIA_ESTADO = 10 * 60_000;
const OPCIONES_CONSENTIMIENTO = 'consent select_account';

function sha256(valor, encoding) {
  return createHash('sha256').update(valor).digest(encoding);
}

function aleatorio() {
  return randomBytes(32).toString('base64url');
}

function textoRequerido(valor, codigo) {
  if (typeof valor !== 'string' || !valor.trim()) throw new Error(codigo);
  return valor;
}

async function jsonGoogle(fetchGoogle, url, opciones, codigo) {
  try {
    const respuesta = await fetchGoogle(url, opciones);
    if (!respuesta.ok) throw new Error(codigo);
    return await respuesta.json();
  } catch {
    throw new Error(codigo);
  }
}

async function obtenerEndpoints(fetchGoogle) {
  const metadata = await jsonGoogle(fetchGoogle, DISCOVERY, {
    method: 'GET', redirect: 'error'
  }, 'GCAL_OAUTH_DISCOVERY');
  if (metadata?.issuer !== 'https://accounts.google.com'
    || metadata.authorization_endpoint !== 'https://accounts.google.com/o/oauth2/v2/auth'
    || metadata.token_endpoint !== 'https://oauth2.googleapis.com/token'
    || metadata.userinfo_endpoint !== 'https://openidconnect.googleapis.com/v1/userinfo'
    || !metadata.code_challenge_methods_supported?.includes('S256')) {
    throw new Error('GCAL_OAUTH_DISCOVERY_INVALIDO');
  }
  return metadata;
}

/**
 * @param {{
 *   clientId: string,
 *   clientSecret: string,
 *   redirectUri: string,
 *   fetchGoogle: (url: string, opciones: any) => Promise<any>,
 *   estados: {
 *     guardar?: (hash: string, registro: any) => Promise<unknown>,
 *     consumir?: (hash: string) => Promise<any>
 *   },
 *   conexiones?: {
 *     guardarAutorizacion: (registro: any) => Promise<unknown>
 *   }
 * }} config
 */
export function crearGoogleCalendarOAuth({
  clientId, clientSecret, redirectUri, fetchGoogle, estados, conexiones
}) {
  textoRequerido(clientId, 'GCAL_CLIENT_ID');
  textoRequerido(clientSecret, 'GCAL_CLIENT_SECRET');
  const retorno = new URL(redirectUri);
  if (retorno.protocol !== 'https:' || retorno.username || retorno.password
    || retorno.search || retorno.hash) throw new Error('GCAL_REDIRECT_URI');

  let endpoints;
  async function google() {
    if (!endpoints) {
      endpoints = obtenerEndpoints(fetchGoogle).catch(error => {
        endpoints = undefined;
        throw error;
      });
    }
    return endpoints;
  }

  async function token(datos) {
    const { token_endpoint } = await google();
    const resultado = await jsonGoogle(fetchGoogle, token_endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        ...datos
      }).toString()
    }, 'GCAL_OAUTH_TOKEN');
    textoRequerido(resultado?.access_token, 'GCAL_ACCESS_TOKEN');
    if (String(resultado.token_type).toLowerCase() !== 'bearer'
      || !Number.isFinite(resultado.expires_in) || resultado.expires_in <= 0) {
      throw new Error('GCAL_OAUTH_TOKEN_INVALIDO');
    }
    return resultado;
  }

  return {
    // El llamador obtiene ctx del backend SYS autenticado.
    async iniciar(ctx) {
    if (!estados.guardar) throw new Error('GCAL_OAUTH_INICIO_NO_CONFIGURADO');
      const identidad = {
        app: textoRequerido(ctx?.app, 'GCAL_APP'),
        eoId: textoRequerido(ctx?.eoId, 'GCAL_EO'),
        usrId: textoRequerido(ctx?.usrId, 'GCAL_USUARIO'),
        memberId: textoRequerido(ctx?.memberId, 'GCAL_MEMBER')
      };
      const { authorization_endpoint } = await google();
      const state = aleatorio();
      const verifier = aleatorio();
      const url = new URL(authorization_endpoint);
      url.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid ' + GOOGLE_CALENDAR_SCOPE,
        access_type: 'offline',
        prompt: OPCIONES_CONSENTIMIENTO,
        state,
        code_challenge: sha256(verifier, 'base64url'),
        code_challenge_method: 'S256'
      }).toString();
      await estados.guardar(sha256(state, 'hex'), {
        identidad, verifier, expiraEn: Date.now() + VIGENCIA_ESTADO
      });
      return { url: url.toString() };
    },

        async completar({ state = '', code = '', error = '' } = {}) {
              if (!estados.consumir || !conexiones) throw new Error('GCAL_OAUTH_RETORNO_NO_CONFIGURADO');
      if (typeof state !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(state)) {
        throw new Error('GCAL_STATE_INVALIDO');
      }
      const pendiente = await estados.consumir(sha256(state, 'hex'));
      if (!pendiente || !Number.isFinite(pendiente.expiraEn) || pendiente.expiraEn <= Date.now()) {
        throw new Error('GCAL_STATE_INVALIDO');
      }
      if (error === 'access_denied') return { conectado: false, motivo: 'DENEGADO' };
      if (error) throw new Error('GCAL_OAUTH_CALLBACK');
      textoRequerido(code, 'GCAL_CODIGO');
      const resultado = await token({
        code,
        code_verifier: pendiente.verifier,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code'
      });
      const permisos = String(resultado.scope || '').split(/\s+/);
      if (!permisos.includes(GOOGLE_CALENDAR_SCOPE) || !permisos.includes('openid')) {
        throw new Error('GCAL_PERMISOS_INCOMPLETOS');
      }
      const refreshToken = textoRequerido(resultado.refresh_token, 'GCAL_REFRESH_TOKEN');
      const { userinfo_endpoint } = await google();
      const cuenta = await jsonGoogle(fetchGoogle, userinfo_endpoint, {
        method: 'GET', redirect: 'error',
        headers: { Authorization: 'Bearer ' + resultado.access_token }
      }, 'GCAL_GOOGLE_SUBJECT');
      await conexiones.guardarAutorizacion({
        identidad: pendiente.identidad,
        googleSubject: textoRequerido(cuenta?.sub, 'GCAL_GOOGLE_SUBJECT'),
        refreshToken
      });
      return { conectado: true };
    },

    // Uso exclusivo desde backend. Si Google devuelve un refresh token nuevo,
    // el llamador lo persiste con control de versión antes de continuar.
    async renovar(refreshToken) {
      const resultado = await token({
        refresh_token: textoRequerido(refreshToken, 'GCAL_REFRESH_TOKEN'),
        grant_type: 'refresh_token'
      });
      if (resultado.scope && !resultado.scope.split(/\s+/).includes(GOOGLE_CALENDAR_SCOPE)) {
        throw new Error('GCAL_PERMISOS_INCOMPLETOS');
      }
      return {
        accessToken: resultado.access_token,
        expiraEn: Date.now() + resultado.expires_in * 1000,
        refreshTokenNuevo: resultado.refresh_token || null
      };
    }
  };
}
