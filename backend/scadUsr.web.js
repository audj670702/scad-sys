// backend/scadUsr.web.js · v0.5.11

    // v0.5.11: registerUsrContext toma la identidad con fieldsets FULL (igual que
    //          getUsrContext) para guardar el correo, y el USR nace con el rol USU.
    //          Antes el USR de la Ficha quedaba sin correo y getUsrContext no lo encontraba.

    // v0.5.10-CORREO-CTX-DIRECTO-FULL

    // GLOBAL USR + GLOBAL EO + CÓDIGOS INDIVIDUALES

    //

    // Colecciones:

    // SCaD_USR

    // SCaD_EO

    // SCaD_CodigosAcceso

    //

    // IMPORTANTE:

    // - SCaD_EO.codigoAcceso = CÓDIGO DE LOCALIZACIÓN de una EO privada.

    //   NO autentica ni autoriza usuarios.

    // - SCaD_CodigosAcceso.codigo = código INDIVIDUAL de autorización.

    // - La vigencia efectiva máxima de un código individual es 15 días.

    // - El backend revalida EO y código antes de persistir.

    // - codigoUSR y codigoContexto son generados por backend.

import wixData from 'wix-data';

import { currentMember } from 'wix-members-backend';

import { orders } from 'wix-pricing-plans-backend';

import { webMethod, Permissions } from 'wix-web-module';

import { randomBytes, createHash } from 'crypto';

const CMS_USR = 'SCaD_USR';

const CMS_EO = 'SCaD_EO';

const CMS_CODIGOS = 'SCaD_CodigosAcceso';

    // SYS AUT transversal · puente temporal Wix -> PWA.

    // Colección requerida: SCaD_AuthBridge

const CMS_AUTH_BRIDGE = 'SCaD_AuthBridge';

const AUTH_BRIDGE_TTL_MS = 2 * 60 * 1000;

const MAX_VIGENCIA_DIAS = 15;

export const getUsrContext = webMethod(
  Permissions.SiteMember,
  async ({ app, enteOperador, codigoContexto, eoId } = {}) => {
    const member = await requireMember();
    const appCode = normalizeApp(app);
    const memberFull = await currentMember.getMember({ fieldsets: ['FULL'] });
    const email = getEmail(memberFull);
    if (!email) {
      return {
        ok: false,
        encontrado: false,
        requiereSeleccionEO: false,
        usuario: null,
        contextos: [],
        mensaje: 'No se pudo obtener el correo de la sesión Wix.'
      };
    }

    let requestedContext = clean(enteOperador || codigoContexto);
    const selectedEOId = clean(eoId);
    let selectedEO = null;
    if (selectedEOId) {
      const eo = await wixData.get(CMS_EO, selectedEOId, { suppressAuth: true });
      if (!eo || eo.activo !== true || clean(eo.app) !== appCode) {
        return {
          ok: false,
          encontrado: false,
          requiereSeleccionEO: false,
          usuario: null,
          contextos: [],
          mensaje: 'La Empresa Operadora seleccionada no está disponible.'
        };
      }
      selectedEO = eo;
      requestedContext = clean(eo.codigoContexto);
      if (!requestedContext) {
        return {
          ok: false,
          encontrado: false,
          requiereSeleccionEO: false,
          usuario: null,
          contextos: [],
          mensaje: 'La Empresa Operadora seleccionada no tiene contexto SYS válido.'
        };
      }
    }

    let emailQuery = wixData.query(CMS_USR)
      .eq('email', email)
      .eq('app', appCode);
    if (requestedContext) {
      emailQuery = emailQuery.eq('enteOperador', requestedContext);
    }
    const emailResult = await emailQuery
      .limit(20)
      .find({ suppressAuth: true });

    if (!emailResult.items.length) {
      return {
        ok: true,
        encontrado: false,
        requiereSeleccionEO: false,
        usuario: null,
        contextos: []
      };
    }
    if (emailResult.items.length > 1) {
      return {
        ok: true,
        encontrado: true,
        requiereSeleccionEO: true,
        usuario: null,
        contextos: await mapUsrContextOptions(emailResult.items, appCode)
      };
    }

    const usr = emailResult.items[0];
    if (usr.activo !== true || clean(usr.memberId)) {
      return {
        ok: true,
        encontrado: true,
        requiereSeleccionEO: false,
        usuario: mapUsr(usr)
      };
    }

    // Para el primer acceso, la EO debe tener habilitado el pre-registro directo.
    // La marca está en SCaD_EO, no en SCaD_USR.
    if (!selectedEO) {
      const eoResult = await wixData.query(CMS_EO)
        .eq('app', appCode)
        .eq('codigoContexto', clean(usr.enteOperador))
        .eq('activo', true)
        .limit(2)
        .find({ suppressAuth: true });
      if (eoResult.items.length !== 1) {
        return {
          ok: false,
          encontrado: true,
          requiereSeleccionEO: false,
          usuario: null,
          contextos: [],
          mensaje: 'No se pudo validar la Operadora del pre-registro.'
        };
      }
      selectedEO = eoResult.items[0];
    }
    if (selectedEO.accesoDirecto !== true) {
      return {
        ok: false,
        encontrado: true,
        requiereSeleccionEO: false,
        usuario: null,
        contextos: [],
        mensaje: 'El pre-registro directo no está habilitado para esta Operadora.'
      };
    }

    // El memberId se incorpora sólo después de resolver el registro activo
    // por correo, APP y EO, y verificar accesoDirecto; no es llave de búsqueda.
    const updated = await wixData.update(
      CMS_USR,
      { ...usr, memberId: member._id, fechaActualizacion: new Date() },
      { suppressAuth: true }
    );
    return {
      ok: true,
      encontrado: true,
      requiereSeleccionEO: false,
      usuario: mapUsr(updated)
    };
  }
);

