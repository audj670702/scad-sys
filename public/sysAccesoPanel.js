// =====================================================
// public/sysAccesoPanel.js · v0.1.1
// SCaD SYS · GESTIÓN DE ACCESO y GESTIÓN DE USUARIOS de la EO
// Conexión de las pantallas HTML SYS con cualquier Panel ADM EO (Velo)
// =====================================================
// Pantallas: los mismos HTML genéricos del panel NEXUS
//   "SCaD · Gestión de acceso"   (source SCAD_NEXUS_ACCESS_CODES)
//   "SCaD · Gestión de usuarios" (source SCAD_PAEO_USERS)
// Este módulo reproduce la conexión de la página NEXUS_Panel v0.9.22 con la
// app como parámetro, para que cualquier panel SYS la reutilice sin duplicarla.
// Toda la autorización ocurre en backend/sys.web (scadRequireEOAdmin).
//
// Uso en la página del panel:
//   import { sysAccesoConectarPanel, sysUsuariosConectarPanel } from 'public/sysAccesoPanel';
//   const acceso = sysAccesoConectarPanel({
//     html: $w('#htmlAcceso'), app: 'GESTION',
//     contexto: async () => ({ codigoEO }),   // valida la sesión ADM; lanza error si no aplica
//     alInicio: () => { ... }                 // mensaje HOME (botón "← Panel")
//   });
//   const usuarios = sysUsuariosConectarPanel({ html: $w('#htmlUsuarios'), app: 'GESTION', contexto, alInicio });
//   acceso.recargar(); usuarios.recargar();   // al mostrar cada pantalla
//
// Gestión de acceso · HTML -> Velo: INIT · SAVE_POLICY · SAVE_PRICING · GENERATE · REVOKE
//                                   OPEN_PREALTA · CLOSE_PREALTA · PREALTA_SAVE · HOME
//                     Velo -> HTML: CONTEXT · POLICY_SAVED · PRICING_SAVED · GENERATED
//                                   UPDATED · PREALTA_SAVED · ERROR
// Gestión de usuarios · HTML -> Velo: INIT · SET_ACTIVE · SET_CODE_ACCESS · SET_ROLES
//                                     SAVE_ROLE_LABELS · HOME
//                       Velo -> HTML: CONTEXT · UPDATED · ROLE_LABELS_SAVED · ERROR
// =====================================================

import {
   sysResolveEOAdminContext,
   sysListAccessCodes,
   sysGenerateAccessCode,
   sysRevokeAccessCode,
   sysGetEOPricingConfig,
   sysSaveEOPricingConfig,
   sysGetEOAccessPolicy,
   sysSaveEOAccessPolicy,
   sysPreRegisterEOUser,
   sysListEOUsers,
   sysSetEOUserCodeAccess,
   sysSetEOUserActive,
   sysSetEOUserRoles,
   sysGetEORoleLabels,
   sysSaveEORoleLabels
} from 'backend/sys.web';

const ACCESS_HTML = 'SCAD_NEXUS_ACCESS_CODES';
const ACCESS_VELO = 'SCAD_NEXUS_ACCESS_CODES_VELO';
const USERS_HTML = 'SCAD_PAEO_USERS';
const USERS_VELO = 'SCAD_PAEO_USERS_VELO';

const txt = v => String(v ?? '').trim();
const lista = v => Array.isArray(v) ? v : [];
const entero = v => Number.isInteger(v) ? v : null;

function capacidadDe(eo = {}) {
   return {
      modalidad: eo.usuariosIlimitados === true ? 'LIBRE' : 'LIMITADO',
      usuariosIlimitados: eo.usuariosIlimitados === true,
      limiteUsuarios: entero(eo.limiteUsuarios),
      usuariosActivos: entero(eo.usuariosActivos) ?? 0,
      usuariosDisponibles: entero(eo.usuariosDisponibles),
      usuariosExcedentes: entero(eo.usuariosExcedentes) ?? 0,
      porcentajeCapacidadUsuarios: Number.isFinite(eo.porcentajeCapacidadUsuarios) ? eo.porcentajeCapacidadUsuarios : null,
      estadoCapacidadUsuarios: txt(eo.estadoCapacidadUsuarios) || 'SIN_CONFIGURAR'
   };
}

/**
 * Contexto administrativo vigente de la EO (SYS valida la sesión Wix en cada llamada).
 * @param {string} app
 * @param {() => Promise<{ codigoEO: string }>} contexto
 */
