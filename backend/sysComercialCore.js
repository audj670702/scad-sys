/* ==========================================================
   TIPO:      BACKEND (módulo compartido SYS)
   ARCHIVO:   sysComercialCore.js  →  en Wix: backend/sysComercialCore.js
   VERSIÓN:   v1.5 · 2026-10-25
   CAMBIOS v1.5: el registro asigna el Código de localización de la EO
              (SCaD_EO.codigoAcceso), con el que sus USR la encuentran en el
              ingreso SYS. Antes quedaba vacío y nadie podía localizarla.
   CAMBIOS v1.4: la EO se paga por su titular (admPrincipal): toda EO de la
              APP opera si su titular tiene un plan vigente; ya no hay cortesía
              ni se usa SCaD_EO.accesoPricing, que en SYS es la política de
              acceso de los USR. El registro deja la política de SYS para USR
              (acceso controlado por código y registro directo, sin Pricing).
   CAMBIOS v1.3: límites de la EO según el nivel del plan (LIMITES_NIVEL de la
              APP): se aplican al registrar o reactivar y se sincronizan en cada
              verificación de Pricing (máx. cada 10 min) si el plan cambió.
   CAMBIOS v1.2: la cortesía es opcional. Sin NIVEL_CORTESIA en la
              configuración, una EO sin accesoPricing no opera en esa APP.
   CAMBIOS v1.1: EO vencidas (titular sin plan durante N días desde el fin de
              su última orden), desactivación de la EO y sus usuarios
              (motivoBaja PLAN_VENCIDO) y reactivación de esa misma EO si el
              titular vuelve a comprar.
   ORIGEN:    Parte comercial de REDES (redesCore.js v1.2), normalizada para
              cualquier APP de SCaD que se venda con Wix Pricing Plans.
   QUÉ HACE:  · Planes vigentes de un miembro (órdenes ACTIVE de la APP).
              · Nivel vigente (el más alto que tenga activo).
              · Registro de EO por autoservicio después de comprar:
                USR titular (ADM) + cuenta silenciosa Asistencia SYS (admSys)
                + EO con los datos mínimos de Panel SYS.
              · Vigencia de una EO comercial: plan del titular, con caché de
                10 min en su SCaD_USR (activoPricing, ultimaVerificacionAcceso),
                los mismos campos que ya usa REDES.
   REGLAS:    · La EO la paga su titular (admPrincipal, quien compró el plan).
                Los USR nunca pagan: SCaD_EO.accesoPricing / pricingPlanIds
                son de la política de acceso de USR de SYS y aquí no se usan.
              · Nunca confía en datos del navegador: la identidad (memberId,
                loginEmail) la arma el llamador desde la sesión o el token SYS.
   SIN WIX:   este archivo no importa nada de Wix; recibe `data` (wix-data) y
              `listarOrdenes` (orders.managementListOrders elevado) por
              parámetro. Así se prueba fuera de Wix. Ver sysComercial.js.
   ========================================================== */

const COL = { usr: 'SCaD_USR', eo: 'SCaD_EO' };
const OPT = { suppressAuth: true };
const LIMITE = 1000;
const MINUTO = 60000;
const DIA = 24 * 60 * MINUTO;
export const MOTIVO_VENCIDO = 'PLAN_VENCIDO';

// Cuenta de asistencia SYS (silenciosa): se agrega como admSys a cada EO de
// autoservicio. Es la misma que usa REDES.
export const ASISTENCIA_SYS = {
  memberId: '41c765a8-b156-4954-ba1f-a98e7a188a8e',
  email: 'jorgeaad67@hotmail.com',
  nombre: 'Jorge Alberto',
  apellidoPaterno: 'Acuña',
  apellidoMaterno: 'Dávalos',
  nombreVisible: 'Asistencia SYS',
  telefono: ''
};

// Límites contractuales mínimos de Panel SYS para una EO de autoservicio
// (los mismos que REDES). Cada APP puede sumar o sobrescribir los suyos.
const LIMITES_BASE = {
  limiteUsuarios: 1, usuariosIlimitados: false, limiteRoles: 2, limiteDocumentos: 1,
  limiteTiposEvento: 1, evidenciasBit: false, sysPagos: false
};