async function mapUsrContextOptions(items = [], appCode = '') {

const rows = Array.isArray(items) ? items : [];

return Promise.all(

    rows.map(async (item) => {

const contexto = clean(item?.enteOperador || item?.codigoContexto);

let nombreEO = contexto;

if (contexto) {

try {

const eoResult = await wixData.query(CMS_EO)

            .eq('app', appCode)

            .eq('codigoContexto', contexto)

            .limit(1)

            .find({ suppressAuth: true });

if (eoResult.items.length === 1) {

const eo = mapEO(eoResult.items[0]);

            nombreEO = clean(eo.nombreVisible || eo.nombre) || contexto;

          }

        } catch (_) {

          // La resolución del nombre es sólo presentación.

          // No altera ni bloquea el CTX funcional.

        }

      }

return {

        id: item?._id || '',

        enteOperador: contexto,

        codigoContexto: contexto,

        nombreEO,

        activo: item?.activo === true

      };

    })

  );

}

    // =====================================================

    // SYS AUT TRANSVERSAL · CREDENCIAL TEMPORAL

    // =====================================================

    //

    // Contrato:

    // - issueSysAuthBridge() sólo puede ejecutarlo un SiteMember Wix.

    // - memberId se obtiene exclusivamente de currentMember.

    // - El navegador recibe únicamente un token opaco.

    // - consumeSysAuthBridge() valida APP, vigencia y uso único.

    // - El token no se persiste en claro: sólo SHA-256.

    // - No sustituye SCaD_USR ni CTX; sólo acredita la identidad

    //   que SYS AUT ya validó antes de retornar a una PWA.

    // =====================================================