async function eoAdmin(app, contexto) {
   const c = await contexto();
   const codigoEO = txt(c?.codigoEO);
   if (!codigoEO) throw new Error('No se resolvió una sesión administrativa con contexto EO activo.');
   const r = /** @type {any} */ (await sysResolveEOAdminContext({ app, codigoEO }));
   if (!r?.ok || r.autorizado !== true || !r.eo) {
      throw new Error(r?.mensaje || 'No tienes autorización para administrar esta Empresa Operadora.');
   }
   const eo = r.eo;
   return {
      codigoEO,
      eo: { codigoEO, nombre: txt(eo.nombre), nombreVisible: txt(eo.nombreVisible || eo.nombre) },
      currentAdmin: {
         usrId: txt(eo.usrId),
         roles: lista(eo.roles),
         esAdmPrincipal: eo.esAdmPrincipal === true,
         esAdmSys: eo.esAdmSys === true
      },
      capacidadUsuarios: capacidadDe(eo)
   };
}

function conectar(html, sourceHtml, sourceVelo, tag, acciones, alInicio) {
   const post = (type, payload = {}) => {
      try { html.postMessage({ source: sourceVelo, type, payload }); }
      catch (error) { console.error(`${tag} | post:`, error); }
   };
   let ocupado = false;
   html.onMessage(async event => {
      const message = event?.data || {};
      if (message.source !== sourceHtml) return;
      const action = txt(message.action);
      const payload = message.payload || {};
      try {
         if (action === 'HOME') { if (alInicio) await alInicio(); return; }
         const fn = /** @type {any} */ (acciones)[action];
         if (!fn) { console.warn(`${tag} | mensaje no reconocido:`, message); return; }
         if (fn.exclusivo) {
            if (ocupado) return;
            ocupado = true;
         }
         try { await fn(payload, post); }
         finally { if (fn.exclusivo) ocupado = false; }
      } catch (error) {
         console.error(tag, action, error);
         post('ERROR', { mensaje: error?.message || `La operación ${action || 'solicitada'} falló sin devolver una causa específica.` });
      }
   });
   return post;
}

const exclusivo = fn => Object.assign(fn, { exclusivo: true });

// =====================================================
// GESTIÓN DE ACCESO · forma de registro, planes, códigos y registro directo
// =====================================================
/**
 * @param {{ html: any, app: string, contexto: () => Promise<{ codigoEO: string }>, alInicio?: () => any, etiqueta?: string }} opciones
 */