export function texto(v) { return v === null || v === undefined ? '' : String(v).trim(); }
export function idDe(v) { if (!v) return ''; return typeof v === 'string' ? v : texto(v._id); }
export function rolesDe(v) {
  const lista = Array.isArray(v) ? v : texto(v).split(/[,;\s]+/);
  return lista.map(r => texto(r).toUpperCase()).filter(Boolean);
}
export function falla(codigo, mensaje) {
  const e = /** @type {any} */ (new Error(mensaje));
  e.codigoSys = codigo;
  return e;
}

/**
 * @param {object} p
 * @param {any} p.cfg  { APP, PLANES:[{id,nivel}], NIVELES:['BASICO',…], LIMITES_EO, LIMITES_NIVEL:{NIVEL:{campo:valor}} }
 * @param {any} p.data  wix-data (query/insert/update/get)
 * @param {(o:any)=>Promise<any>} p.listarOrdenes  orders.managementListOrders con permisos elevados
 * @param {()=>Date} [p.ahora]
 */
export function crearComercial({ cfg, data, listarOrdenes, ahora = () => new Date() }) {
  const APP = texto(cfg && cfg.APP).toUpperCase();
  const PLANES = (cfg && cfg.PLANES || []).filter(p => texto(p.id) && texto(p.nivel));
  const NIVELES = cfg && cfg.NIVELES || PLANES.map(p => p.nivel);
  if (!APP || !PLANES.length) throw new Error('Configuración comercial incompleta: APP y PLANES.');
  const idsPlanes = PLANES.map(p => p.id);
  const nivelDePlan = Object.fromEntries(PLANES.map(p => [p.id, p.nivel]));
  const verificacionMs = (Number(cfg.VERIFICACION_MIN) || 10) * MINUTO;

  /** Límites de Panel SYS que corresponden a un nivel (base + APP + nivel). */
  function limitesDe(nivel) { return { ...LIMITES_BASE, ...(cfg.LIMITES_EO || {}), ...((cfg.LIMITES_NIVEL || {})[nivel] || {}) }; }
  /** Si la EO no tiene los límites de su nivel, los actualiza (sólo campos de LIMITES_NIVEL). */
  async function sincronizarLimites(eo, nivel) {
    const propios = (cfg.LIMITES_NIVEL || {})[nivel];
    if (!eo || !propios) return eo;
    if (Object.keys(propios).every(k => eo[k] === propios[k])) return eo;
    return data.update(COL.eo, { ...eo, ...propios, fechaActualizacion: ahora() }, OPT).catch(err => { console.error('[sysComercial] límites', err); return eo; });
  }

  /** Planes de esta APP con orden ACTIVE para el miembro. */
  async function planesActivos(memberId) {
    if (!texto(memberId)) return new Set();
    const res = await listarOrdenes({ buyerIds: [memberId], planIds: idsPlanes, orderStatuses: ['ACTIVE'] })
      .catch(err => { console.error('[sysComercial] planes', err); return { orders: [] }; });
    return new Set((res && res.orders || []).filter(o => o.status === 'ACTIVE').map(o => o.planId).filter(id => nivelDePlan[id]));
  }

  /** El nivel más alto entre los planes dados ('' si ninguno). */
  function nivelDe(planes) {
    let mejor = -1;
    for (const id of planes) mejor = Math.max(mejor, NIVELES.indexOf(nivelDePlan[id]));
    return mejor >= 0 ? NIVELES[mejor] : '';
  }

  async function nivelDeMiembro(memberId) { return nivelDe(await planesActivos(memberId)); }

  /** Toda EO de la APP se paga con el plan de su titular. */
  function esComercial(eo) { return !!eo; }
  function esAsistencia(eo, usr) { return !!eo && !!usr && idDe(eo.admSys) === usr._id && idDe(eo.admPrincipal) !== usr._id; }

  async function titularDe(eo) {
    const key = idDe(eo && eo.admPrincipal);
    return key ? data.get(COL.usr, key, OPT).catch(() => null) : null;
  }

  /**
   * ¿La EO puede operar? El titular (admPrincipal) debe tener
   * un plan de la APP vigente. Se consulta Pricing como máximo cada 10 min;
   * entre consultas vale lo guardado en el SCaD_USR del titular.
   */
  async function vigenciaEO(eo, { forzar = false } = {}) {
    if (!eo || eo.activo === false) return false;
    const t = await titularDe(eo);
    if (!t || t.activo === false || !t.memberId) return false;
    const ultima = t.ultimaVerificacionAcceso ? new Date(t.ultimaVerificacionAcceso).getTime() : 0;
    if (!forzar && ultima && ahora().getTime() - ultima < verificacionMs) return t.activoPricing === true;
    const planes = await planesActivos(t.memberId);
    const vigente = planes.size > 0;
    if (vigente) await sincronizarLimites(eo, nivelDe(planes));
    await data.update(COL.usr, { ...t, activoPricing: vigente, ultimaVerificacionAcceso: ahora() }, OPT).catch(() => null);
    return vigente;
  }

  /** Nivel con el que opera la EO: el plan vigente del titular, o el de cortesía ('' si no hay). */
  async function nivelEO(eo) {
    const t = await titularDe(eo);
    return t && t.activo !== false && t.memberId ? nivelDeMiembro(t.memberId) : '';
  }

  /** EO activas de la APP donde el miembro es titular (admPrincipal). */
  async function eosComoTitular(memberId) {
    const usrs = (await data.query(COL.usr).eq('app', APP).eq('activo', true).eq('memberId', memberId).limit(LIMITE).find(OPT)).items;
    if (!usrs.length) return [];
    const eos = (await data.query(COL.eo).eq('app', APP).hasSome('codigoContexto', usrs.map(u => texto(u.enteOperador))).limit(LIMITE).find(OPT)).items;
    return eos.filter(e => e.activo !== false && usrs.some(u => u._id === idDe(e.admPrincipal)));
  }

  async function todos(q) {
    let r = await q.limit(LIMITE).find(OPT);
    const out = [...r.items];
    while (r.hasNext()) { r = await r.next(); out.push(...r.items); }
    return out;
  }

  /** null si el miembro tiene un plan de la APP activo; si no, cuándo terminó su última orden. */
  async function finDeServicio(memberId, eo) {
    const res = await listarOrdenes({ buyerIds: [memberId], planIds: idsPlanes })
      .catch(err => { console.error('[sysComercial] órdenes', err); return null; });
    if (!res) return null; // sin respuesta de Pricing: no se decide nada
    const ords = res.orders || [];
    if (ords.some(o => o.status === 'ACTIVE')) return null;
    const fechas = ords.map(o => new Date(o.endDate || o.updatedDate || o._updatedDate || 0).getTime()).filter(t => t > 0);
    const alta = eo && eo.fechaAlta ? new Date(eo.fechaAlta).getTime() : 0;
    return new Date(fechas.length ? Math.max(...fechas) : alta);
  }

  /** EO comerciales activas cuyo titular lleva `dias` o más sin plan vigente. */
  async function eosVencidas(dias = 30) {
    const limite = ahora().getTime() - dias * DIA;
    const eos = await todos(data.query(COL.eo).eq('app', APP).eq('activo', true));
    const out = [];
    for (const eo of eos) {
      const t = await titularDe(eo);
      if (!t || !t.memberId) continue; // sin titular identificable no se decide nada
      const fin = await finDeServicio(t.memberId, eo);
      if (fin && fin.getTime() <= limite) out.push(eo);
    }
    return out;
  }

  /** Desactiva la EO y todos sus usuarios de la APP (no se borran). */
  async function desactivarEO(eo, motivo = MOTIVO_VENCIDO) {
    const fecha = ahora();
    const usrs = await todos(data.query(COL.usr).eq('app', APP).eq('enteOperador', eo.codigoContexto).eq('activo', true));
    for (const u of usrs) await data.update(COL.usr, { ...u, activo: false, fechaBaja: fecha, fechaActualizacion: fecha }, OPT);
    return data.update(COL.eo, { ...eo, activo: false, fechaBaja: fecha, motivoBaja: motivo, fechaActualizacion: fecha }, OPT);
  }

  /** EO que este miembro tuvo como titular y se desactivó por plan vencido. */
  async function eoReactivable(memberId) {
    const usrs = await todos(data.query(COL.usr).eq('app', APP).eq('memberId', memberId).eq('activo', false));
    if (!usrs.length) return null;
    const eos = await todos(data.query(COL.eo).eq('app', APP).hasSome('codigoContexto', usrs.map(u => texto(u.enteOperador))));
    const eo = eos.find(e => e.activo === false && e.motivoBaja === MOTIVO_VENCIDO && usrs.some(u => u._id === idDe(e.admPrincipal)));
    return eo ? { eo, usr: usrs.find(u => u._id === idDe(eo.admPrincipal)) } : null;
  }

  /** Reactiva la EO y los usuarios que se desactivaron con ella (sin historial previo). */
  async function reactivarEO(previa) {
    const fecha = ahora();
    const baja = previa.eo.fechaBaja ? new Date(previa.eo.fechaBaja).getTime() : null;
    const usrs = await todos(data.query(COL.usr).eq('app', APP).eq('enteOperador', previa.eo.codigoContexto).eq('activo', false));
    let titular = null;
    for (const u of usrs) {
      const juntos = baja !== null && u.fechaBaja && Math.abs(new Date(u.fechaBaja).getTime() - baja) < MINUTO;
      if (!juntos && u._id !== previa.usr._id) continue;
      const act = await data.update(COL.usr, { ...u, activo: true, fechaBaja: null, fechaActualizacion: fecha,
        ...(u._id === previa.usr._id ? { activoPricing: true, ultimaVerificacionAcceso: fecha } : {}) }, OPT);
      if (u._id === previa.usr._id) titular = act;
    }
    const eo = await data.update(COL.eo, { ...previa.eo, ...((cfg.LIMITES_NIVEL || {})[previa.nivel] || {}), activo: true, fechaBaja: null, motivoBaja: '', fechaActualizacion: fecha }, OPT);
    return { eo, usr: titular || previa.usr };
  }

  /**
   * Registro de empresa por autoservicio (titular con plan vigente y sin EO).
   * Si ya tuvo una EO desactivada por plan vencido, se reactiva esa misma.
   * @param {{memberId:string, loginEmail:string}} ident  desde la sesión de Wix
   * @param {{nombre:string, corto?:string, nombrePersona:string, apellidoPaterno:string,
   *          apellidoMaterno:string, nombreVisible:string, telefono?:string}} datos
   */
  async function registrarEO(ident, datos) {
    const memberId = texto(ident && ident.memberId);
    const email = texto(ident && ident.loginEmail).toLowerCase();
    if (!memberId) throw falla('NOAUTH', 'Inicia sesión en el sitio.');
    const planes = await planesActivos(memberId);
    if (!planes.size) throw falla('SIN_PLAN', 'Para registrar tu empresa necesitas un plan vigente de esta aplicación.');
    if ((await eosComoTitular(memberId)).length) throw falla('DATOS', 'Tu cuenta ya tiene una empresa registrada en esta aplicación.');
    const previa = await eoReactivable(memberId);
    if (previa) return { ...(await reactivarEO({ ...previa, nivel: nivelDe(planes) })), nivel: nivelDe(planes), reactivada: true };

    const d = /** @type {any} */ (datos || {});
    const nombre = texto(d.nombre).slice(0, 80);
    const persona = {
      nombre: texto(d.nombrePersona).slice(0, 60),
      apellidoPaterno: texto(d.apellidoPaterno).slice(0, 60),
      apellidoMaterno: texto(d.apellidoMaterno).slice(0, 60),
      nombreVisible: texto(d.nombreVisible).slice(0, 60),
      telefono: texto(d.telefono).replace(/[^\d+]/g, '').slice(0, 15)
    };
    if (nombre.length < 2) throw falla('DATOS', 'Escribe el nombre de la empresa.');
    if (!persona.nombre || !persona.apellidoPaterno || !persona.apellidoMaterno || !persona.nombreVisible) {
      throw falla('DATOS', 'Completa nombre, apellidos y nombre de presentación.');
    }

    const corto = await codigoClienteLibre(texto(d.corto) || nombre);
    const codigoEO = await siguienteCodigo(COL.eo, 'codigoEO', /^EO(\d+)$/, 'EO', 3);
    const contextoEO = `${codigoEO}-${APP}-${corto}`;
    const fecha = ahora();

    // 1) USR titular (primero el USR, como en SYS)
    const codigoUSR = await siguienteCodigo(COL.usr, 'codigoUSR', /^USR(\d+)$/, 'USR', 4);
    const usr = await data.insert(COL.usr, nuevoUsr({
      codigoUSR, contextoEO, memberId, email, ...persona, roles: ['USU', 'ADM'], activoPricing: true, ahora: fecha
    }), OPT);

    // 2) Asistencia SYS (silenciosa). Si el titular es la propia cuenta SYS, es la misma.
    let admSys = usr._id;
    const A = ASISTENCIA_SYS;
    if (A.memberId && A.memberId !== memberId) {
      const codigoSys = await siguienteCodigo(COL.usr, 'codigoUSR', /^USR(\d+)$/, 'USR', 4);
      const sys = await data.insert(COL.usr, nuevoUsr({
        codigoUSR: codigoSys, contextoEO, memberId: A.memberId, email: A.email,
        nombre: A.nombre, apellidoPaterno: A.apellidoPaterno, apellidoMaterno: A.apellidoMaterno,
        nombreVisible: A.nombreVisible, telefono: A.telefono, roles: ['USU', 'ADM'], activoPricing: false, ahora: fecha
      }), OPT);
      admSys = sys._id;
    }

    // 3) EO con los datos mínimos de Panel SYS
    const eo = await data.insert(COL.eo, {
      app: APP, codigoEO, codigoCliente: corto, codigoContexto: contextoEO,
      nombre, nombreVisible: nombre, activo: true, localizable: false,
      // Política de acceso de USR (SYS): controlado por código y registro directo; los USR no pagan.
      modoAcceso: 'CONTROLADO', accesoPricing: false, pricingPlanIds: [],
      accesoCodigo: true, accesoDirecto: true,
      codigoAcceso: await codigoLocalizacionLibre(), // CÓDIGO DE LOCALIZACIÓN (no autoriza: lo hace el código individual)
      ...limitesDe(nivelDe(planes)),
      carpetaAvataresId: '', carpetaEvidenciasId: '',
      admPrincipal: usr._id, admSys, fechaAlta: fecha, fechaBaja: null, fechaActualizacion: fecha
    }, OPT);

    return { eo, usr, nivel: nivelDe(planes) };
  }

  function nuevoUsr(p) {
    const nombreCompleto = [p.nombre, p.apellidoPaterno, p.apellidoMaterno].filter(Boolean).join(' ');
    return {
      app: APP, enteOperador: p.contextoEO, codigoUSR: p.codigoUSR,
      codigoContexto: `${p.codigoUSR}-${APP}-${p.contextoEO}`,
      memberId: p.memberId || '', email: p.email || '',
      nombre: p.nombre || '', apellidoPaterno: p.apellidoPaterno || '', apellidoMaterno: p.apellidoMaterno || '',
      nombreCompleto: nombreCompleto || p.nombre || '', nombreVisible: p.nombreVisible || p.nombre || '',
      telefono: p.telefono || '', roles: p.roles, activo: true, activoCodigo: false,
      activoPricing: !!p.activoPricing, fechaAlta: p.ahora, fechaBaja: null,
      fechaActualizacion: p.ahora, ultimaVerificacionAcceso: p.memberId ? p.ahora : null
    };
  }

  /** Código de localización único (8 caracteres, sin 0/O/1/I para dictarlo sin errores). */
  async function codigoLocalizacionLibre() {
    const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let i = 0; i < 20; i++) {
      let c = '';
      for (let j = 0; j < 8; j++) c += ABC[Math.floor(Math.random() * ABC.length)];
      const r = await data.query(COL.eo).eq('codigoAcceso', c).limit(1).find(OPT);
      if (!r.items.length) return c;
    }
    throw falla('DATOS', 'No se pudo generar el código de localización. Intenta de nuevo.');
  }

  async function siguienteCodigo(col, campo, patron, prefijo, digitos) {
    let r = await data.query(col).isNotEmpty(campo).limit(LIMITE).find(OPT);
    let max = 0;
    for (;;) {
      r.items.forEach(it => { const m = texto(it[campo]).match(patron); if (m) max = Math.max(max, Number(m[1])); });
      if (!r.hasNext()) break;
      r = await r.next();
    }
    return prefijo + String(max + 1).padStart(digitos, '0');
  }

  async function codigoClienteLibre(base) {
    let c = texto(base).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
    if (c.length < 2) c = 'EMP';
    const usados = new Set((await data.query(COL.eo).eq('app', APP).limit(LIMITE).find(OPT)).items.map(e => texto(e.codigoCliente)));
    if (!usados.has(c)) return c;
    for (let i = 2; i < 100; i++) { const x = c.slice(0, 8) + i; if (!usados.has(x)) return x; }
    return c.slice(0, 6) + Date.now().toString(36).slice(-4).toUpperCase();
  }

  return {
    APP, idsPlanes, planesActivos, nivelDe, nivelDeMiembro, esComercial, esAsistencia,
    vigenciaEO, nivelEO, eosComoTitular, registrarEO, limitesDe, sincronizarLimites, eoReactivable, eosVencidas, desactivarEO, finDeServicio
  };
}