export const issueSysAuthBridge = webMethod(

  Permissions.SiteMember,

async ({ app, enteOperador, codigoContexto } = {}) => {

const member = await requireMember();

const appCode = normalizeApp(app);

const requestedContext = clean(enteOperador || codigoContexto);

let query = wixData.query(CMS_USR)

      .eq('memberId', member._id)

      .eq('app', appCode);

    // MULTI-EO: si SYS AUT ya resolvió la EO, el bridge valida ese contexto exacto.

    // Sin contexto solicitado se conserva el comportamiento previo de contexto único.

if (requestedContext) {

      query = query.eq('enteOperador', requestedContext);

    }

const usrResult = await query

      .limit(2)

      .find({ suppressAuth: true });

if (usrResult.items.length !== 1) {

return {

        ok: false,

        code: usrResult.items.length > 1

          ? 'MULTIPLE_APP_CONTEXTS'

          : 'USR_NOT_FOUND',

        mensaje: usrResult.items.length > 1

          ? 'Se detectó más de un contexto de usuario para esta APP. Selecciona una Empresa Operadora.'

          : requestedContext

            ? 'No existe un contexto de usuario para la Empresa Operadora seleccionada.'

            : 'No existe un contexto de usuario para esta APP.'

      };

    }

const usr = usrResult.items[0];

if (usr?.activo !== true) {

return {

        ok: false,

        code: 'USR_INACTIVE',

        mensaje: 'El acceso del usuario a esta APP no está activo.'

      };

    }

const tokenValue = createOpaqueToken();

const tokenHash = await sha256Hex(tokenValue);

const now = new Date();

const expiresAt = new Date(now.getTime() + AUTH_BRIDGE_TTL_MS);

const resolvedContext = clean(usr.enteOperador);

await wixData.insert(

      CMS_AUTH_BRIDGE,

      {

        tokenHash,

        app: appCode,

        memberId: member._id,

        enteOperador: resolvedContext,

        codigoContexto: resolvedContext,

        usado: false,

        fechaAlta: now,

        fechaVencimiento: expiresAt

      },

      { suppressAuth: true }

    );

return {

      ok: true,

      token: tokenValue,

      expiresAt,

      enteOperador: resolvedContext,

      codigoContexto: resolvedContext

    };

  }

);

export const consumeSysAuthBridge = webMethod(

  Permissions.Anyone,

async ({ app, token: tokenValue } = {}) => {

const appCode = normalizeApp(app);

const rawToken = clean(tokenValue);

if (!rawToken) {

return {

        ok: false,

        code: 'SYS_AUTH_TOKEN_REQUIRED',

        mensaje: 'Falta la credencial SYS AUT.'

      };

    }

const tokenHash = await sha256Hex(rawToken);

const result = await wixData.query(CMS_AUTH_BRIDGE)

      .eq('tokenHash', tokenHash)

      .eq('app', appCode)

      .limit(2)

      .find({ suppressAuth: true });

if (result.items.length !== 1) {

return {

        ok: false,

        code: 'SYS_AUTH_TOKEN_INVALID',

        mensaje: 'La credencial SYS AUT no es válida.'

      };

    }

const item = result.items[0];

const now = new Date();

const expiresAt = toDate(item.fechaVencimiento);

if (item.usado === true) {

return {

        ok: false,

        code: 'SYS_AUTH_TOKEN_USED',

        mensaje: 'La credencial SYS AUT ya fue utilizada.'

      };

    }

if (!expiresAt || now > expiresAt) {

return {

        ok: false,

        code: 'SYS_AUTH_TOKEN_EXPIRED',

        mensaje: 'La credencial SYS AUT ha vencido.'

      };

    }

    // Marcar como usado antes de devolver la identidad.

    item.usado = true;

    item.fechaUso = now;

await wixData.update(

      CMS_AUTH_BRIDGE,

      item,

      { suppressAuth: true }

    );

const resolvedContext = clean(item.enteOperador || item.codigoContexto);

return {

      ok: true,

      app: appCode,

      memberId: clean(item.memberId),

      enteOperador: resolvedContext,

      codigoContexto: resolvedContext

    };

  }

);

export const listPublicEOs = webMethod(

      Permissions.SiteMember,

async ({ app } = {}) => {

await requireMember();

const appCode = normalizeApp(app);

const result = await wixData.query(CMS_EO)

          .eq('app', appCode)

          .eq('activo', true)

          .eq('localizable', true)

          .limit(100)

          .find({ suppressAuth: true });

const items = result.items

          .map(mapEO)

          .sort((a, b) =>

            String(a.nombreVisible || a.nombre).localeCompare(

              String(b.nombreVisible || b.nombre),

              'es',

              { sensitivity: 'base' }

            )

          );

return { ok: true, items };

      }

    );

    // Conservamos el nombre exportado para no romper el Velo publicado.

    // Su función real es LOCALIZAR una EO no pública.