export function sysAccesoConectarPanel({ html, app, contexto, alInicio, etiqueta = 'Panel' }) {
   const APP = txt(app).toUpperCase();
   const tag = `${etiqueta} | Gestión de acceso`;
   /** @type {(type: string, payload?: any) => void} */
   let post = () => {};

   async function codigos(codigoEO) {
      const r = /** @type {any} */ (await sysListAccessCodes({ app: APP, codigoEO, limit: 250 }));
      if (!r?.ok) throw new Error(r?.mensaje || 'No fue posible cargar los códigos.');
      return lista(r.items);
   }

   async function enviarContexto() {
      const ctx = await eoAdmin(APP, contexto);
      const [items, pricing, policy] = await Promise.all([
         codigos(ctx.codigoEO),
         /** @type {Promise<any>} */ (sysGetEOPricingConfig({ app: APP, codigoEO: ctx.codigoEO })),
         /** @type {Promise<any>} */ (sysGetEOAccessPolicy({ app: APP, codigoEO: ctx.codigoEO }))
      ]);
      if (!pricing?.ok) throw new Error(pricing?.mensaje || 'No fue posible cargar la configuración de Plan de pago.');
      if (!policy?.ok) throw new Error(policy?.mensaje || 'No fue posible cargar la política de acceso.');
      post('CONTEXT', {
         eo: ctx.eo,
         items,
         pricing: { plans: lista(pricing.plans), selectedPlanIds: lista(pricing.selectedPlanIds) },
         policy: policy.policy || { modoAcceso: 'SIN_CONFIGURAR', accesoPricing: false, accesoCodigo: false, accesoDirecto: false },
         capacidadUsuarios: ctx.capacidadUsuarios
      });
   }

   const acciones = {
      INIT: enviarContexto,
      OPEN_PREALTA: async () => {},
      CLOSE_PREALTA: async () => {},

      GENERATE: exclusivo(async p => {
         const { codigoEO } = await eoAdmin(APP, contexto);
         const r = /** @type {any} */ (await sysGenerateAccessCode({ app: APP, codigoEO, referencia: txt(p.referencia) }));
         if (!r?.ok) throw new Error(r?.mensaje || 'No fue posible generar el código.');
         post('GENERATED', { codigo: r.codigo, items: await codigos(codigoEO) });
         await enviarContexto();
      }),

      REVOKE: exclusivo(async p => {
         const id = txt(p.id);
         if (!id) throw new Error('Código no especificado.');
         const { codigoEO } = await eoAdmin(APP, contexto);
         const r = /** @type {any} */ (await sysRevokeAccessCode({ id }));
         if (!r?.ok) throw new Error(r?.mensaje || 'No fue posible revocar el código.');
         post('UPDATED', { mensaje: r.mensaje || 'Código revocado.', items: await codigos(codigoEO) });
         await enviarContexto();
      }),

      SAVE_POLICY: exclusivo(async p => {
         const { codigoEO } = await eoAdmin(APP, contexto);
         const pedido = {
            modoAcceso: txt(p.modoAcceso || 'SIN_CONFIGURAR').toUpperCase(),
            accesoPricing: p.accesoPricing === true,
            accesoCodigo: p.accesoCodigo === true,
            accesoDirecto: p.accesoDirecto === true
         };
         const r = /** @type {any} */ (await sysSaveEOAccessPolicy({ app: APP, codigoEO, ...pedido }));
         if (!r?.ok) throw new Error(r?.mensaje || 'No fue posible guardar la configuración de registro.');
         const v = /** @type {any} */ (await sysGetEOAccessPolicy({ app: APP, codigoEO }));
         if (!v?.ok || !v.policy) throw new Error(v?.mensaje || 'La configuración se envió, pero no pudo verificarse en SCaD_EO.');
         const guardado = {
            modoAcceso: txt(v.policy.modoAcceso || 'SIN_CONFIGURAR').toUpperCase(),
            accesoPricing: v.policy.accesoPricing === true,
            accesoCodigo: v.policy.accesoCodigo === true,
            accesoDirecto: v.policy.accesoDirecto === true
         };
         const controlado = pedido.modoAcceso === 'CONTROLADO';
         const igual = guardado.modoAcceso === pedido.modoAcceso &&
            guardado.accesoPricing === (controlado && pedido.accesoPricing) &&
            guardado.accesoCodigo === (controlado && pedido.accesoCodigo) &&
            guardado.accesoDirecto === pedido.accesoDirecto;
         if (!igual) throw new Error('La configuración no quedó registrada en SCaD_EO.');
         post('POLICY_SAVED', { mensaje: 'Configuración guardada.', policy: guardado });
         await enviarContexto();
      }),

      SAVE_PRICING: exclusivo(async p => {
         const { codigoEO } = await eoAdmin(APP, contexto);
         const planIds = lista(p.planIds).map(txt).filter(Boolean);
         const r = /** @type {any} */ (await sysSaveEOPricingConfig({ app: APP, codigoEO, planIds }));
         if (!r?.ok) throw new Error(r?.mensaje || 'No fue posible guardar los planes de acceso.');
         post('PRICING_SAVED', { mensaje: r.mensaje || 'Planes de acceso actualizados.', plans: lista(r.plans), selectedPlanIds: lista(r.selectedPlanIds) });
         await enviarContexto();
      }),

      // Registro directo (pre-alta): crea el SCaD_USR previo por correo, inactivo y sin memberId.
      PREALTA_SAVE: exclusivo(async p => {
         const { codigoEO } = await eoAdmin(APP, contexto);
         const r = /** @type {any} */ (await sysPreRegisterEOUser({
            app: APP,
            codigoEO,
            nombre: txt(p.nombre),
            apellidoPaterno: txt(p.apellidoPaterno),
            apellidoMaterno: txt(p.apellidoMaterno),
            nombreVisible: txt(p.nombreVisible),
            telefono: txt(p.telefono),
            email: txt(p.email).toLowerCase()
         }));
         if (!r?.ok) {
            post('PREALTA_SAVED', { ok: false, mensaje: r?.mensaje || 'No fue posible registrar al usuario.' });
            return;
         }
         post('PREALTA_SAVED', {
            ok: true,
            mensaje: (r.mensaje || 'Usuario registrado.') + ' Actívalo en Gestión de usuarios para que pueda entrar.',
            user: r.user || null
         });
         await enviarContexto();
      })
   };

   post = conectar(html, ACCESS_HTML, ACCESS_VELO, tag, acciones, alInicio);
   return { recargar: () => enviarContexto().catch(error => post('ERROR', { mensaje: error?.message || 'No fue posible cargar Gestión de acceso.' })) };
}