export const resolveEOByAccessCode = webMethod(

      Permissions.SiteMember,

async ({ app, codigo } = {}) => {

await requireMember();

const appCode = normalizeApp(app);

const codigoLocalizacion = clean(codigo);

if (!codigoLocalizacion) {

return {

            ok: false,

            mensaje: 'Ingresa el código de localización.'

          };

        }

const result = await wixData.query(CMS_EO)

          .eq('app', appCode)

          .eq('codigoAcceso', codigoLocalizacion)

          .eq('activo', true)

          .limit(2)

          .find({ suppressAuth: true });

if (result.items.length !== 1) {

return {

            ok: false,

            mensaje: 'Código de localización no válido.'

          };

        }

return {

          ok: true,

          eo: mapEO(result.items[0])

        };

      }

    );

    // Valida un código individual sin consumirlo.

    // La validación definitiva se repite al registrar.

export const validateUsrAccessCode = webMethod(

      Permissions.SiteMember,

async ({ app, codigo } = {}) => {

await requireMember();

const appCode = normalizeApp(app);

const codigoAutorizacion = normalizeAccessCode(codigo);

const validation = await validateIndividualCode({

          appCode,

          codigoAutorizacion

        });

if (!validation.ok) {

return validation;

        }

const eo = await findActiveEOByCode(

          appCode,

          clean(validation.item.enteOperador)

        );

if (!eo) {

return {

            ok: false,

            code: 'EO_INVALID',

            mensaje: 'La Empresa Operadora asociada al código no está disponible.'

          };

        }

return {

          ok: true,

          eo: mapEO(eo),

          fechaVencimiento: validation.item.fechaVencimiento || null

        };

      }

    );

async function getEOPlanOptions(eo) {

const ids = Array.isArray(eo?.pricingPlanIds)

        ? eo.pricingPlanIds.map(clean).filter(Boolean)

        : [];

if (!ids.length) return [];

const result = await wixData.query('PaidPlans/Plans')

        .hasSome('_id', ids)

        .limit(100)

        .find({ suppressAuth: true });

const byId = new Map(

        (result.items || []).map(item => [

          clean(item?._id),

          {

            id: clean(item?._id),

            nombre: clean(item?.name) || 'Plan de pago'

          }

        ])

      );

return ids

        .map(id => byId.get(id))

        .filter(Boolean);

    }

export const validateUsrAdmission = webMethod(

      Permissions.SiteMember,

async (input = {}) => {

await requireMember();

const appCode = normalizeApp(input.app);

const eoId = clean(input.eoId);

if (!eoId) {

return {

            ok: false,

            autorizado: false,

            code: 'EO_REQUIRED',

            mensaje: 'Selecciona una Empresa Operadora.'

          };

        }

const eo = await wixData.get(

          CMS_EO,

          eoId,

          { suppressAuth: true }

        );

if (!eo || eo.activo !== true || clean(eo.app) !== appCode) {

return {

            ok: false,

            autorizado: false,

            code: 'EO_INVALID',

            mensaje: 'La Empresa Operadora seleccionada no está disponible.'

          };

        }

if (eo.localizable !== true) {

const supplied = clean(input.codigoLocalizacion);

const expected = clean(eo.codigoAcceso);

if (!supplied || !expected || supplied !== expected) {

return {

              ok: false,

              autorizado: false,

              code: 'EO_LOCALIZATION_CODE_REQUIRED',

              mensaje: 'El código de Empresa Operadora no es válido.'

            };

          }

        }

const modoAcceso = normalizeAccessMode(eo.modoAcceso);

const accesoPricing =

          modoAcceso === 'CONTROLADO' &&

          eo.accesoPricing === true;

const accesoCodigo =

          modoAcceso === 'CONTROLADO' &&

          eo.accesoCodigo === true;

const planesPago =

          accesoPricing

            ? await getEOPlanOptions(eo)

            : [];

if (modoAcceso === 'SIN_CONFIGURAR') {

return {

            ok: true,

            autorizado: false,

            code: 'ACCESS_NOT_AVAILABLE',

            modoAcceso,

            accesoPlan: false,

            accesoCodigo: false,

            mensaje: ''

          };

        }

if (modoAcceso === 'LIBRE') {

return {

            ok: true,

            autorizado: true,

            via: 'LIBRE',

            modoAcceso,

            accesoPlan: false,

            accesoCodigo: false,

            mensaje: ''

          };

        }

if (!accesoPricing && !accesoCodigo) {

return {

            ok: true,

            autorizado: false,

            code: 'ACCESS_NOT_AVAILABLE',

            modoAcceso,

            accesoPlan: false,

            accesoCodigo: false,

            mensaje: ''

          };

        }

if (accesoPricing) {

const pricing = await validateCurrentMemberPricing(

            eo.pricingPlanIds

          );

if (pricing.ok === true) {

return {

              ok: true,

              autorizado: true,

              via: 'PLAN',

              modoAcceso,

              accesoPlan: true,

              accesoCodigo,

              mensaje: ''

            };

          }

        }

const codigoAutorizacion =

          normalizeAccessCode(input.codigoAutorizacion);

if (accesoCodigo && codigoAutorizacion) {

const eoCode = clean(eo.codigoEO);

const validation = await validateIndividualCode({

            appCode,

            codigoAutorizacion,

            eoCode

          });

if (validation.ok) {

return {

              ok: true,

              autorizado: true,

              via: 'CODIGO',

              modoAcceso,

              accesoPlan: accesoPricing,

              accesoCodigo: true,

              mensaje: ''

            };

          }

return {

            ...validation,

            autorizado: false,

            modoAcceso,

            accesoPlan: accesoPricing,

            accesoCodigo: true,

            planesPago

          };

        }

return {

          ok: true,

          autorizado: false,

          code: accesoCodigo

            ? 'ACCESS_CODE_AVAILABLE'

            : 'PLAN_REQUIRED',

          modoAcceso,

          accesoPlan: accesoPricing,

          accesoCodigo,

          planesPago,

          mensaje: ''

        };

      }

    );