// =====================================================
// GESTIÓN DE USUARIOS · activo, acceso por código, roles y etiquetas
// =====================================================
/**
 * @param {{ html: any, app: string, contexto: () => Promise<{ codigoEO: string }>, alInicio?: () => any, etiqueta?: string }} opciones
 */
export function sysUsuariosConectarPanel({ html, app, contexto, alInicio, etiqueta = 'Panel' }) {
   const APP = txt(app).toUpperCase();
   const tag = `${etiqueta} | Gestión de usuarios`;
   /** @type {(type: string, payload?: any) => void} */
   let post = () => {};

   async function enviarContexto() {
      const ctx = await eoAdmin(APP, contexto);
      const [usuarios, etiquetas] = await Promise.all([
         /** @type {Promise<any>} */ (sysListEOUsers({ app: APP, codigoEO: ctx.codigoEO })),
         /** @type {Promise<any>} */ (sysGetEORoleLabels({ app: APP, codigoEO: ctx.codigoEO }))
            .catch(error => ({ ok: false, mensaje: error?.message || 'No fue posible consultar la configuración de roles.' }))
      ]);
      if (!usuarios?.ok) throw new Error(usuarios?.mensaje || 'No fue posible cargar los usuarios de la EO activa.');
      post('CONTEXT', {
         eo: ctx.eo,
         items: lista(usuarios.items),
         rolesConfigurables: etiquetas?.ok ? lista(etiquetas.roles) : [],
         rolesNativos: etiquetas?.ok ? lista(etiquetas.rolesNativos) : [],
         etiquetasRoles: etiquetas?.ok ? (etiquetas.etiquetas || {}) : {},
         rolesDisponibles: etiquetas?.ok === true,
         errorRoles: etiquetas?.ok ? '' : (etiquetas?.mensaje || 'No se pudo cargar la configuración de roles.'),
         currentAdmin: ctx.currentAdmin,
         capacidadUsuarios: ctx.capacidadUsuarios
      });
   }

   const usrIdDe = (p, que) => {
      const id = txt(p.usrId);
      if (!id) throw new Error(`No se recibió el identificador SYS del usuario ${que}.`);
      return id;
   };

   const acciones = {
      INIT: enviarContexto,

      SET_ACTIVE: async p => {
         const usrId = usrIdDe(p, 'cuyo estado se desea actualizar');
         const { codigoEO } = await eoAdmin(APP, contexto);
         const r = /** @type {any} */ (await sysSetEOUserActive({ app: APP, codigoEO, usrId, activo: p.activo === true }));
         if (!r?.ok) throw new Error(r?.mensaje || 'SYS rechazó la actualización del estado Activo / Inactivo del usuario.');
         post('UPDATED', { mensaje: r.mensaje || 'Estado del usuario actualizado.', user: r.user || null });
         await enviarContexto();
      },

      SET_CODE_ACCESS: async p => {
         const usrId = usrIdDe(p, 'que se desea actualizar');
         const { codigoEO } = await eoAdmin(APP, contexto);
         const r = /** @type {any} */ (await sysSetEOUserCodeAccess({ app: APP, codigoEO, usrId, activoCodigo: p.activoCodigo === true }));
         if (!r?.ok) throw new Error(r?.mensaje || 'SYS rechazó la actualización del acceso por código del usuario.');
         post('UPDATED', { mensaje: r.mensaje || 'Acceso por código actualizado.', user: r.user || null });
      },

      SET_ROLES: async p => {
         const usrId = usrIdDe(p, 'cuyos roles se desean actualizar');
         const { codigoEO } = await eoAdmin(APP, contexto);
         const r = /** @type {any} */ (await sysSetEOUserRoles({ app: APP, codigoEO, usrId, roles: lista(p.roles) }));
         if (!r?.ok) throw new Error(r?.mensaje || 'SYS rechazó la actualización de roles del usuario.');
         post('UPDATED', { mensaje: r.mensaje || 'Roles actualizados.', user: r.user || null });
      },

      SAVE_ROLE_LABELS: async p => {
         const { codigoEO } = await eoAdmin(APP, contexto);
         const r = /** @type {any} */ (await sysSaveEORoleLabels({ app: APP, codigoEO, etiquetas: p.etiquetas || {} }));
         if (!r?.ok) throw new Error(r?.mensaje || 'No se guardaron las etiquetas.');
         post('ROLE_LABELS_SAVED', r);
      }
   };

   post = conectar(html, USERS_HTML, USERS_VELO, tag, acciones, alInicio);
   return { recargar: () => enviarContexto().catch(error => post('ERROR', { mensaje: error?.message || 'No fue posible cargar Gestión de usuarios.' })) };
}