export const registerUsrContext = webMethod(

      Permissions.SiteMember,

async (input = {}) => {

const member = await requireMember();

const appCode = normalizeApp(input.app);

const eoId = clean(input.eoId);

const nombre = clean(input.nombre);

const apellidoPaterno = clean(input.apellidoPaterno);

const apellidoMaterno = clean(input.apellidoMaterno);

const nombreVisible = clean(input.nombreVisible);

const telefono = clean(input.telefono);

if (!nombre || !apellidoPaterno || !apellidoMaterno || !nombreVisible) {

return {

            ok: false,

            mensaje: 'Completa nombre, apellidos y nombre de presentación.'

          };

        }

if (!eoId) {

return {

            ok: false,

            mensaje: 'Selecciona una Empresa Operadora.'

          };

        }

const eo = await wixData.get(

          CMS_EO,

          eoId,

          { suppressAuth: true }

        );

if (!eo || eo.activo !== true || clean(eo.app) !== appCode) {

return {

            ok: false,

            code: 'EO_INVALID',

            mensaje: 'La Empresa Operadora seleccionada no está disponible.'

          };

        }

        // Una EO no localizable sólo puede SELECCIONARSE mediante

        // su código de localización. Esto NO autoriza al usuario.

if (eo.localizable !== true) {

const supplied = clean(

            input.codigoLocalizacion ?? input.codigoAcceso

          );

const expected = clean(eo.codigoAcceso);

if (!supplied || !expected || supplied !== expected) {

return {

              ok: false,

              code: 'EO_LOCALIZATION_CODE_REQUIRED',

              mensaje: 'El código de localización de la Empresa Operadora no es válido.'

            };

          }

        }

const eoCode = clean(eo.codigoEO);

const eoContext = clean(eo.codigoContexto);

if (!eoCode || !eoContext) {

return {

            ok: false,

            code: 'EO_CONTEXT_MISSING',

            mensaje: 'La Empresa Operadora no tiene su contexto global configurado.'

          };

        }

const existente = await wixData.query(CMS_USR)

          .eq('memberId', member._id)

          .eq('app', appCode)

          .eq('enteOperador', eoContext)

          .limit(2)

          .find({ suppressAuth: true });

if (existente.items.length) {

return {

            ok: false,

            code: 'USR_CONTEXT_EXISTS',

            mensaje: 'Ya existe un registro SCaD para esta APP y Empresa Operadora.'

          };

        }

const modoAcceso = normalizeAccessMode(eo.modoAcceso);

const accesoPricing =

          modoAcceso === 'CONTROLADO' &&

          eo.accesoPricing === true;

const accesoCodigo =

          modoAcceso === 'CONTROLADO' &&

          eo.accesoCodigo === true;

if (modoAcceso === 'SIN_CONFIGURAR') {

return {

            ok: false,

            code: 'EO_ACCESS_NOT_CONFIGURED',

            mensaje: 'Esta Empresa Operadora no admite registros nuevos.'

          };

        }

if (

          modoAcceso === 'CONTROLADO' &&

          !accesoPricing &&

          !accesoCodigo

        ) {

return {

            ok: false,

            code: 'EO_ACCESS_METHOD_MISSING',

            mensaje: 'La Empresa Operadora no tiene un método de acceso habilitado.'

          };

        }

const codigoAutorizacion =

          normalizeAccessCode(input.codigoAutorizacion);

let codigoItem = null;

let activoPricing = false;

let activoCodigo = false;

if (modoAcceso === 'LIBRE') {

          // Registro libre autorizado por política de la EO.

        } else {

if (codigoAutorizacion) {

if (!accesoCodigo) {

return {

                ok: false,

                code: 'ACCESS_CODE_NOT_ENABLED',

                mensaje: 'Esta Empresa Operadora no admite acceso por código.'

              };

            }

const validation = await validateIndividualCode({

              appCode,

              codigoAutorizacion,

              eoCode

            });

if (!validation.ok) {

return validation;

            }

            codigoItem = validation.item;

            activoCodigo = true;

          }

if (!activoCodigo && accesoPricing) {

const pricing = await validateCurrentMemberPricing(

              eo.pricingPlanIds

            );

            activoPricing = pricing.ok === true;

          }

if (!activoCodigo && !activoPricing) {

return {

              ok: false,

              code: 'EO_ACCESS_REQUIRED',

              mensaje:

                accesoCodigo && accesoPricing

                  ? 'Necesitas una suscripción vigente o un código de acceso válido.'

                  : accesoCodigo

                    ? 'Ingresa un código de acceso válido.'

                    : 'No tienes una suscripción vigente para esta Empresa Operadora.'

            };

          }

        }

const activo =

          modoAcceso === 'LIBRE' ||

          activoPricing ||

          activoCodigo;

const sequence = await nextUsrSequence();

const codigoUSR = `USR${String(sequence).padStart(4, '0')}`;

const codigoContexto =

          `USR-${appCode}-${eoCode}-${String(sequence).padStart(4, '0')}`;

const now = new Date();

// v0.5.11: FULL para obtener loginEmail (PUBLIC no lo incluye).

const memberFull = await currentMember.getMember({ fieldsets: ['FULL'] });

const identity = getMemberIdentity(memberFull);

const item = {

          codigoUSR,

          codigoContexto,

          memberId: member._id,

          app: appCode,

          // Se conserva exactamente el modelo v0.2.0 publicado:

          // SCaD_USR.enteOperador almacena codigoContexto de SCaD_EO.

          enteOperador: eoContext,

          nombre,

          apellidoPaterno,

          apellidoMaterno,

          nombreCompleto:

            [nombre, apellidoPaterno, apellidoMaterno]

              .filter(Boolean)

              .join(' '),

          nombreVisible,

          email: identity.email,

          telefono,

          avatar: identity.avatar || undefined,

          activoPricing,

          activoCodigo,

          activo,

          fechaAlta: now,

          fechaBaja: activo ? null : now,

          fechaActualizacion: now,

          ultimaVerificacionAcceso: now,

          roles: ['USU']

        };

const inserted = await wixData.insert(

          CMS_USR,

          item,

          { suppressAuth: true }

        );

if (codigoItem) {

try {

            codigoItem.usado = true;

            codigoItem.activo = false;

            codigoItem.memberIdUso = member._id;

            codigoItem.fechaUso = now;

await wixData.update(

              CMS_CODIGOS,

              codigoItem,

              { suppressAuth: true }

            );

          } catch (consumeError) {

            // Compensación: si el código no puede consumirse, eliminamos

            // el USR recién creado para evitar autorización duplicable.

try {

await wixData.remove(

                CMS_USR,

                inserted._id,

                { suppressAuth: true }

              );

            } catch (rollbackError) {

              console.error(

                'SCaD_USR rollback failed after access-code consumption error',

                {

                  usrId: inserted?._id,

                  codeId: codigoItem?._id,

                  consumeError: String(consumeError),

                  rollbackError: String(rollbackError)

                }

              );

throw new Error(

                'El registro quedó en estado inconsistente y requiere revisión administrativa.'

              );

            }

throw new Error(

              'No fue posible consumir el código de acceso. Intenta nuevamente.'

            );

          }

        }

return {

          ok: true,

          mensaje: 'Registro guardado.',

          usuario: mapUsr(inserted)

        };

      }

    );

async function validateIndividualCode({

      appCode,

      codigoAutorizacion,

      eoCode = ''

    }) {

if (!codigoAutorizacion) {

return {

          ok: false,

          code: 'ACCESS_CODE_REQUIRED',

          mensaje: 'Ingresa el código de acceso.'

        };

      }

let query = wixData.query(CMS_CODIGOS)

        .eq('codigo', codigoAutorizacion)

        .eq('app', appCode)

        .eq('activo', true)

        .eq('usado', false);

if (eoCode) {

        query = query.eq('enteOperador', eoCode);

      }

const result = await query

        .limit(2)

        .find({ suppressAuth: true });

if (result.items.length !== 1) {

return {

          ok: false,

          code: 'ACCESS_CODE_INVALID',

          mensaje: 'El código de acceso no es válido.'

        };

      }

const item = result.items[0];

const now = new Date();

const fechaAlta = toDate(item.fechaAlta);

const fechaVencimiento = toDate(item.fechaVencimiento);

if (!fechaAlta || !fechaVencimiento) {

return {

          ok: false,

          code: 'ACCESS_CODE_DATES_INVALID',

          mensaje: 'El código de acceso tiene una vigencia inválida.'

        };

      }

const limiteSistema = addDays(fechaAlta, MAX_VIGENCIA_DIAS);

const vencimientoEfectivo =

        fechaVencimiento < limiteSistema

          ? fechaVencimiento

          : limiteSistema;

if (now > vencimientoEfectivo) {

return {

          ok: false,

          code: 'ACCESS_CODE_EXPIRED',

          mensaje: 'El código de acceso ha vencido.'

        };

      }

return {

        ok: true,

        item

      };

    }

async function findActiveEOByCode(appCode, eoCode) {

if (!eoCode) return null;

const result = await wixData.query(CMS_EO)

        .eq('app', appCode)

        .eq('codigoEO', eoCode)

        .eq('activo', true)

        .limit(2)

        .find({ suppressAuth: true });

return result.items.length === 1

        ? result.items[0]

        : null;

    }

async function requireMember() {

const member = await currentMember.getMember();

if (!member?._id) {

throw new Error('Debes iniciar sesión para continuar.');

      }

return member;

    }

function normalizeApp(value) {

const app = clean(value).toUpperCase();

if (!app) {

throw new Error('APP requerida para este flujo.');

      }

return app;

    }

async function nextUsrSequence() {

let skip = 0;

const pageSize = 1000;

let max = 0;

let hasMore = true;

while (hasMore) {

const result = await wixData.query(CMS_USR)

          .skip(skip)

          .limit(pageSize)

          .find({ suppressAuth: true });

for (const item of result.items) {

const match = clean(item.codigoUSR).match(/^USR(\d+)$/i);

if (!match) continue;

const n = Number(match[1]);

if (Number.isFinite(n) && n > max) {

            max = n;

          }

        }

        hasMore = result.items.length === pageSize;

        skip += pageSize;

      }

return max + 1;

    }

function getMemberIdentity(member) {

return {

        email: getEmail(member),

        avatar:

          member?.profile?.photo?.url ||

          member?.profile?.photo ||

          member?.profile?.profilePhoto?.url ||

          member?.profile?.profilePhoto ||

          ''

      };

    }

function getEmail(member) {

if (member?.loginEmail) {

return clean(member.loginEmail);

      }

const emails = member?.contactDetails?.emails || [];

if (!Array.isArray(emails) || !emails.length) {

return '';

      }

const first = emails[0];

return clean(

typeof first === 'string'

          ? first

          : first?.email || first?.value || ''

      );

    }

function mapEO(item) {

return {

        id: item?._id || '',

        codigoEO: clean(item?.codigoEO),

        codigoContexto: clean(item?.codigoContexto),

        codigoCliente: clean(item?.codigoCliente),

        app: clean(item?.app),

        nombre: clean(item?.nombre),

        nombreVisible: clean(item?.nombreVisible) || clean(item?.nombre),

        localizable: item?.localizable === true,

        modoAcceso: normalizeAccessMode(item?.modoAcceso),

        accesoPricing: item?.accesoPricing === true,

        accesoCodigo: item?.accesoCodigo === true,

        pricingPlanIds: Array.isArray(item?.pricingPlanIds)

          ? item.pricingPlanIds.map(clean).filter(Boolean)

          : [],

        activo: item?.activo === true

      };

    }

function mapUsr(item) {

return {

        id: item?._id || '',

        codigoUSR: clean(item?.codigoUSR),

        codigoContexto: clean(item?.codigoContexto),

        memberId: clean(item?.memberId),

        app: clean(item?.app),

        enteOperador: clean(item?.enteOperador),

        nombreCompleto: clean(item?.nombreCompleto),

        nombreVisible: clean(item?.nombreVisible),

        email: clean(item?.email),

        telefono: clean(item?.telefono),

        avatar: item?.avatar || '',

        activoPricing: item?.activoPricing === true,

        activoCodigo: item?.activoCodigo === true,

        activo: item?.activo === true

      };

    }

function normalizeAccessMode(value) {

const mode = clean(value).toUpperCase();

if (

        mode === 'CONTROLADO' ||

        mode === 'LIBRE'

      ) {

return mode;

      }

return 'SIN_CONFIGURAR';

    }

async function validateCurrentMemberPricing(planIds = []) {

const allowed = new Set(

        (Array.isArray(planIds) ? planIds : [])

          .map(clean)

          .filter(Boolean)

      );

if (!allowed.size) {

return {

          ok: false,

          status: 'NO_EO_PLANS'

        };

      }

try {

const ordersList =

await orders.listCurrentMemberOrders();

const activeOrder =

          (ordersList || []).find((order) => {

const planId = clean(order?.planId);

const status =

              clean(order?.status).toUpperCase();

return (

              allowed.has(planId) &&

              status === 'ACTIVE'

            );

          });

return {

          ok: Boolean(activeOrder),

          status: activeOrder

            ? 'ACTIVE'

            : 'PLAN_NOT_ACTIVE'

        };

      } catch (error) {

        console.error(

          'SCaD_USR | Error validando Pricing:',

          error

        );

return {

          ok: false,

          status: 'ERROR'

        };

      }

    }

function normalizeAccessCode(value) {

return clean(value)

        .toUpperCase()

        .replace(/\s+/g, '');

    }

function addDays(date, days) {

return new Date(

        date.getTime() +

        (days * 24 * 60 * 60 * 1000)

      );

    }

function toDate(value) {

if (!value) return null;

const date =

        value instanceof Date

          ? value

          : new Date(value);

return Number.isNaN(date.getTime())

        ? null

        : date;

    }

function createOpaqueToken() {

return randomBytes(32).toString('hex');

    }

async function sha256Hex(value) {

return createHash('sha256')

        .update(String(value || ''), 'utf8')

        .digest('hex');

    }

function clean(value) {

return String(value ?? '').trim();

    }