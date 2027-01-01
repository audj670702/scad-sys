import { sysPerfilParaMostrar } from 'backend/sysPerfilCore';
// =====================================================
// backend/sys.web.js · v0.11.24
// v0.11.24: usuario institucional silencioso, ADM reservado a admPrincipal y rol nativo PDV de VEN.
// v0.11.22: sincroniza referencias TVD al cambiar el ID de la EO.
// v0.11.21: identidad fundamental para las operaciones SYS de TVD.
// v0.11.20: Sincronización funcional TVD_USR por EO y conteo de cupo TVD.
// v0.11.19: Acceso libre es decisión de la EO en cualquier plan: sysSaveEOAccessPolicy ya no
//          exige usuariosIlimitados para modoAcceso LIBRE. El cupo de usuarios sigue aplicando.
// v0.11.18: Asistencia SYS (admSys) no ocupa cupo de usuarios en ninguna APP:
//          es acceso maestro y de apoyo silencioso. Si la misma cuenta es
//          también ADM Principal, sí cuenta (es el titular).
// v0.11.17: Política de acceso conserva Registro directo (SCaD_EO.accesoDirecto):
//          sysSaveEOAccessPolicy lo guarda sólo si se envía (boolean) y
//          sysGetEOAccessPolicy lo devuelve. Compatible con llamadas previas.
// v0.11.16: GESTION se incorpora como APP SYS (token y contexto, igual que NEXUS).
// v0.11.15: Programación NEXUS — la visibilidad se evalúa en código; acepta
//          fechas guardadas como texto y fecha final vacía (calendario vacío).
// v0.11.14: Panel SYS exige el rol Wix de administrador SCaD (o Admin del sitio);
//          las funciones de una EO aceptan también al ADM de esa EO.
// v0.11.13: scadGetPwaContext exige token SYS o sesión Wix para APPs SYS (NEXUS).
// SCaD · GESTIÓN DEL SISTEMA
// =====================================================
//
// Backend global del SYS Panel.
//
// Alcance:
//   1. Gestión de Empresas Operadoras.
//   2. Gestión global de códigos individuales de acceso.
//   3. Configuración de Wix Pricing Plans por Empresa Operadora.
//
// Colecciones:
//   SCaD_EO
//   SCaD_CodigosAcceso
//
// DISTINCIÓN CRÍTICA:
//
// SCaD_EO.codigoAcceso
//   = CÓDIGO DE LOCALIZACIÓN.
//   Permite localizar una EO no pública.
//   NO autoriza usuarios.
//
// SCaD_CodigosAcceso.codigo
//   = CÓDIGO INDIVIDUAL DE ACCESO.
//   Autoriza incorporación de un usuario.
//   Un solo uso.
//   Vigencia máxima fija: 15 días.
//
// NOTA DE SEGURIDAD:
// Permissions.SiteMember se conserva porque es el modelo temporal
// ya existente del SYS Panel v0.2.1. La validación del administrador
// SCaD sigue pendiente antes de considerar este backend productivo.
// =====================================================

import wixData from "wix-data";
import { tvdResolverIdentidadSYS } from "backend/tvdComercial";
import { currentMember } from "wix-members-backend";
import { verifyNexusToken } from "backend/nexusAuth";

import {
    webMethod,
    Permissions
} from "wix-web-module";

const CMS_EO = "SCaD_EO";
const CMS_USR = "SCaD_USR";
const CMS_WIX_MEMBERS = "Members/PrivateMembersData";
const CMS_CODIGOS = "SCaD_CodigosAcceso";
const CMS_MNS_APPS = "MNS_Apps";

const CMS_TV_PARRILLA = "TV_SCaD_Parrilla";
const CMS_TV_CANAL = "TV_SCaD_Canal";
const CMS_ACTIVIDADES = "SCaD_Actividades";
const CMS_PROGRAMACION = "SCaD_Programacion";
const CMS_PROGRAMACION_TIPOS = "SCaD_ProgramacionTipos";
const CMS_DOCUMENTOS = "SCaD_Documentos";
const CMS_CPC_USUARIO = "CPC_Usuario";

const MAX_VIGENCIA_DIAS = 15;

// =====================================================
// ADMINISTRADOR SCaD (Panel SYS) · v0.11.14
// =====================================================
// Rol Wix asignado a la página SYS_Panel. La página sólo
// oculta la interfaz; el backend vuelve a comprobar el rol
// porque estas funciones pueden llamarse desde cualquier página.
// También se acepta el rol "Admin" que Wix agrega al dueño
// del sitio y a colaboradores con permisos de administrador.
const SCAD_ADMIN_ROLE_ID = "34b43339-9a32-4c26-822f-efbd7385bc9b";

async function isScadAdmin() {
    try {
        const roles = await currentMember.getRoles();
        return (roles || []).some((r) =>
            clean(r?._id) === SCAD_ADMIN_ROLE_ID ||
            clean(r?.title) === "Admin"
        );
    } catch (_) {
        return false;
    }
}

const SYS_ADMIN_DENIED = {
    ok: false,
    code: "SYS_ADMIN_REQUIRED",
    mensaje: "No tienes permiso de administrador SCaD."
};

async function requireScadAdmin() {
    return (await isScadAdmin()) ? { ok: true } : SYS_ADMIN_DENIED;
}

// Administrador SCaD, o ADM de la EO indicada (panel ADM-EO).
async function requireScadOrEOAdmin(app, codigoEO) {
    if (await isScadAdmin()) return { ok: true };
    if (!clean(codigoEO)) return SYS_ADMIN_DENIED;
    const eoContext = await scadRequireEOAdmin(app, codigoEO);
    return eoContext?.ok ? { ok: true } : SYS_ADMIN_DENIED;
}

const RETENCION_DIAS = 90;

// =====================================================
// EO · RESOLVER ADM PRINCIPAL DE LA APP
// =====================================================
//
// Autoriza acceso al Panel ADM-EO por responsabilidad administrativa:
//
// Wix session/memberId
//   → SCaD_USR del mismo memberId + APP
//   → SCaD_EO.admPrincipal referencia ese SCaD_USR
//   → SCaD_EO.activo === true
//
// IMPORTANTE:
// SCaD_USR.activo NO participa en esta autorización.
// Ser ADM Principal y ser usuario operativo son condiciones distintas.
// =====================================================

export const sysResolveEOAdminContext = webMethod(
    Permissions.SiteMember,
    async ({ app, codigoEO = "" } = {}) => {

        const appCode = token(app, 30);
        const codigoEOSeleccionado = normalizeCodigoEO(codigoEO);

        if (!appCode) {
            return {
                ok: false,
                autorizado: false,
                mensaje: "APP no especificada."
            };
        }

        let member = null;

        try {
            member = await currentMember.getMember();
        } catch (error) {
            console.warn(
                "SYS EO | sesión Wix no disponible:",
                error
            );
        }

        const memberId = clean(member?._id);

        if (!memberId) {
            return {
                ok: false,
                autorizado: false,
                mensaje:
                    "Debes iniciar sesión para acceder al Panel."
            };
        }

        const usrResult =
            await wixData
                .query(CMS_USR)
                .eq("memberId", memberId)
                .eq("app", appCode)
                .limit(100)
                .find({
                    suppressAuth: true
                });

        const coincidencias = [];

        for (let usr of usrResult.items || []) {

            const codigoContexto =
                clean(
                    usr?.enteOperador
                );

            if (!codigoContexto) {
                continue;
            }

            const eoResult =
                await wixData
                    .query(CMS_EO)
                    .eq("app", appCode)
                    .eq(
                        "codigoContexto",
                        codigoContexto
                    )
                    .eq("activo", true)
                    .limit(2)
                    .find({
                        suppressAuth: true
                    });

            for (const eo of eoResult.items || []) {

                // Si PanelSYS entrega un Código EO explícito, el contexto
                // queda acotado a esa EO. El selector NO concede acceso:
                // la autorización sigue dependiendo del memberId Wix y de
                // la relación real del usuario con admPrincipal/admSys/ADM.
                if (
                    codigoEOSeleccionado &&
                    normalizeCodigoEO(eo?.codigoEO) !== codigoEOSeleccionado
                ) {
                    continue;
                }

                const esAdmPrincipal =
                    referenceId(
                        eo?.admPrincipal
                    ) ===
                    clean(
                        usr?._id
                    );

                const esAdmSys =
                    referenceId(
                        eo?.admSys
                    ) ===
                    clean(
                        usr?._id
                    );

                const roles =
                    normalizeUsrRoles(
                        usr?.roles
                    );

                const tieneRolADM =
                    roles.includes("ADM");

                if (
                    !esAdmPrincipal &&
                    !esAdmSys &&
                    !tieneRolADM
                ) {
                    continue;
                }

                // Garantía automática:
                // ADM Principal y admSYS siempre conservan USU + ADM.
                if (
                    (esAdmPrincipal || esAdmSys) &&
                    !tieneRolADM
                ) {
                    usr.roles =
                        normalizeUsrRoles([
                            ...roles,
                            "ADM"
                        ]);

                    usr.fechaActualizacion =
                        new Date();

                    usr =
                        await wixData.update(
                            CMS_USR,
                            usr,
                            {
                                suppressAuth: true
                            }
                        );
                }

                coincidencias.push({
                    eo,
                    usr,
                    esAdmPrincipal,
                    esAdmSys
                });
            }
        }

        if (!coincidencias.length) {
            return {
                ok: true,
                autorizado: false,
                mensaje:
                    codigoEOSeleccionado
                        ? "El usuario no tiene acceso administrativo a la Empresa Operadora seleccionada en esta APP."
                        : "El usuario no es ADM Principal, admSYS ni tiene rol ADM en una Empresa Operadora activa de esta APP."
            };
        }

        if (coincidencias.length > 1) {
            return {
                ok: false,
                autorizado: false,
                mensaje:
                    codigoEOSeleccionado
                        ? "Se encontró más de un contexto administrativo para la Empresa Operadora seleccionada. Revisa la integridad de SCaD_USR y SCaD_EO."
                        : "El usuario tiene acceso administrativo a más de una Empresa Operadora activa de esta APP. Debe resolverse el contexto antes de abrir el Panel."
            };
        }

        const {
            eo,
            usr,
            esAdmPrincipal,
            esAdmSys
        } = coincidencias[0];

        const consumo =
            await getEOActiveUsage(eo);

        const capacidadUsuarios =
            getUserCapacityState({
                usuariosIlimitados:
                    eo?.usuariosIlimitados === true,
                limiteUsuarios:
                    Number.isInteger(eo?.limiteUsuarios)
                        ? eo.limiteUsuarios
                        : null,
                usuariosActivos:
                    consumo.usuariosActivos
            });

        return {
            ok: true,
            autorizado: true,
            eo: {
                id:
                    clean(eo?._id),
                codigoEO:
                    clean(eo?.codigoEO),
                codigoContexto:
                    clean(
                        eo?.codigoContexto
                    ),
                app:
                    clean(eo?.app),
                nombre:
                    clean(eo?.nombre),
                nombreVisible:
                    clean(
                        eo?.nombreVisible ||
                        eo?.nombre
                    ),
                activo:
                    eo?.activo === true,
                usuariosIlimitados:
                    eo?.usuariosIlimitados === true,
                limiteUsuarios:
                    Number.isInteger(eo?.limiteUsuarios)
                        ? eo.limiteUsuarios
                        : null,
                usuariosActivos:
                    consumo.usuariosActivos,
                usuariosDisponibles:
                    capacidadUsuarios.usuariosDisponibles,
                usuariosExcedentes:
                    capacidadUsuarios.usuariosExcedentes,
                porcentajeCapacidadUsuarios:
                    capacidadUsuarios.porcentajeCapacidadUsuarios,
                estadoCapacidadUsuarios:
                    capacidadUsuarios.estadoCapacidadUsuarios,
                usrId:
                    clean(usr?._id),
                memberId:
                    clean(usr?.memberId),
                roles:
                    normalizeUsrRoles(
                        usr?.roles
                    ),
                esAdmPrincipal,
                esAdmSys
            }
        };
    }
);

// =====================================================
// APP · CATÁLOGO ACTIVO
// Fuente existente: MNS_Apps.
// nombre = código técnico canónico de APP.
// descripcion = referencia legible.
// appKey/origen/modoEO NO participan en la identidad SYS.
// =====================================================

export const sysListApps = webMethod(
    Permissions.SiteMember,
    async () => {
        // v0.11.14: control de acceso
        const acceso = await requireScadAdmin();
        if (!acceso.ok) return acceso;


        const result =
            await wixData
                .query(CMS_MNS_APPS)
                .eq("activo", true)
                .ascending("nombre")
                .limit(1000)
                .find({
                    suppressAuth: true
                });

        const items =
            (result.items || [])
                .map((item) => ({
                    id: clean(item?._id),
                    codigo: token(item?.nombre, 30),
                    descripcion: clean(item?.descripcion)
                }))
                .filter((item) => item.codigo);

        return {
            ok: true,
            items
        };
    }
);

// =====================================================
// EO · LISTAR
// =====================================================

export const sysListEO = webMethod(
    Permissions.SiteMember,
    async () => {
        // v0.11.14: control de acceso
        const acceso = await requireScadAdmin();
        if (!acceso.ok) return acceso;


        const result = await wixData
            .query(CMS_EO)
            .ascending("codigoEO")
            .limit(1000)
            .find({
                suppressAuth: true
            });

        return {
            ok: true,
            items: result.items.map(mapEO)
        };
    }
);

// =====================================================
// EO · DETALLE
// =====================================================

export const sysGetEO = webMethod(
    Permissions.SiteMember,
    async ({ id } = {}) => {
        // v0.11.14: control de acceso
        const acceso = await requireScadAdmin();
        if (!acceso.ok) return acceso;


        const eoId = clean(id);

        if (!eoId) {
            return {
                ok: false,
                mensaje: "EO no especificada."
            };
        }

        const item = await wixData.get(
            CMS_EO,
            eoId,
            {
                suppressAuth: true
            }
        );

        if (!item) {
            return {
                ok: false,
                mensaje:
                    "Empresa Operadora no encontrada."
            };
        }

        const eo = mapEO(item);
        eo.admPrincipal = await getAdmPrincipalDetail(item);
        eo.admSys = await getAdmSysDetail(item);

        const consumo =
            await getEOActiveUsage(item);

        eo.usuariosActivos =
            consumo.usuariosActivos;

        eo.documentosActivos =
            consumo.documentosActivos;

        Object.assign(
            eo,
            getUserCapacityState({
                usuariosIlimitados:
                    eo.usuariosIlimitados,
                limiteUsuarios:
                    eo.limiteUsuarios,
                usuariosActivos:
                    consumo.usuariosActivos
            })
        );

        return {
            ok: true,
            eo
        };
    }
);

// =====================================================
// EO · VALIDAR CORREO ADM PRINCIPAL
// =====================================================

export const sysValidateEOAdmEmail = webMethod(
    Permissions.SiteMember,
    async ({ email } = {}) => {
        // v0.11.14: control de acceso
        const acceso = await requireScadAdmin();
        if (!acceso.ok) return acceso;


        const correo = normalizeEmail(email);

        if (!correo) {
            return {
                ok: false,
                mensaje: "Captura el correo del ADM Principal."
            };
        }

        const memberResult =
            await findWixMemberByEmail(correo);

        if (!memberResult.ok) {
            return memberResult;
        }

        return {
            ok: true,
            mensaje: "Miembro Wix validado correctamente.",
            memberId: memberResult.memberId,
            email: memberResult.loginEmail
        };
    }
);

// =====================================================
// EO · VALIDAR CORREO ADM SYS
// =====================================================

export const sysValidateEOAdmSysEmail = webMethod(
    Permissions.SiteMember,
    async ({ email } = {}) => {
        // v0.11.14: control de acceso
        const acceso = await requireScadAdmin();
        if (!acceso.ok) return acceso;


        const correo = normalizeEmail(email);

        if (!correo) {
            return {
                ok: false,
                mensaje: "Captura el correo del admSYS."
            };
        }

        const memberResult =
            await findWixMemberByEmail(correo);

        if (!memberResult.ok) {
            return memberResult;
        }

        return {
            ok: true,
            mensaje: "Miembro Wix validado correctamente.",
            memberId: memberResult.memberId,
            email: memberResult.loginEmail
        };
    }
);

// =====================================================
// EO · CREAR / ACTUALIZAR
// =====================================================

export const sysSaveEO = webMethod(
    Permissions.SiteMember,
    async (input = {}) => {
        // v0.11.14: control de acceso
        const acceso = await requireScadAdmin();
        if (!acceso.ok) return acceso;


        const data = normalizeEOInput(
            input
        );

        const validation = validateEO(
            data
        );

        if (!validation.ok) {
            return validation;
        }

        const now = new Date();

        if (data.id) {

            const current = await wixData.get(
                CMS_EO,
                data.id,
                {
                    suppressAuth: true
                }
            );

            if (!current) {
                return {
                    ok: false,
                    mensaje:
                        "La Empresa Operadora ya no existe."
                };
            }

            const currentApp =
                token(
                    current.app,
                    30
                );

            if (
                !currentApp ||
                data.app !== currentApp
            ) {
                return {
                    ok: false,
                    code:
                        "EO_APP_IMMUTABLE",
                    mensaje:
                        "La APP de una Empresa Operadora existente no puede modificarse."
                };
            }

            const codigoEO =
                normalizeCodigoEO(
                    current.codigoEO
                );

            if (!codigoEO) {
                return {
                    ok: false,
                    mensaje:
                        "La EO existente no tiene un Código EO válido."
                };
            }

            const codigoContexto =
                buildCodigoContexto(
                    codigoEO,
                    data.app,
                    data.idEO
                );

            const uniqueness =
                await validateEOUniqueness({
                    id: data.id,
                    app: data.app,
                    idEO: data.idEO,
                    codigoContexto
                });

            if (!uniqueness.ok) {
                return uniqueness;
            }

            const consumo =
                await getEOActiveUsage(current);

            if (
                !data.usuariosIlimitados &&
                data.limiteUsuarios <
                consumo.usuariosActivos
            ) {
                return {
                    ok: false,
                    mensaje:
                        `No es posible reducir el límite a ${data.limiteUsuarios}. ` +
                        `La EO tiene actualmente ${consumo.usuariosActivos} usuarios activos. ` +
                        `Ajusta el límite a un mínimo de ${consumo.usuariosActivos} o reduce primero la cantidad de usuarios activos.`
                };
            }

            if (
                data.limiteDocumentos <
                consumo.documentosActivos
            ) {
                return {
                    ok: false,
                    mensaje:
                        `No es posible reducir el límite a ${data.limiteDocumentos}. ` +
                        `La EO tiene actualmente ${consumo.documentosActivos} documentos activos. ` +
                        `Ajusta el límite a un mínimo de ${consumo.documentosActivos} o reduce primero la cantidad de documentos activos.`
                };
            }

            const updated = {
                ...current,
                codigoEO,
                codigoCliente:
                    data.idEO,
                codigoContexto,
                app:
                    data.app,
                nombre:
                    data.nombre,
                nombreVisible:
                    data.nombreVisible || "",
                usuariosIlimitados:
                    data.usuariosIlimitados,
                limiteUsuarios:
                    data.limiteUsuarios,
                limiteDocumentos:
                    data.limiteDocumentos,
                limiteRoles:
                    data.limiteRoles,
                limiteTiposEvento:
                    data.limiteTiposEvento,
                evidenciasBit:
                    data.evidenciasBit,
                carpetaEvidenciasId:
                    data.carpetaEvidenciasId,
                carpetaAvataresId:
                    data.carpetaAvataresId,
                sysPagos:
                    data.sysPagos,
                localizable:
                    data.localizable,
                activo:
                    data.activo,
                fechaActualizacion:
                    now
            };

            // La key histórica sigue siendo codigoAcceso.
            // Su significado funcional es CÓDIGO DE LOCALIZACIÓN.
            // Si se deja vacío al editar, se conserva el existente.
            if (data.codigoLocalizacion) {
                updated.codigoAcceso =
                    data.codigoLocalizacion;
            }

            if (data.activo === true) {
                updated.fechaBaja = null;

            } else if (
                current.activo === true &&
                !current.fechaBaja
            ) {
                updated.fechaBaja = now;
            }

            const saved =
                await wixData.update(
                    CMS_EO,
                    updated,
                    {
                        suppressAuth: true
                    }
                );

            const contextoSync = await syncTvdContexto(saved, current.codigoContexto);
            if (contextoSync) return contextoSync;

            const tvdSync = await syncTvdPrincipal(saved);
            if (tvdSync) return tvdSync;

            return {
                ok: true,
                mensaje:
                    "Empresa Operadora actualizada.",
                eo: mapEO(saved)
            };
        }

        const appValidation =
            await validateActiveApp(
                data.app
            );

        if (!appValidation.ok) {
            return appValidation;
        }

        const admValidation =
            validateAdmInput(data.admPrincipal);

        if (!admValidation.ok) {
            return admValidation;
        }

        const admSysValidation =
            validateAdmSysInput(data.admSys);

        if (!admSysValidation.ok) {
            return admSysValidation;
        }

        const wixMember =
            await findWixMemberByEmail(
                data.admPrincipal.email
            );

        if (!wixMember.ok) {
            return wixMember;
        }

        if (
            clean(data.admPrincipal.memberId) !==
            wixMember.memberId
        ) {
            return {
                ok: false,
                mensaje:
                    "La validación del ADM Principal ya no corresponde al correo capturado. Valida nuevamente."
            };
        }

        const wixMemberSys =
            await findWixMemberByEmail(
                data.admSys.email
            );

        if (!wixMemberSys.ok) {
            return wixMemberSys;
        }

        if (
            clean(data.admSys.memberId) !==
            wixMemberSys.memberId
        ) {
            return {
                ok: false,
                mensaje:
                    "La validación del admSYS ya no corresponde al correo capturado. Valida nuevamente."
            };
        }

        const codigoEO =
            await generarSiguienteCodigoEO();

        const codigoContexto =
            buildCodigoContexto(
                codigoEO,
                data.app,
                data.idEO
            );

        const uniqueness =
            await validateEOUniqueness({
                id: "",
                app: data.app,
                idEO: data.idEO,
                codigoContexto
            });

        if (!uniqueness.ok) {
            return uniqueness;
        }

const item = {
    codigoEO,
    codigoCliente:
        data.idEO,
    codigoContexto,
    app:
        data.app,
    nombre:
        data.nombre,
    nombreVisible:
        data.nombreVisible || "",
    usuariosIlimitados:
        data.usuariosIlimitados,
    limiteUsuarios:
        data.limiteUsuarios,
    limiteDocumentos:
        data.limiteDocumentos,
    limiteRoles:
        data.limiteRoles,
    limiteTiposEvento:
        data.limiteTiposEvento,
    evidenciasBit:
        data.evidenciasBit,
    carpetaEvidenciasId:
        data.carpetaEvidenciasId,
    carpetaAvataresId:
        data.carpetaAvataresId,
    sysPagos:
        data.sysPagos,
    // CMS key histórica.
    codigoAcceso:
        data.codigoLocalizacion || "",
    localizable:
        data.localizable,
    activo:
        data.activo,
    fechaAlta:
        now,
    fechaBaja:
        data.activo
            ? null
            : now,
    fechaActualizacion:
        now
};

        const saved =
            await wixData.insert(
                CMS_EO,
                item,
                {
                    suppressAuth: true
                }
            );

        try {
            const usr =
                await ensureEOUsr({
                    memberId:
                        wixMember.memberId,
                    email:
                        wixMember.loginEmail,
                    nombre:
                        data.admPrincipal.nombre,
                    apellidoPaterno:
                        data.admPrincipal.apellidoPaterno,
                    apellidoMaterno:
                        data.admPrincipal.apellidoMaterno,
                    nombreVisible:
                        data.admPrincipal.nombreVisible,
                    telefono:
                        data.admPrincipal.telefono,
                    app:
                        data.app,
                    codigoContexto,
                    activoInicial:
                        true
                });

            const usrSys =
                await ensureEOUsr({
                    memberId:
                        wixMemberSys.memberId,
                    email:
                        wixMemberSys.loginEmail,
                    nombre:
                        data.admSys.nombre,
                    apellidoPaterno:
                        data.admSys.apellidoPaterno,
                    apellidoMaterno:
                        data.admSys.apellidoMaterno,
                    nombreVisible:
                        data.admSys.nombreVisible,
                    telefono:
                        data.admSys.telefono,
                    app:
                        data.app,
                    codigoContexto,
                    activoInicial:
                        true
                });

            saved.admPrincipal =
                usr._id;

            saved.admSys =
                usrSys._id;

            saved.fechaActualizacion =
                new Date();

            const linked =
                await wixData.update(
                    CMS_EO,
                    saved,
                    {
                        suppressAuth: true
                    }
                );

            const tvdSync = await syncTvdPrincipal(linked);
            if (tvdSync) return tvdSync;

            const eo =
                mapEO(linked);

            eo.admPrincipal =
                mapAdmUsr(usr);

            eo.admSys =
                mapAdmUsr(usrSys);

            return {
                ok: true,
                mensaje:
                    "Empresa Operadora, ADM Principal y admSYS creados.",
                eo
            };

        } catch (error) {

            try {
                await wixData.remove(
                    CMS_EO,
                    saved._id,
                    {
                        suppressAuth: true
                    }
                );
            } catch (rollbackError) {
                console.error(
                    "SYS EO | rollback EO:",
                    rollbackError
                );
            }

            throw error;
        }
    }
);

// =====================================================
// EO · CAMBIAR ADM PRINCIPAL
// =====================================================

export const sysSetEOAdmPrincipal = webMethod(
    Permissions.SiteMember,
    async ({
        id,
        admPrincipal
    } = {}) => {
        // v0.11.14: control de acceso
        const acceso = await requireScadAdmin();
        if (!acceso.ok) return acceso;


        const eoId = clean(id);

        if (!eoId) {
            return {
                ok: false,
                mensaje: "EO no especificada."
            };
        }

        const validation =
            validateAdmInput(admPrincipal);

        if (!validation.ok) {
            return validation;
        }

        const current =
            await wixData.get(
                CMS_EO,
                eoId,
                {
                    suppressAuth: true
                }
            );

        if (!current) {
            return {
                ok: false,
                mensaje:
                    "Empresa Operadora no encontrada."
            };
        }

        const wixMember =
            await findWixMemberByEmail(
                admPrincipal.email
            );

        if (!wixMember.ok) {
            return wixMember;
        }

        if (
            clean(admPrincipal.memberId) !==
            wixMember.memberId
        ) {
            return {
                ok: false,
                mensaje:
                    "La validación del ADM Principal ya no corresponde al correo capturado. Valida nuevamente."
            };
        }

        const usr =
            await ensureEOUsr({
                memberId:
                    wixMember.memberId,
                email:
                    wixMember.loginEmail,
                nombre:
                    admPrincipal.nombre,
                apellidoPaterno:
                    admPrincipal.apellidoPaterno,
                apellidoMaterno:
                    admPrincipal.apellidoMaterno,
                nombreVisible:
                    admPrincipal.nombreVisible,
                telefono:
                    admPrincipal.telefono,
                app:
                    clean(current.app),
                codigoContexto:
                    clean(current.codigoContexto),

                // ADM Principal designado: acceso activo.
                activoInicial:
                    true
            });

        current.admPrincipal =
            usr._id;

        current.fechaActualizacion =
            new Date();

        const saved =
            await wixData.update(
                CMS_EO,
                current,
                {
                    suppressAuth: true
                }
            );

        const tvdSync = await syncTvdPrincipal(saved);
        if (tvdSync) return tvdSync;

        const eo =
            mapEO(saved);

        eo.admPrincipal =
            mapAdmUsr(usr);

        return {
            ok: true,
            mensaje:
                "ADM Principal actualizado.",
            eo
        };
    }
);

// =====================================================
// EO · CAMBIAR ADM SYS
// =====================================================

export const sysSetEOAdmSys = webMethod(
    Permissions.SiteMember,
    async ({
        id,
        admSys
    } = {}) => {
        // v0.11.14: control de acceso
        const acceso = await requireScadAdmin();
        if (!acceso.ok) return acceso;


        const eoId = clean(id);

        if (!eoId) {
            return {
                ok: false,
                mensaje: "EO no especificada."
            };
        }

        const validation =
            validateAdmSysInput(admSys);

        if (!validation.ok) {
            return validation;
        }

        const current =
            await wixData.get(
                CMS_EO,
                eoId,
                { suppressAuth: true }
            );

        if (!current) {
            return {
                ok: false,
                mensaje:
                    "Empresa Operadora no encontrada."
            };
        }

        const wixMember =
            await findWixMemberByEmail(
                admSys.email
            );

        if (!wixMember.ok) {
            return wixMember;
        }

        if (
            clean(admSys.memberId) !==
            wixMember.memberId
        ) {
            return {
                ok: false,
                mensaje:
                    "La validación del admSYS ya no corresponde al correo capturado. Valida nuevamente."
            };
        }

        const usr =
            await ensureEOUsr({
                memberId:
                    wixMember.memberId,
                email:
                    wixMember.loginEmail,
                nombre:
                    admSys.nombre,
                apellidoPaterno:
                    admSys.apellidoPaterno,
                apellidoMaterno:
                    admSys.apellidoMaterno,
                nombreVisible:
                    admSys.nombreVisible,
                telefono:
                    admSys.telefono,
                app:
                    clean(current.app),
                codigoContexto:
                    clean(current.codigoContexto),
                activoInicial:
                    true
            });

        current.admSys =
            usr._id;

        current.fechaActualizacion =
            new Date();

        const saved =
            await wixData.update(
                CMS_EO,
                current,
                { suppressAuth: true }
            );

        const eo = mapEO(saved);
        eo.admPrincipal =
            await getAdmPrincipalDetail(saved);
        eo.admSys =
            mapAdmUsr(usr);

        return {
            ok: true,
            mensaje: "admSYS actualizado.",
            eo
        };
    }
);

// =====================================================
// EO · ACTIVAR / DESACTIVAR
// =====================================================

export const sysSetEOActive = webMethod(
    Permissions.SiteMember,
    async ({
        id,
        activo
    } = {}) => {
        // v0.11.14: control de acceso
        const acceso = await requireScadAdmin();
        if (!acceso.ok) return acceso;


        const eoId = clean(id);

        if (!eoId) {
            return {
                ok: false,
                mensaje:
                    "EO no especificada."
            };
        }

        const current =
            await wixData.get(
                CMS_EO,
                eoId,
                {
                    suppressAuth: true
                }
            );

        if (!current) {
            return {
                ok: false,
                mensaje:
                    "Empresa Operadora no encontrada."
            };
        }

        const now = new Date();

        current.activo =
            activo === true;

        current.fechaActualizacion =
            now;

        current.fechaBaja =
            current.activo
                ? null
                : (
                    current.fechaBaja ||
                    now
                );

        const saved =
            await wixData.update(
                CMS_EO,
                current,
                {
                    suppressAuth: true
                }
            );

        const tvdSync = await syncTvdPrincipal(saved);
        if (tvdSync) return tvdSync;

        return {
            ok: true,
            eo: mapEO(saved)
        };
    }
);

// =====================================================
// USR · PANEL ADM EO · LISTAR
// =====================================================
//
// Lista todos los SCaD_USR del contexto APP/EO.
// El ADM Principal NO se excluye.
// enteOperador en SCaD_USR conserva actualmente
// SCaD_EO.codigoContexto.
// =====================================================

function isSilentEOUser(eo, usrId) {
    const id = clean(usrId);
    return !!id && referenceId(eo?.admSys) === id && referenceId(eo?.admPrincipal) !== id;
}

function eoNativeRoles(eo) {
    return token(eo?.app, 30) === "VEN" ? ["PDV"] : [];
}

const silentUserDenied = () => ({ ok: false, code: "ADM_SYS_PROTECTED", mensaje: "La cuenta institucional se gestiona exclusivamente desde SYS." });

export const sysListEOUsers = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = ""
    } = {}) => {
        // v0.11.14: control de acceso
        const acceso = await requireScadOrEOAdmin(app, codigoEO);
        if (!acceso.ok) return acceso;


        const appCode =
            token(
                app,
                30
            );

        const eoCode =
            normalizeCodigoEO(
                codigoEO
            );

        if (!appCode) {
            return {
                ok: false,
                mensaje:
                    "APP no especificada."
            };
        }

        if (!eoCode) {
            return {
                ok: false,
                mensaje:
                    "Código EO no válido."
            };
        }

        const eo =
            await findEOByCode(
                appCode,
                eoCode
            );

        if (!eo) {
            return {
                ok: false,
                code:
                    "EO_NOT_FOUND",
                mensaje:
                    "La Empresa Operadora no existe en esa APP."
            };
        }

        if (eo.activo !== true) {
            return {
                ok: false,
                code:
                    "EO_INACTIVE",
                mensaje:
                    "La Empresa Operadora está inactiva."
            };
        }

        const result =
            await wixData
                .query(
                    CMS_USR
                )
                .eq(
                    "app",
                    appCode
                )
                .eq(
                    "enteOperador",
                    clean(
                        eo.codigoContexto
                    )
                )
                .ascending(
                    "nombreCompleto"
                )
                .limit(
                    1000
                )
                .find({
                    suppressAuth: true
                });

        const mapped = (result.items || []).filter(item => !isSilentEOUser(eo, item?._id)).map(item => mapEOUsrAdmin({
            ...item,
            esAdmPrincipal: referenceId(eo.admPrincipal) === clean(item?._id),
            esAdmSys: referenceId(eo.admSys) === clean(item?._id)
        }));
        if (appCode === 'GESTION') {
            const ids = [...new Set(mapped.map(u => clean(u.memberId)).filter(Boolean))];
            const photos = new Map();
            // Consulta acotada: evita una ráfaga de una llamada por cada usuario.
            for (let i = 0; i < ids.length; i += 6) {
                await Promise.all(ids.slice(i, i + 6).map(async memberId => {
                    const profile = await sysPerfilParaMostrar({ memberId }).catch(() => null);
                    photos.set(memberId, profile?.avatarUrl || profile?.avatar || '');
                }));
            }
            for (const user of mapped) user.avatar = photos.get(clean(user.memberId)) || '';
        }
        return { ok: true, items: mapped };
    }
);

// =====================================================
// USR · PANEL ADM EO · ACCESO POR CÓDIGO
// =====================================================
//
// ÚNICO estado operativo editable por ADM EO:
//   activoCodigo
//
// activoPricing:
//   jamás se modifica aquí.
//
// activo:
//   jamás se recibe desde UI.
//   siempre se recalcula:
//   activoPricing || activoCodigo
//
// El hecho de que el USR sea ADM Principal no cambia
// esta regla y tampoco afecta su autorización al Panel.
// =====================================================

export const sysSetEOUserCodeAccess = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = "",
        usrId = "",
        activoCodigo = false
    } = {}) => {
        // v0.11.14: control de acceso
        const acceso = await requireScadOrEOAdmin(app, codigoEO);
        if (!acceso.ok) return acceso;


        const appCode =
            token(
                app,
                30
            );

        const eoCode =
            normalizeCodigoEO(
                codigoEO
            );

        const id =
            clean(
                usrId
            );

        if (!appCode) {
            return {
                ok: false,
                mensaje:
                    "APP no especificada."
            };
        }

        if (!eoCode) {
            return {
                ok: false,
                mensaje:
                    "Código EO no válido."
            };
        }

        if (!id) {
            return {
                ok: false,
                mensaje:
                    "USR no especificado."
            };
        }

        const eo =
            await findEOByCode(
                appCode,
                eoCode
            );

        if (!eo) {
            return {
                ok: false,
                code:
                    "EO_NOT_FOUND",
                mensaje:
                    "La Empresa Operadora no existe en esa APP."
            };
        }

        if (eo.activo !== true) {
            return {
                ok: false,
                code:
                    "EO_INACTIVE",
                mensaje:
                    "La Empresa Operadora está inactiva."
            };
        }

        const usr =
            await wixData.get(
                CMS_USR,
                id,
                {
                    suppressAuth: true
                }
            );

        if (
            !usr ||
            token(
                usr.app,
                30
            ) !== appCode ||
            clean(
                usr.enteOperador
            ) !== clean(
                eo.codigoContexto
            )
        ) {
            return {
                ok: false,
                code:
                    "USR_OUT_OF_CONTEXT",
                mensaje:
                    "El usuario no pertenece a esta Empresa Operadora."
            };
        }

        if (isSilentEOUser(eo, id)) return silentUserDenied();

        usr.activoCodigo =
            activoCodigo === true;

        usr.activo =
            usr.activoPricing === true ||
            usr.activoCodigo === true;

        usr.fechaActualizacion =
            new Date();

        const updated =
            await wixData.update(
                CMS_USR,
                usr,
                {
                    suppressAuth: true
                }
            );

        return {
            ok: true,
            mensaje:
                updated.activoCodigo === true
                    ? "Acceso por código activado."
                    : "Acceso por código desactivado.",
            user:
                mapEOUsrAdmin({ ...updated, esAdmPrincipal: referenceId(eo.admPrincipal) === id, esAdmSys: referenceId(eo.admSys) === id })
        };
    }
);

// =====================================================
// USR · PANEL ADM EO · ACTIVO / INACTIVO
// =====================================================
//
// Estado administrativo del registro SCaD_USR.
// No modifica activoPricing, activoCodigo, roles ni capacidad.
// =====================================================

export const sysSetEOUserActive = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = "",
        usrId = "",
        activo = false
    } = {}) => {

        const context =
            await scadRequireEOAdmin(
                app,
                codigoEO
            );

        if (!context.ok) {
            return context;
        }

        const appCode = token(app, 30);
        const eoCode = normalizeCodigoEO(codigoEO);
        const id = clean(usrId);

        if (!id) {
            return {
                ok: false,
                mensaje: "USR no especificado."
            };
        }

        const eo =
            await findEOByCode(
                appCode,
                eoCode
            );

        if (!eo) {
            return {
                ok: false,
                code: "EO_NOT_FOUND",
                mensaje: "La Empresa Operadora no existe en esa APP."
            };
        }

        const usr =
            await wixData.get(
                CMS_USR,
                id,
                { suppressAuth: true }
            );

        if (
            !usr ||
            token(usr.app, 30) !== appCode ||
            clean(usr.enteOperador) !== clean(eo.codigoContexto)
        ) {
            return {
                ok: false,
                code: "USR_OUT_OF_CONTEXT",
                mensaje: "El usuario no pertenece a esta Empresa Operadora."
            };
        }

        if (isSilentEOUser(eo, id)) return silentUserDenied();

        usr.activo = activo === true;
        usr.fechaActualizacion = new Date();

        const updated =
            await wixData.update(
                CMS_USR,
                usr,
                { suppressAuth: true }
            );

        return {
            ok: true,
            mensaje:
                updated.activo === true
                    ? "Usuario activado."
                    : "Usuario desactivado.",
            user: mapEOUsrAdmin({ ...updated, esAdmPrincipal: referenceId(eo.admPrincipal) === id, esAdmSys: referenceId(eo.admSys) === id })
        };
    }
);

// =====================================================
// USR · PANEL ADM EO · ROLES
// =====================================================
//
// USU es obligatorio y no puede retirarse.
// ADM concede acceso compartido al Panel ADM EO.
// A/B/C son roles estándar cuyo alcance define cada EO.
// El ADM Principal conserva ADM mientras siga siendo principal.
// =====================================================

function getEOConfigurableRoles(eo = {}) {
    const limit = Number.isInteger(eo.limiteRoles)
        ? eo.limiteRoles
        : 5;
    return Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ")
        .slice(0, Math.max(0, Math.min(26, limit - 2)));
}

function mapEORoleLabels(eo = {}) {
    const stored = eo.etiquetasRoles &&
        typeof eo.etiquetasRoles === "object" &&
        !Array.isArray(eo.etiquetasRoles)
            ? eo.etiquetasRoles
            : {};
    return Object.fromEntries(
        getEOConfigurableRoles(eo).map(role => [
            role,
            clean(stored[role]) || `Rol ${role}`
        ])
    );
}

export const sysGetEORoleLabels = webMethod(
    Permissions.SiteMember,
    async ({ app = "", codigoEO = "" } = {}) => {
        const context = await scadRequireEOAdmin(app, codigoEO);
        if (!context.ok) return context;
        return {
            ok: true,
            roles: getEOConfigurableRoles(context.eo),
            rolesNativos: eoNativeRoles(context.eo),
            etiquetas: mapEORoleLabels(context.eo)
        };
    }
);

export const sysSaveEORoleLabels = webMethod(
    Permissions.SiteMember,
    async ({ app = "", codigoEO = "", etiquetas = {} } = {}) => {
        const context = await scadRequireEOAdmin(app, codigoEO);
        if (!context.ok) return context;
        if (!etiquetas || typeof etiquetas !== "object" ||
            Array.isArray(etiquetas)) {
            return { ok: false, mensaje: "Las etiquetas enviadas no son válidas." };
        }
        const roles = getEOConfigurableRoles(context.eo);
        if (Object.keys(etiquetas).some(role => !roles.includes(role))) {
            return { ok: false, mensaje: "Sólo pueden editarse etiquetas de roles autorizados por SYS." };
        }
        const stored = context.eo.etiquetasRoles;
        const next = stored && typeof stored === "object" &&
            !Array.isArray(stored) ? { ...stored } : {};
        for (const role of roles) {
            if (!Object.prototype.hasOwnProperty.call(etiquetas, role)) continue;
            const label = clean(etiquetas[role]);
            if (!label || label.length > 60) {
                return { ok: false, mensaje: `La etiqueta de ${role} debe tener entre 1 y 60 caracteres.` };
            }
            next[role] = label;
        }
        const eo = await wixData.get(CMS_EO, context.eo._id, {
            suppressAuth: true
        });
        if (!eo || eo.activo !== true) {
            return { ok: false, mensaje: "La EO ya no está activa." };
        }
        eo.etiquetasRoles = next;
        eo.fechaActualizacion = new Date();
        await wixData.update(CMS_EO, eo, { suppressAuth: true });
        return {
            ok: true,
            mensaje: "Etiquetas de roles actualizadas.",
            roles,
            etiquetas: mapEORoleLabels(eo)
        };
    }
);

export const sysSetEOUserRoles = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = "",
        usrId = "",
        roles = []
    } = {}) => {

        const context =
            await scadRequireEOAdmin(
                app,
                codigoEO
            );

        if (!context.ok) {
            return context;
        }

        const id = clean(usrId);

        if (!id) {
            return {
                ok: false,
                mensaje: "USR no especificado."
            };
        }

        const usr =
            await wixData.get(
                CMS_USR,
                id,
                { suppressAuth: true }
            );

        if (
            !usr ||
            token(usr.app, 30) !==
                context.app ||
            clean(usr.enteOperador) !==
                clean(
                    context.eo.codigoContexto
                )
        ) {
            return {
                ok: false,
                code: "USR_OUT_OF_CONTEXT",
                mensaje:
                    "El usuario no pertenece a esta Empresa Operadora."
            };
        }

        if (isSilentEOUser(context.eo, id)) return silentUserDenied();

        const requested =
            normalizeUsrRoles(
                roles
            );

        const enabledRoles = [...getEOConfigurableRoles(context.eo), ...eoNativeRoles(context.eo)];
        const assigned = normalizeUsrRoles(usr.roles);
        if (requested.includes("PDV") && !eoNativeRoles(context.eo).includes("PDV")) {
            return { ok: false, code: "ROL_NO_DISPONIBLE", mensaje: "PDV es un rol nativo exclusivo de VENTAS." };
        }
        if (requested.includes("ADM") !== assigned.includes("ADM") && context.esAdmPrincipal !== true) {
            return { ok: false, code: "ADM_PRINCIPAL_REQUIRED", mensaje: "Sólo el ADM Principal puede otorgar o retirar ADM." };
        }
        const unavailable = requested.filter(role =>
            role !== "USU" && role !== "ADM" &&
            !enabledRoles.includes(role) && !assigned.includes(role)
        );
        if (unavailable.length) {
            return {
                ok: false,
                mensaje: "Uno de los roles solicitados excede el límite autorizado para esta EO."
            };
        }

        const isPrincipal =
            referenceId(
                context.eo.admPrincipal
            ) === id;

        const isAdmSys =
            referenceId(
                context.eo.admSys
            ) === id;

        if (
            (isPrincipal || isAdmSys) &&
            !requested.includes("ADM")
        ) {
            return {
                ok: false,
                code:
                    "ADM_PRINCIPAL_PROTECTED",
                mensaje:
                    isAdmSys
                        ? "El admSYS no puede perder el rol ADM. Primero debe cambiarse el admSYS de la Empresa Operadora."
                        : "El ADM Principal no puede perder el rol ADM. Primero debe cambiarse el ADM Principal de la Empresa Operadora."
            };
        }

        usr.roles =
            normalizeUsrRoles([
                ...requested,
                ...assigned.filter(role => role !== "USU" && role !== "ADM" && !enabledRoles.includes(role)),
                "USU",
                ...((isPrincipal || isAdmSys)
                    ? ["ADM"]
                    : [])
            ]);

        usr.fechaActualizacion =
            new Date();

        const updated =
            await wixData.update(
                CMS_USR,
                usr,
                { suppressAuth: true }
            );

        return {
            ok: true,
            mensaje: "Roles actualizados.",
            user:
                mapEOUsrAdmin({
                    ...updated,
                    esAdmPrincipal:
                        isPrincipal,
                    esAdmSys:
                        isAdmSys
                })
        };
    }
);

function mapEOUsrAdmin(
    item
) {

    return {
        id:
            item._id,

        codigoUSR:
            clean(
                item.codigoUSR
            ),

        memberId:
            clean(
                item.memberId
            ),

        nombreCompleto:
            clean(
                item.nombreCompleto
            ),

        nombreVisible:
            clean(
                item.nombreVisible
            ),

        email:
            clean(
                item.email
            ),

        telefono:
            clean(
                item.telefono
            ),

        avatar:
            clean(
                item.avatar
            ),

        activo:
            item.activo === true,

        activoPricing:
            item.activoPricing === true,

        activoCodigo:
            item.activoCodigo === true,

        roles:
            normalizeUsrRoles(
                item.roles
            ),

        esAdmPrincipal:
            item.esAdmPrincipal === true,

        esAdmSys:
            item.esAdmSys === true
    };
}


// =====================================================
// EO · IDENTIDAD PÚBLICA DE LA COMUNIDAD
// =====================================================
// Campos SCaD_EO:
//   logoEo        · Imagen (key real CMS)
//   descripcionEo · Texto enriquecido
//
// El archivo se carga de forma nativa desde #uploadLogoEO
// mediante uploadFiles() en /com-panel.
// El backend recibe el Wix Media URL y lo guarda directamente
// en el campo Image SCaD_EO.logoEo.
// =====================================================

export const sysGetEOIdentity = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = ""
    } = {}) => {

        const context =
            await scadRequireEOAdmin(
                app,
                codigoEO
            );

        if (!context.ok) {
            return context;
        }

        const eoId =
            clean(
                context.eo?._id
            );

        if (!eoId) {
            return {
                ok: false,
                mensaje:
                    "No se resolvió el registro SCaD_EO."
            };
        }

        const eo =
            await wixData.get(
                CMS_EO,
                eoId,
                {
                    suppressAuth: true
                }
            );

        if (!eo) {
            return {
                ok: false,
                mensaje:
                    "Empresa Operadora no encontrada."
            };
        }

        return {
            ok: true,
            identity:
                mapEOIdentity(
                    eo
                )
        };
    }
);

export const sysSaveEOIdentity = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = "",
        descripcionEo = "",
        logoEO = ""
    } = {}) => {

        const context =
            await scadRequireEOAdmin(
                app,
                codigoEO
            );

        if (!context.ok) {
            return context;
        }

        const eoId =
            clean(
                context.eo?._id
            );

        if (!eoId) {
            return {
                ok: false,
                mensaje:
                    "No se resolvió el registro SCaD_EO."
            };
        }

        const eo =
            await wixData.get(
                CMS_EO,
                eoId,
                {
                    suppressAuth: true
                }
            );

        if (!eo) {
            return {
                ok: false,
                mensaje:
                    "Empresa Operadora no encontrada."
            };
        }

        eo.descripcionEo =
            sanitizeCommunityRichText(
                descripcionEo
            );

        const newLogo =
            normalizeWixImageUrl(
                logoEO
            );

        if (newLogo) {
            eo.logoEo =
                newLogo;
        }

        eo.fechaActualizacion =
            new Date();

        await wixData.update(
            CMS_EO,
            eo,
            {
                suppressAuth: true
            }
        );

        // La respuesta se construye desde una lectura nueva del CMS.
        // Así el avatar sólo refleja lo realmente persistido en logoEo.
        const persisted =
            await wixData.get(
                CMS_EO,
                eoId,
                {
                    suppressAuth: true
                }
            );

        if (!persisted) {
            return {
                ok: false,
                mensaje:
                    "No fue posible verificar la identidad guardada."
            };
        }

        if (
            newLogo &&
            !clean(
                persisted.logoEo
            )
        ) {
            return {
                ok: false,
                mensaje:
                    "La imagen se cargó, pero no quedó registrada en SCaD_EO.logoEo."
            };
        }

        return {
            ok: true,
            mensaje:
                "Identidad de la Comunidad actualizada.",
            identity:
                mapEOIdentity(
                    persisted
                )
        };
    }
);

function mapEOIdentity(eo = {}) {
    return {
        id:
            clean(
                eo._id
            ),
        codigoEO:
            clean(
                eo.codigoEO
            ),
        nombre:
            clean(
                eo.nombreVisible ||
                eo.nombre
            ),
        logoEO:
            normalizeWixImageUrl(
                eo.logoEo
            ),
        descripcionEo:
            String(
                eo.descripcionEo ||
                ""
            )
    };
}

function normalizeWixImageUrl(value) {

    const raw =
        clean(
            value
        );

    if (!raw) {
        return "";
    }

    if (
        /^https?:\/\//i.test(
            raw
        )
    ) {
        return raw;
    }

    const match =
        raw.match(
            /^wix:image:\/\/v1\/([^/#?]+)(?:\/[^#?]*)?(?:#.*)?$/i
        );

    if (!match) {
        return raw;
    }

    return (
        "https://static.wixstatic.com/media/" +
        match[1]
    );
}

function sanitizeCommunityRichText(value) {
    let html =
        String(
            value ||
            ""
        );

    html = html
        .replace(
            /<\/?(?:script|style|iframe|object|embed|form|input|button|textarea|select)[^>]*>/gi,
            ""
        )
        .replace(
            /\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
            ""
        )
        .replace(
            /\sstyle\s*=\s*(?:"[^"]*"|'[^']*')/gi,
            ""
        );

    html = html.replace(
        /<a\b([^>]*)>/gi,
        (_, attrs = "") => {
            const href =
                String(attrs)
                    .match(
                        /href\s*=\s*["'](https?:\/\/[^"']+)["']/i
                    );

            return href
                ? `<a href="${href[1]}" target="_blank" rel="noopener noreferrer">`
                : "";
        }
    );

    html = html.replace(
        /<(?!\/?(?:p|br|strong|b|em|i|ul|ol|li|a)\b)[^>]+>/gi,
        ""
    );

    return html.slice(
        0,
        12000
    );
}

// =====================================================
// EO · POLÍTICA DE ADMISIÓN
// =====================================================
//
// SCaD_EO.modoAcceso:
//   SIN_CONFIGURAR | CONTROLADO | LIBRE
//
// SCaD_EO.accesoPricing:
//   válido únicamente en CONTROLADO.
//
// SCaD_EO.accesoCodigo:
//   válido únicamente en CONTROLADO.
//
// Regla:
// - SIN_CONFIGURAR: no admite registros nuevos.
// - CONTROLADO: requiere Pricing y/o Código.
// - LIBRE: no requiere Pricing ni Código.
// =====================================================

export const sysGetEOAccessPolicy = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = ""
    } = {}) => {

        const context =
            await scadRequireEOAdmin(
                app,
                codigoEO
            );

        if (!context.ok) {
            return context;
        }

        return {
            ok: true,
            policy:
                mapEOAccessPolicy(
                    context.eo
                )
        };
    }
);

export const sysSaveEOAccessPolicy = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = "",
        modoAcceso = "SIN_CONFIGURAR",
        accesoPricing = false,
        accesoCodigo = false,
        accesoDirecto = undefined
    } = {}) => {

        const context =
            await scadRequireEOAdmin(
                app,
                codigoEO
            );

        if (!context.ok) {
            return context;
        }

        const modo =
            normalizeAccessMode(
                modoAcceso
            );

        if (!modo) {
            return {
                ok: false,
                code: "ACCESS_MODE_INVALID",
                mensaje:
                    "El modo de acceso no es válido."
            };
        }

        const usuariosIlimitados =
            context.eo?.usuariosIlimitados === true;

        // v0.11.19: Acceso libre es decisión de la EO en cualquier plan.
        // No depende de usuariosIlimitados; el cupo (limiteUsuarios) sigue aplicando.

        if (
            usuariosIlimitados &&
            accesoCodigo === true
        ) {
            return {
                ok: false,
                code: "CODE_NOT_APPLICABLE_TO_UNLIMITED",
                mensaje:
                    "Los códigos de acceso no aplican a una EO con modalidad Libre."
            };
        }

        let pricing =
            accesoPricing === true;

        let codigo =
            accesoCodigo === true;

        if (
            modo === "CONTROLADO" &&
            !pricing &&
            !codigo
        ) {
            return {
                ok: false,
                code: "ACCESS_METHOD_REQUIRED",
                mensaje:
                    "En acceso controlado debes habilitar Pricing, Código o ambos."
            };
        }

        if (
            modo !== "CONTROLADO"
        ) {
            pricing = false;
            codigo = false;
        }

        const eo =
            context.eo;

        eo.modoAcceso =
            modo;

        eo.accesoPricing =
            pricing;

        eo.accesoCodigo =
            codigo;
 
        // Registro directo (pre-registro por correo) es independiente del
        // modo de acceso. Sólo se modifica cuando se envía explícitamente.
        if (
            typeof accesoDirecto === "boolean"
        ) {
            eo.accesoDirecto =
                accesoDirecto;
        }

        if (
            modo === "LIBRE"
        ) {
            eo.pricingPlanIds = [];
        }

        eo.fechaActualizacion =
            new Date();

        const saved =
            await wixData.update(
                CMS_EO,
                eo,
                {
                    suppressAuth: true
                }
            );

        return {
            ok: true,
            mensaje:
                modo === "SIN_CONFIGURAR"
                    ? "Registro de nuevos usuarios bloqueado."
                    : (
                        modo === "LIBRE"
                            ? "Acceso libre activado."
                            : "Acceso controlado actualizado."
                    ),
            policy:
                mapEOAccessPolicy(
                    saved
                )
        };
    }
);

function normalizeAccessMode(
    value
) {

    const mode =
        clean(value)
            .toUpperCase();

    return [
        "SIN_CONFIGURAR",
        "CONTROLADO",
        "LIBRE"
    ].includes(mode)
        ? mode
        : "";
}

function mapEOAccessPolicy(
    eo = {}
) {

    const modo =
        normalizeAccessMode(
            eo.modoAcceso
        ) ||
        "SIN_CONFIGURAR";

    return {
        modoAcceso:
            modo,

        accesoPricing:
            modo === "CONTROLADO" &&
            eo.accesoPricing === true,

        accesoCodigo:
            modo === "CONTROLADO" &&
            eo.accesoCodigo === true,
 
        accesoDirecto:
            eo.accesoDirecto === true
    };
}

// =====================================================
// EO · PRICING · CONSULTAR CONFIGURACIÓN
// =====================================================
//
// La configuración pertenece a la EO, pero se administra
// desde el Panel ADM EO.
//
// SCaD_EO.pricingPlanIds:
//   ARRAY_STRING con 0..N IDs técnicos de Wix Pricing.
//
// El navegador recibe:
//   - nombre del plan
//   - slug
//   - ID técnico para selección
//
// No se replican órdenes, pagos, vigencias ni suscripciones.
// =====================================================

export const sysGetEOPricingConfig = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = ""
    } = {}) => {
        // v0.11.14: control de acceso
        const acceso = await requireScadOrEOAdmin(app, codigoEO);
        if (!acceso.ok) return acceso;


        const appCode =
            token(
                app,
                30
            );

        const eoCode =
            normalizeCodigoEO(
                codigoEO
            );

        if (!appCode) {
            return {
                ok: false,
                mensaje:
                    "APP no especificada."
            };
        }

        if (!eoCode) {
            return {
                ok: false,
                mensaje:
                    "Código EO no válido."
            };
        }

        const eo =
            await findEOByCode(
                appCode,
                eoCode
            );

        if (!eo) {
            return {
                ok: false,
                code:
                    "EO_NOT_FOUND",
                mensaje:
                    "La Empresa Operadora no existe en esa APP."
            };
        }

        if (eo.activo !== true) {
            return {
                ok: false,
                code:
                    "EO_INACTIVE",
                mensaje:
                    "La Empresa Operadora está inactiva."
            };
        }

        const plans =
            await listSelectablePricingPlans();

        return {
            ok: true,
            plans,
            selectedPlanIds:
                normalizePricingPlanIds(
                    eo.pricingPlanIds
                )
        };
    }
);

// =====================================================
// EO · PRICING · GUARDAR CONFIGURACIÓN
// =====================================================

export const sysSaveEOPricingConfig = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = "",
        planIds = []
    } = {}) => {
        // v0.11.14: control de acceso
        const acceso = await requireScadOrEOAdmin(app, codigoEO);
        if (!acceso.ok) return acceso;


        const appCode =
            token(
                app,
                30
            );

        const eoCode =
            normalizeCodigoEO(
                codigoEO
            );

        if (!appCode) {
            return {
                ok: false,
                mensaje:
                    "APP no especificada."
            };
        }

        if (!eoCode) {
            return {
                ok: false,
                mensaje:
                    "Código EO no válido."
            };
        }

        const eo =
            await findEOByCode(
                appCode,
                eoCode
            );

        if (!eo) {
            return {
                ok: false,
                code:
                    "EO_NOT_FOUND",
                mensaje:
                    "La Empresa Operadora no existe en esa APP."
            };
        }

        if (eo.activo !== true) {
            return {
                ok: false,
                code:
                    "EO_INACTIVE",
                mensaje:
                    "La Empresa Operadora está inactiva."
            };
        }

        const policy =
            mapEOAccessPolicy(
                eo
            );

        if (
            policy.modoAcceso !== "CONTROLADO" ||
            policy.accesoPricing !== true
        ) {
            return {
                ok: false,
                code: "PRICING_NOT_ENABLED",
                mensaje:
                    "El acceso por Pricing no está habilitado para esta EO."
            };
        }

        const requestedIds =
            normalizePricingPlanIds(
                planIds
            );

        const plans =
            await listSelectablePricingPlans();

        const availableIds =
            new Set(
                plans.map(
                    plan =>
                        plan.id
                )
            );

        const invalidIds =
            requestedIds.filter(
                id =>
                    !availableIds.has(id)
            );

        if (invalidIds.length) {
            return {
                ok: false,
                code:
                    "PRICING_PLAN_INVALID",
                mensaje:
                    "Uno o más planes seleccionados ya no están disponibles en Wix Pricing."
            };
        }

        eo.pricingPlanIds =
            requestedIds;

        eo.fechaActualizacion =
            new Date();

        await wixData.update(
            CMS_EO,
            eo,
            {
                suppressAuth: true
            }
        );

        return {
            ok: true,
            mensaje:
                requestedIds.length
                    ? "Planes de acceso actualizados."
                    : "No hay planes Pricing conectados a esta EO.",
            plans,
            selectedPlanIds:
                requestedIds
        };
    }
);

// =====================================================
// PRICING · PLANES SELECCIONABLES
// =====================================================

async function listSelectablePricingPlans() {

    const result =
        await wixData
            .query(
                "PaidPlans/Plans"
            )
            .limit(
                1000
            )
            .find({
                suppressAuth: true
            });

    return (
        result.items ||
        []
    )
        .map(
            plan => ({
                id:
                    clean(
                        plan._id
                    ),

                name:
                    clean(
                        plan.name
                    ),

                slug:
                    ""
            })
        )
        .filter(
            plan =>
                Boolean(
                    plan.id
                )
        )
        .sort(
            (a, b) =>
                a.name.localeCompare(
                    b.name,
                    "es",
                    {
                        sensitivity:
                            "base"
                    }
                )
        );
}

function normalizePricingPlanIds(
    values
) {

    if (!Array.isArray(values)) {
        return [];
    }

    return [
        ...new Set(
            values
                .map(
                    value =>
                        clean(value)
                )
                .filter(Boolean)
        )
    ];
}

// =====================================================
// USR · VALIDAR CREACIÓN O REACTIVACIÓN EN APP/EO
// =====================================================
//
// No compra, cancela ni modifica Wix Pricing Plans.
// No crea ni reactiva SCaD_USR.
// Devuelve la decisión global que debe respetar el módulo
// propio de cada APP antes de reflejar el acceso por plan.
//
// Usuario ya activo en la misma APP/EO:
//   permitido; no consume otro lugar.
//
// Usuario nuevo o inactivo:
//   requiere capacidad cuando la EO es LIMITADA.
// =====================================================

export const sysValidateEOUserActivation = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = "",
        memberId = ""
    } = {}) => {
        // v0.11.14: control de acceso
        const acceso = await requireScadOrEOAdmin(app, codigoEO);
        if (!acceso.ok) return acceso;


        const appCode =
            token(app, 30);

        const eoCode =
            normalizeCodigoEO(codigoEO);

        const wixMemberId =
            clean(memberId);

        if (!appCode || !eoCode || !wixMemberId) {
            return {
                ok: false,
                permitido: false,
                code: "ACTIVATION_CONTEXT_INVALID",
                mensaje:
                    "Faltan APP, Código EO o memberId para validar la activación."
            };
        }

        const eo =
            await findEOByCode(
                appCode,
                eoCode
            );

        if (!eo || eo.activo !== true) {
            return {
                ok: false,
                permitido: false,
                code:
                    eo
                        ? "EO_INACTIVE"
                        : "EO_NOT_FOUND",
                mensaje:
                    eo
                        ? "La Empresa Operadora está inactiva."
                        : "La Empresa Operadora no existe en esa APP."
            };
        }

        const existing =
            await wixData
                .query(CMS_USR)
                .eq("memberId", wixMemberId)
                .eq("app", appCode)
                .eq(
                    "enteOperador",
                    clean(eo.codigoContexto)
                )
                .limit(2)
                .find({
                    suppressAuth: true
                });

        if (existing.items.length > 1) {
            return {
                ok: false,
                permitido: false,
                code: "DUPLICATE_USR_CONTEXT",
                mensaje:
                    "Existe más de un SCaD_USR para ese miembro en la misma APP/EO."
            };
        }

        const usr =
            existing.items[0] ||
            null;

        if (usr?.activo === true) {
            return {
                ok: true,
                permitido: true,
                consumeCupo: false,
                accion: "YA_ACTIVO",
                estadoCapacidadUsuarios:
                    eo.usuariosIlimitados === true
                        ? "SIN_LIMITE"
                        : null
            };
        }

        if (eo.usuariosIlimitados === true) {
            return {
                ok: true,
                permitido: true,
                consumeCupo: true,
                accion:
                    usr
                        ? "REACTIVAR"
                        : "CREAR",
                estadoCapacidadUsuarios:
                    "SIN_LIMITE"
            };
        }

        const consumo =
            await getEOActiveUsage(eo);

        const capacidad =
            getUserCapacityState({
                usuariosIlimitados: false,
                limiteUsuarios:
                    Number.isInteger(eo.limiteUsuarios)
                        ? eo.limiteUsuarios
                        : null,
                usuariosActivos:
                    consumo.usuariosActivos
            });

        const bloqueado =
            capacidad.estadoCapacidadUsuarios ===
                "LIMITE_ALCANZADO" ||
            capacidad.estadoCapacidadUsuarios ===
                "EXCEDENTE" ||
            capacidad.estadoCapacidadUsuarios ===
                "SIN_CONFIGURAR";

        if (bloqueado) {
            return {
                ok: true,
                permitido: false,
                consumeCupo: true,
                accion:
                    usr
                        ? "REACTIVAR"
                        : "CREAR",
                code:
                    capacidad.estadoCapacidadUsuarios === "SIN_CONFIGURAR"
                        ? "USER_LIMIT_NOT_CONFIGURED"
                        : "USER_LIMIT_REACHED",
                mensaje:
                    capacidad.estadoCapacidadUsuarios === "EXCEDENTE"
                        ? `La EO excede su límite por ${capacidad.usuariosExcedentes} usuario(s). La compra no puede activar acceso en esta APP/EO.`
                        : capacidad.estadoCapacidadUsuarios === "SIN_CONFIGURAR"
                            ? "La EO no tiene configurado un límite de usuarios válido."
                            : "La EO alcanzó su límite de usuarios. La compra no puede activar acceso en esta APP/EO.",
                usuariosActivos:
                    consumo.usuariosActivos,
                limiteUsuarios:
                    Number.isInteger(eo.limiteUsuarios)
                        ? eo.limiteUsuarios
                        : null,
                usuariosDisponibles:
                    capacidad.usuariosDisponibles,
                usuariosExcedentes:
                    capacidad.usuariosExcedentes,
                estadoCapacidadUsuarios:
                    capacidad.estadoCapacidadUsuarios
            };
        }

        return {
            ok: true,
            permitido: true,
            consumeCupo: true,
            accion:
                usr
                    ? "REACTIVAR"
                    : "CREAR",
            usuariosActivos:
                consumo.usuariosActivos,
            limiteUsuarios:
                eo.limiteUsuarios,
            usuariosDisponibles:
                capacidad.usuariosDisponibles,
            usuariosExcedentes:
                0,
            estadoCapacidadUsuarios:
                capacidad.estadoCapacidadUsuarios
        };
    }
);

// =====================================================
// CÓDIGOS INDIVIDUALES · LISTAR
// =====================================================

export const sysListAccessCodes = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = "",
        limit = 250
    } = {}) => {
        // v0.11.14: control de acceso
        const acceso = await requireScadOrEOAdmin(app, codigoEO);
        if (!acceso.ok) return acceso;


        const appCode = token(app, 30);
        const eoCode = normalizeCodigoEO(codigoEO);

        let query =
            wixData.query(CMS_CODIGOS);

        if (appCode) {
            query = query.eq(
                "app",
                appCode
            );
        }

        if (eoCode) {
            query = query.eq(
                "enteOperador",
                eoCode
            );
        }

        const safeLimit =
            Math.max(
                1,
                Math.min(
                    Number(limit) || 250,
                    1000
                )
            );

        const result =
            await query
                .descending("fechaAlta")
                .limit(safeLimit)
                .find({
                    suppressAuth: true
                });

        return {
            ok: true,
            items:
                result.items.map(
                    mapAccessCode
                )
        };
    }
);

// =====================================================
// CÓDIGOS INDIVIDUALES · GENERAR
// =====================================================

export const sysGenerateAccessCode = webMethod(
    Permissions.SiteMember,
    async ({
        app,
        codigoEO,
        referencia = ""
    } = {}) => {
        // v0.11.14: control de acceso
        const acceso = await requireScadOrEOAdmin(app, codigoEO);
        if (!acceso.ok) return acceso;


        const appCode =
            token(
                app,
                30
            );

        const eoCode =
            normalizeCodigoEO(
                codigoEO
            );

        if (!appCode) {
            return {
                ok: false,
                mensaje:
                    "APP no especificada."
            };
        }

        if (!eoCode) {
            return {
                ok: false,
                mensaje:
                    "Código EO no válido."
            };
        }

        const eo =
            await findEOByCode(
                appCode,
                eoCode
            );

        if (!eo) {
            return {
                ok: false,
                code:
                    "EO_NOT_FOUND",
                mensaje:
                    "La Empresa Operadora no existe en esa APP."
            };
        }

        if (eo.activo !== true) {
            return {
                ok: false,
                code:
                    "EO_INACTIVE",
                mensaje:
                    "La Empresa Operadora está inactiva."
            };
        }

        if (eo.usuariosIlimitados === true) {
            return {
                ok: false,
                code: "CODE_NOT_APPLICABLE_TO_UNLIMITED",
                mensaje:
                    "Los códigos de acceso no aplican a una EO con modalidad Libre."
            };
        }

        const consumo =
            await getEOActiveUsage(eo);

        const capacidad =
            getUserCapacityState({
                usuariosIlimitados: false,
                limiteUsuarios:
                    Number.isInteger(eo.limiteUsuarios)
                        ? eo.limiteUsuarios
                        : null,
                usuariosActivos:
                    consumo.usuariosActivos
            });

        if (
            capacidad.estadoCapacidadUsuarios ===
                "LIMITE_ALCANZADO" ||
            capacidad.estadoCapacidadUsuarios ===
                "EXCEDENTE"
        ) {
            return {
                ok: false,
                code: "USER_LIMIT_REACHED",
                mensaje:
                    capacidad.estadoCapacidadUsuarios === "EXCEDENTE"
                        ? `No se pueden emitir códigos: la EO excede su límite por ${capacidad.usuariosExcedentes} usuario(s).`
                        : "No se pueden emitir códigos: la EO alcanzó su límite de usuarios."
            };
        }

        const policy =
            mapEOAccessPolicy(
                eo
            );

        if (
            policy.modoAcceso !== "CONTROLADO" ||
            policy.accesoCodigo !== true
        ) {
            return {
                ok: false,
                code: "CODE_ACCESS_NOT_ENABLED",
                mensaje:
                    "El acceso por código no está habilitado para esta EO."
            };
        }

        const codigo =
            await generateUniqueAccessCode();

        const now =
            new Date();

        const fechaVencimiento =
            addDays(
                now,
                MAX_VIGENCIA_DIAS
            );

        const item = {
            codigo,
            app:
                appCode,

            // En esta colección se usa codigoEO:
            // identificador global e inmutable de la EO.
            enteOperador:
                eoCode,

            activo:
                true,

            usado:
                false,

            memberIdUso:
                "",

            fechaAlta:
                now,

            fechaVencimiento,

            fechaUso:
                null,

            fechaRevocacion:
                null,

            referencia:
                clean(referencia)
        };

        const saved =
            await wixData.insert(
                CMS_CODIGOS,
                item,
                {
                    suppressAuth: true
                }
            );

        return {
            ok: true,
            mensaje:
                "Código generado.",
            codigo:
                mapAccessCode(saved)
        };
    }
);

// =====================================================
// CÓDIGOS INDIVIDUALES · REVOCAR
// =====================================================

export const sysRevokeAccessCode = webMethod(
    Permissions.SiteMember,
    async ({ id } = {}) => {

        const codeId =
            clean(id);

        if (!codeId) {
            return {
                ok: false,
                mensaje:
                    "Código no especificado."
            };
        }

        const current =
            await wixData.get(
                CMS_CODIGOS,
                codeId,
                {
                    suppressAuth: true
                }
            );

        if (!current) {
            return {
                ok: false,
                mensaje:
                    "Código no encontrado."
            };
        }

        // v0.11.14: control de acceso (admin SCaD o ADM de la EO del código)
        const acceso = await requireScadOrEOAdmin(current.app, current.enteOperador);
        if (!acceso.ok) return acceso;

        if (current.usado === true) {
            return {
                ok: false,
                code:
                    "CODE_ALREADY_USED",
                mensaje:
                    "Un código utilizado no puede revocarse."
            };
        }

        if (isExpired(current)) {
            return {
                ok: false,
                code:
                    "CODE_EXPIRED",
                mensaje:
                    "El código ya está vencido."
            };
        }

        if (current.activo !== true) {
            return {
                ok: true,
                mensaje:
                    "El código ya estaba revocado.",
                codigo:
                    mapAccessCode(current)
            };
        }

        const now =
            new Date();

        current.activo =
            false;

        current.fechaRevocacion =
            now;

        const saved =
            await wixData.update(
                CMS_CODIGOS,
                current,
                {
                    suppressAuth: true
                }
            );

        return {
            ok: true,
            mensaje:
                "Código revocado.",
            codigo:
                mapAccessCode(saved)
        };
    }
);

// =====================================================
// CÓDIGOS INDIVIDUALES · DEPURAR
// =====================================================
//
// El método permite ejecutar la depuración desde un proceso programado
// posterior sin crear otro backend.
//
// Política actual de prueba:
// - utilizado: borrar 90 días después de fechaUso
// - revocado: borrar 90 días después de fechaRevocacion
// - vencido sin uso: borrar 90 días después de fechaVencimiento
//
// No borra códigos disponibles.
// =====================================================

export const sysPurgeAccessCodes = webMethod(
    Permissions.SiteMember,
    async () => {
        // v0.11.14: control de acceso
        const acceso = await requireScadAdmin();
        if (!acceso.ok) return acceso;


        const now =
            new Date();

        let skip = 0;
        const pageSize = 1000;
        const ids = [];
        let hasMore = true;

        while (hasMore) {

            const result =
                await wixData
                    .query(CMS_CODIGOS)
                    .skip(skip)
                    .limit(pageSize)
                    .find({
                        suppressAuth: true
                    });

            for (
                const item of result.items
            ) {
                const baseDate =
                    purgeBaseDate(item);

                if (!baseDate) {
                    continue;
                }

                const purgeDate =
                    addDays(
                        baseDate,
                        RETENCION_DIAS
                    );

                if (
                    now.getTime() >=
                    purgeDate.getTime()
                ) {
                    ids.push(
                        item._id
                    );
                }
            }

            hasMore =
                result.items.length ===
                pageSize;

            skip += pageSize;
        }

        let eliminados = 0;

        for (const id of ids) {
            await wixData.remove(
                CMS_CODIGOS,
                id,
                {
                    suppressAuth: true
                }
            );

            eliminados += 1;
        }

        return {
            ok: true,
            eliminados,
            retencionDias:
                RETENCION_DIAS
        };
    }
);

// =====================================================
// CÓDIGO EO · PROGRESIVO
// =====================================================

async function generarSiguienteCodigoEO() {

    let skip = 0;
    const pageSize = 1000;
    let max = 0;
    let hasMore = true;

    while (hasMore) {

        const result =
            await wixData
                .query(CMS_EO)
                .skip(skip)
                .limit(pageSize)
                .find({
                    suppressAuth: true
                });

        for (
            const item of result.items
        ) {
            const match =
                clean(item?.codigoEO)
                    .toUpperCase()
                    .match(/^EO(\d+)$/);

            if (!match) {
                continue;
            }

            const value =
                Number(match[1]);

            if (
                Number.isFinite(value) &&
                value > max
            ) {
                max = value;
            }
        }

        hasMore =
            result.items.length ===
            pageSize;

        skip += pageSize;
    }

    const next =
        max + 1;

    return (
        "EO" +
        String(next).padStart(
            3,
            "0"
        )
    );
}

// =====================================================
// CÓDIGO INDIVIDUAL · GENERACIÓN
// =====================================================

async function generateUniqueAccessCode() {

    for (
        let attempt = 0;
        attempt < 20;
        attempt += 1
    ) {
        const codigo =
            buildRandomAccessCode();

        const existing =
            await wixData
                .query(CMS_CODIGOS)
                .eq(
                    "codigo",
                    codigo
                )
                .limit(1)
                .find({
                    suppressAuth: true
                });

        if (
            !existing.items.length
        ) {
            return codigo;
        }
    }

    throw new Error(
        "No fue posible generar un código único."
    );
}

function buildRandomAccessCode() {

    const alphabet =
        "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    let raw = "";

    for (
        let i = 0;
        i < 10;
        i += 1
    ) {
        raw +=
            alphabet.charAt(
                Math.floor(
                    Math.random() *
                    alphabet.length
                )
            );
    }

    return (
        raw.slice(0, 5) +
        "-" +
        raw.slice(5)
    );
}

// =====================================================
// EO · BUSCAR POR CÓDIGO
// =====================================================

async function findEOByCode(
    app,
    codigoEO
) {

    const result =
        await wixData
            .query(CMS_EO)
            .eq(
                "app",
                app
            )
            .eq(
                "codigoEO",
                codigoEO
            )
            .limit(2)
            .find({
                suppressAuth: true
            });

    return (
        result.items.length === 1
            ? result.items[0]
            : null
    );
}

// =====================================================
// REFERENCIA DE CONTEXTO
// =====================================================

function buildCodigoContexto(
    codigoEO,
    app,
    idEO
) {
    return (
        `${codigoEO}-${app}-${idEO}`
    );
}

// =====================================================
// NORMALIZACIÓN EO
// =====================================================

function normalizeEOInput(input) {

    return {
        id:
            clean(input.id),

        app:
            token(
                input.app,
                30
            ),

        nombre:
            clean(
                input.nombre
            ),

        nombreVisible:
            clean(
                input.nombreVisible
            ),

        idEO:
            token(
                input.idEO,
                20
            ),

        usuariosIlimitados:
            input.usuariosIlimitados === true,

        limiteUsuarios:
            input.usuariosIlimitados === true
                ? null
                : normalizeRequiredLimit(
                    input.limiteUsuarios
                ),

        limiteDocumentos:
            normalizeRequiredLimit(
                input.limiteDocumentos
            ),

        limiteRoles:
            normalizeRequiredLimit(
                input.limiteRoles
            ),

        limiteTiposEvento:
            normalizeRequiredLimit(
                input.limiteTiposEvento
            ),

        evidenciasBit:
            input.evidenciasBit === true,

        // Almacenamiento SYS · referencia estable a carpeta Wix Media
        // destinada a evidencias de esta EO.
        carpetaEvidenciasId:
            clean(input.carpetaEvidenciasId),

        carpetaAvataresId:
            clean(input.carpetaAvataresId),

        // Autorización SYS · módulo Pagos.
        // Persistencia contractual en SCaD_EO.
        sysPagos:
            input.sysPagos === true,

        // Compatibilidad:
        // acepta el nuevo nombre semántico y el nombre anterior.
        codigoLocalizacion:
            clean(
                input.codigoLocalizacion ??
                input.codigoAcceso
            ),

        localizable:
            input.localizable === true,

        activo:
            input.activo === true,

        admPrincipal: {
            memberId:
                clean(input.admPrincipal?.memberId),

            email:
                normalizeEmail(
                    input.admPrincipal?.email
                ),

            nombre:
                clean(
                    input.admPrincipal?.nombre
                ),

            apellidoPaterno:
                clean(
                    input.admPrincipal?.apellidoPaterno
                ),

            apellidoMaterno:
                clean(
                    input.admPrincipal?.apellidoMaterno
                ),

            nombreVisible:
                clean(
                    input.admPrincipal?.nombreVisible
                ),

            telefono:
                clean(
                    input.admPrincipal?.telefono
                )
        },

        admSys: {
            memberId:
                clean(input.admSys?.memberId),

            email:
                normalizeEmail(
                    input.admSys?.email
                ),

            nombre:
                clean(
                    input.admSys?.nombre
                ),

            apellidoPaterno:
                clean(
                    input.admSys?.apellidoPaterno
                ),

            apellidoMaterno:
                clean(
                    input.admSys?.apellidoMaterno
                ),

            nombreVisible:
                clean(
                    input.admSys?.nombreVisible
                ),

            telefono:
                clean(
                    input.admSys?.telefono
                )
        }
    };
}

// =====================================================
// VALIDACIÓN APP PARA ALTA DE EO
// =====================================================

async function validateActiveApp(app) {

    const appCode =
        token(
            app,
            30
        );

    if (!appCode) {
        return {
            ok: false,
            code:
                "APP_REQUIRED",
            mensaje:
                "Selecciona la APP."
        };
    }

    const result =
        await wixData
            .query(CMS_MNS_APPS)
            .eq("nombre", appCode)
            .eq("activo", true)
            .limit(2)
            .find({
                suppressAuth: true
            });

    if (result.items.length !== 1) {
        return {
            ok: false,
            code:
                result.items.length > 1
                    ? "APP_DUPLICATE"
                    : "APP_NOT_AVAILABLE",
            mensaje:
                result.items.length > 1
                    ? "La APP está duplicada en MNS_Apps. Corrige el catálogo antes de registrar la EO."
                    : "La APP seleccionada no existe o no está activa en MNS_Apps."
        };
    }

    return {
        ok: true,
        app: appCode
    };
}

// =====================================================
// VALIDACIÓN EO
// =====================================================

function validateEO(data) {

    if (!data.app) {
        return {
            ok: false,
            mensaje:
                "Captura la APP."
        };
    }

    if (!data.nombre) {
        return {
            ok: false,
            mensaje:
                "Captura el nombre de la Empresa Operadora."
        };
    }

    if (!data.idEO) {
        return {
            ok: false,
            mensaje:
                "Captura el ID EO."
        };
    }

    if (
        !data.usuariosIlimitados &&
        data.limiteUsuarios === null
    ) {
        return {
            ok: false,
            mensaje:
                "Captura el límite de usuarios. Debe ser un número entero mayor o igual a 0."
        };
    }

    if (data.limiteDocumentos === null) {
        return {
            ok: false,
            mensaje:
                "Captura el límite de documentos. Debe ser un número entero mayor o igual a 0."
        };
    }

    if (data.limiteTiposEvento === null) {
        return {
            ok: false,
            mensaje:
                "Captura el límite de Tipos de Evento BIT. Debe ser un número entero mayor o igual a 0."
        };
    }

    return {
        ok: true
    };
}

// =====================================================
// UNICIDAD EO
// =====================================================

async function validateEOUniqueness({
    id,
    app,
    idEO,
    codigoContexto
}) {

    let contextQuery =
        wixData
            .query(CMS_EO)
            .eq(
                "codigoContexto",
                codigoContexto
            );

    if (id) {
        contextQuery =
            contextQuery.ne(
                "_id",
                id
            );
    }

    const contextResult =
        await contextQuery
            .limit(1)
            .find({
                suppressAuth: true
            });

    if (
        contextResult.items.length
    ) {
        return {
            ok: false,
            mensaje:
                "Ya existe esa Referencia de contexto."
        };
    }

    let idQuery =
        wixData
            .query(CMS_EO)
            .eq(
                "app",
                app
            )
            .eq(
                "codigoCliente",
                idEO
            );

    if (id) {
        idQuery =
            idQuery.ne(
                "_id",
                id
            );
    }

    const idResult =
        await idQuery
            .limit(1)
            .find({
                suppressAuth: true
            });

    if (
        idResult.items.length
    ) {
        return {
            ok: false,
            mensaje:
                "Ese ID EO ya está utilizado en la APP. Modifícalo."
        };
    }

    return {
        ok: true
    };
}

// =====================================================
// CÓDIGOS · ESTADO / DEPURACIÓN
// =====================================================

function accessCodeStatus(item) {

    if (item?.usado === true) {
        return "UTILIZADO";
    }

    if (item?.activo !== true) {
        return "REVOCADO";
    }

    if (isExpired(item)) {
        return "VENCIDO";
    }

    return "DISPONIBLE";
}

function isExpired(item) {

    const fechaAlta =
        toDate(
            item?.fechaAlta
        );

    const fechaVencimiento =
        toDate(
            item?.fechaVencimiento
        );

    if (
        !fechaAlta ||
        !fechaVencimiento
    ) {
        return true;
    }

    const maxSystemDate =
        addDays(
            fechaAlta,
            MAX_VIGENCIA_DIAS
        );

    const effectiveDate =
        fechaVencimiento <
        maxSystemDate
            ? fechaVencimiento
            : maxSystemDate;

    return (
        new Date().getTime() >
        effectiveDate.getTime()
    );
}

function purgeBaseDate(item) {

    if (item?.usado === true) {
        return toDate(
            item?.fechaUso
        );
    }

    if (
        item?.activo !== true
    ) {
        return toDate(
            item?.fechaRevocacion
        );
    }

    if (isExpired(item)) {
        const alta =
            toDate(
                item?.fechaAlta
            );

        const stored =
            toDate(
                item?.fechaVencimiento
            );

        if (!alta || !stored) {
            return stored || alta;
        }

        const maxSystem =
            addDays(
                alta,
                MAX_VIGENCIA_DIAS
            );

        return (
            stored < maxSystem
                ? stored
                : maxSystem
        );
    }

    return null;
}

// =====================================================
// ADM PRINCIPAL · HELPERS
// =====================================================

function validateAdmInput(adm = {}) {

    if (!clean(adm.memberId)) {
        return {
            ok: false,
            mensaje:
                "Primero valida el correo del ADM Principal."
        };
    }

    if (!normalizeEmail(adm.email)) {
        return {
            ok: false,
            mensaje:
                "Captura el correo del ADM Principal."
        };
    }

    if (
        !clean(adm.nombre) ||
        !clean(adm.apellidoPaterno) ||
        !clean(adm.apellidoMaterno) ||
        !clean(adm.nombreVisible)
    ) {
        return {
            ok: false,
            mensaje:
                "Completa nombre, apellidos y nombre de presentación del ADM Principal."
        };
    }

    if (!clean(adm.telefono)) {
        return {
            ok: false,
            mensaje:
                "Captura el WhatsApp del ADM Principal."
        };
    }

    return {
        ok: true
    };
}

function validateAdmSysInput(adm = {}) {

    if (!clean(adm.memberId)) {
        return {
            ok: false,
            mensaje:
                "Primero valida el correo del admSYS."
        };
    }

    if (!normalizeEmail(adm.email)) {
        return {
            ok: false,
            mensaje:
                "Captura el correo del admSYS."
        };
    }

    if (
        !clean(adm.nombre) ||
        !clean(adm.apellidoPaterno) ||
        !clean(adm.apellidoMaterno) ||
        !clean(adm.nombreVisible)
    ) {
        return {
            ok: false,
            mensaje:
                "Completa nombre, apellidos y nombre de presentación del admSYS."
        };
    }

    if (!clean(adm.telefono)) {
        return {
            ok: false,
            mensaje:
                "Captura el WhatsApp del admSYS."
        };
    }

    return { ok: true };
}

async function findWixMemberByEmail(email) {

    const correo =
        normalizeEmail(email);

    if (!correo) {
        return {
            ok: false,
            mensaje:
                "Captura el correo del ADM Principal."
        };
    }

    try {
        const result =
            await wixData
                .query(CMS_WIX_MEMBERS)
                .eq("loginEmail", correo)
                .limit(2)
                .find({
                    suppressAuth: true
                });

        if (!result.items.length) {
            return {
                ok: false,
                mensaje:
                    "No se encontró un miembro Wix registrado con ese correo."
            };
        }

        if (result.items.length > 1) {
            return {
                ok: false,
                mensaje:
                    "Se encontró más de un miembro Wix con ese correo."
            };
        }

        const member =
            result.items[0];

        return {
            ok: true,
            memberId:
                clean(member._id),
            loginEmail:
                normalizeEmail(
                    member.loginEmail ||
                    correo
                )
        };

    } catch (error) {
        console.error(
            "SYS EO | Wix Member por correo:",
            error
        );

        return {
            ok: false,
            mensaje:
                "No fue posible consultar Wix Members por correo."
        };
    }
}

async function ensureEOUsr({
    memberId,
    email,
    nombre,
    apellidoPaterno,
    apellidoMaterno,
    nombreVisible,
    telefono,
    app,
    codigoContexto,
    activoInicial
}) {

    // TVD usa identidad fundamental; TVD_USR conserva el vínculo funcional por EO.
    if (token(app, 30) === "TVD") {
        return tvdResolverIdentidadSYS({ memberId, email, codigoContexto });
    }

    const nombreUsr =
        clean(nombre);

    const apellidoPaternoUsr =
        clean(apellidoPaterno);

    const apellidoMaternoUsr =
        clean(apellidoMaterno);

    const nombreVisibleUsr =
        clean(nombreVisible);

    const nombreCompleto =
        [
            nombreUsr,
            apellidoPaternoUsr,
            apellidoMaternoUsr
        ]
            .filter(Boolean)
            .join(" ");

    const existing =
        await wixData
            .query(CMS_USR)
            .eq("memberId", memberId)
            .eq("app", app)
            .eq("enteOperador", codigoContexto)
            .limit(2)
            .find({
                suppressAuth: true
            });

    if (existing.items.length > 1) {
        throw new Error(
            "Existe más de un SCaD_USR para ese miembro en la misma APP/EO."
        );
    }

    if (existing.items.length === 1) {

        const usr =
            existing.items[0];

        usr.roles =
            normalizeUsrRoles([
                ...(usr.roles || []),
                "USU",
                "ADM"
            ]);

        // Misma estructura de identidad del flujo global de Usuarios.
        usr.nombre =
            nombreUsr;

        usr.apellidoPaterno =
            apellidoPaternoUsr;

        usr.apellidoMaterno =
            apellidoMaternoUsr;

        usr.nombreCompleto =
            nombreCompleto;

        usr.nombreVisible =
            nombreVisibleUsr;

        usr.email =
            email || usr.email;

        usr.telefono =
            telefono || usr.telefono;

        if (activoInicial === true) {
            usr.activo = true;
            usr.fechaBaja = null;
        }

        usr.fechaActualizacion =
            new Date();

        return await wixData.update(
            CMS_USR,
            usr,
            {
                suppressAuth: true
            }
        );
    }

    const now =
        new Date();

    const codigoUSR =
        await generarSiguienteCodigoUSR();

    const codigoContextoUSR =
        `${codigoUSR}-${app}-${codigoContexto}`;

    const item = {
        codigoUSR,
        codigoContexto:
            codigoContextoUSR,
        memberId,
        app,
        enteOperador:
            codigoContexto,

        // Misma estructura de identidad del flujo global de Usuarios.
        nombre:
            nombreUsr,
        apellidoPaterno:
            apellidoPaternoUsr,
        apellidoMaterno:
            apellidoMaternoUsr,
        nombreCompleto,
        nombreVisible:
            nombreVisibleUsr,

        email,
        telefono,
        roles: [
            "USU",
            "ADM"
        ],
        activo:
            activoInicial === true,
        fechaAlta:
            now,
        fechaBaja:
            activoInicial === true
                ? null
                : now,
        fechaActualizacion:
            now,
        ultimaVerificacionAcceso:
            now
    };

    return await wixData.insert(
        CMS_USR,
        item,
        {
            suppressAuth: true
        }
    );
}

async function generarSiguienteCodigoUSR() {

    let skip = 0;
    const pageSize = 1000;
    let max = 0;
    let hasMore = true;

    while (hasMore) {

        const result =
            await wixData
                .query(CMS_USR)
                .skip(skip)
                .limit(pageSize)
                .find({
                    suppressAuth: true
                });

        for (const item of result.items) {

            const match =
                clean(item?.codigoUSR)
                    .toUpperCase()
                    .match(/^USR(\d+)$/);

            if (!match) {
                continue;
            }

            const value =
                Number(match[1]);

            if (
                Number.isFinite(value) &&
                value > max
            ) {
                max = value;
            }
        }

        hasMore =
            result.items.length ===
            pageSize;

        skip += pageSize;
    }

    return (
        "USR" +
        String(max + 1).padStart(
            4,
            "0"
        )
    );
}

async function getAdmPrincipalDetail(eo) {

    const usrId =
        referenceId(
            eo?.admPrincipal
        );

    if (!usrId) {
        return null;
    }

    try {
        const usr =
            await wixData.get(
                CMS_USR,
                usrId,
                {
                    suppressAuth: true
                }
            );

        return usr
            ? mapAdmUsr(usr)
            : null;

    } catch (error) {
        console.error(
            "SYS EO | ADM Principal:",
            error
        );

        return null;
    }
}

async function getAdmSysDetail(eo) {

    const usrId =
        referenceId(
            eo?.admSys
        );

    if (!usrId) {
        return null;
    }

    try {
        const usr =
            await wixData.get(
                CMS_USR,
                usrId,
                { suppressAuth: true }
            );

        return usr
            ? mapAdmUsr(usr)
            : null;

    } catch (error) {
        console.error(
            "SYS EO | admSYS:",
            error
        );

        return null;
    }
}

function mapAdmUsr(usr) {

    return {
        usrId:
            clean(usr?._id),
        codigoUSR:
            clean(usr?.codigoUSR),
        memberId:
            clean(usr?.memberId),
        nombreCompleto:
            clean(usr?.nombreCompleto),
        nombreVisible:
            clean(
                usr?.nombreVisible ||
                usr?.nombreCompleto
            ),
        email:
            normalizeEmail(usr?.email),
        telefono:
            clean(usr?.telefono),
        activo:
            usr?.activo === true
    };
}

function referenceId(value) {

    if (!value) {
        return "";
    }

    if (typeof value === "string") {
        return value.trim();
    }

    if (typeof value === "object") {
        return clean(
            value._id ||
            value.id
        );
    }

    return "";
}

function normalizeEmail(value) {
    return clean(value).toLowerCase();
}

function normalizeRequiredLimit(value) {

    if (
        value === null ||
        value === undefined ||
        value === ""
    ) {
        return null;
    }

    const number = Number(value);

    if (
        !Number.isInteger(number) ||
        number < 0
    ) {
        return null;
    }

    return number;
}

// TVD: SCaD_EO.admPrincipal determina la titularidad; no modifica identidades SYS.

async function syncTvdContexto(eo, previo = '') {
    if (token(eo?.app, 30) !== "TVD") return null;
    const opts = { suppressAuth: true, consistentRead: true };
    const eoId = clean(eo._id), destino = clean(eo.codigoContexto);
    async function listar(query) {
        let page = await query.limit(100).find(opts);
        const rows = [...page.items];
        while (page.hasNext()) { page = await page.next(); rows.push(...page.items); }
        return rows;
    }
    try {
        if (!eoId || !destino) throw new Error("EO TVD sin contexto válido.");
        const [canales, enlaces] = await Promise.all([
            listar(wixData.query("TVD_Canales")),
            listar(wixData.query("TVD_Suscripciones").eq("codigoEO", eo.codigoEO))
        ]);
        const prefijo = clean(eo.codigoEO) + "-TVD-";
        const actual = await wixData.get(CMS_EO, eoId, opts);
        if (actual.codigoContexto !== destino) throw new Error("La EO cambió; vuelve a guardar.");
        const antiguos = new Set([clean(previo), ...(Array.isArray(actual.tvdContextosPendientes) ? actual.tvdContextosPendientes : []),
            ...canales.filter(c => referenceId(c.eoTitular) === eoId).map(c => clean(c.enteOperador)),
            ...enlaces.filter(s => s.app === "TVD").map(s => clean(s.enteOperador))
        ].filter(c => c && c !== destino));
        for (const contexto of antiguos) {
            if (!contexto.startsWith(prefijo)) throw new Error("Referencia TVD ajena a la EO; requiere revisión.");
            const conflicto = await wixData.query(CMS_EO).eq("codigoContexto", contexto).limit(2).find(opts);
            if (conflicto.items.some(x => x._id !== eoId)) throw new Error("El contexto pertenece a otra EO.");
        }
        for (const canal of canales) {
            if (antiguos.has(clean(canal.enteOperador)) && referenceId(canal.eoTitular) && referenceId(canal.eoTitular) !== eoId)
                throw new Error("Titularidad de canal incongruente; requiere revisión.");
        }
        if (antiguos.size) await wixData.update(CMS_EO, { ...actual, tvdContextosPendientes: [...antiguos] }, { suppressAuth: true });
        for (const canal of canales) {
            const propio = referenceId(canal.eoTitular) === eoId || antiguos.has(clean(canal.enteOperador));
            const compartidas = Array.isArray(canal.eoCompartidas)
                ? [...new Set(canal.eoCompartidas.map(c => antiguos.has(c) ? destino : c))] : [];
            const cambiaCompartidas = JSON.stringify(compartidas) !== JSON.stringify(canal.eoCompartidas || []);
            if ((propio && canal.enteOperador !== destino) || cambiaCompartidas) {
                await wixData.update("TVD_Canales", { ...canal,
                    ...(propio ? { enteOperador: destino } : {}),
                    ...(cambiaCompartidas ? { eoCompartidas: compartidas } : {})
                }, { suppressAuth: true });
            }
        }
        for (const enlace of enlaces) {
            if (enlace.app !== "TVD") throw new Error("Enlace comercial incongruente.");
            if (enlace.enteOperador !== destino)
                await wixData.update("TVD_Suscripciones", { ...enlace, enteOperador: destino }, { suppressAuth: true });
        }
        for (const coleccion of ["QTD_Playlist", "QRO_Catalogo"]) {
            for (const contexto of antiguos) {
                const rows = await listar(wixData.query(coleccion).eq("enteOperador", contexto));
                for (const row of rows) await wixData.update(coleccion, { ...row, enteOperador: destino }, { suppressAuth: true });
            }
        }
        const ultimos = await listar(wixData.query("TVD_Canales"));
        if (ultimos.some(c => (referenceId(c.eoTitular) === eoId && c.enteOperador !== destino) ||
            antiguos.has(clean(c.enteOperador)) || (Array.isArray(c.eoCompartidas) && c.eoCompartidas.some(v => antiguos.has(v)))))
            throw new Error("No se confirmó la sincronización de canales.");
        const subs = await listar(wixData.query("TVD_Suscripciones").eq("codigoEO", eo.codigoEO));
        if (subs.some(s => s.enteOperador !== destino)) throw new Error("No se confirmó la sincronización comercial.");
        for (const coleccion of ["QTD_Playlist", "QRO_Catalogo"]) {
            for (const contexto of antiguos) {
                if ((await listar(wixData.query(coleccion).eq("enteOperador", contexto))).length) throw new Error("Recursos TVD pendientes de sincronizar.");
            }
        }
        const finalEO = await wixData.get(CMS_EO, eoId, opts);
        if (finalEO.codigoContexto !== destino) throw new Error("La EO cambió durante la sincronización.");
        if (Array.isArray(finalEO.tvdContextosPendientes) && finalEO.tvdContextosPendientes.length)
            await wixData.update(CMS_EO, { ...finalEO, tvdContextosPendientes: [] }, { suppressAuth: true });
        return null;
    } catch (error) {
        console.error("SYS TVD | contexto pendiente", eoId, error);
        return { ok: false, code: "TVD_CONTEXTO_SYNC_PENDING", eoPersistida: true, eo: mapEO(eo),
            mensaje: "EO guardada; vinculación TVD pendiente. Vuelve a guardar esta EO. " + clean(error?.message) };
    }
}

async function syncTvdPrincipal(eo) {
    if (token(eo?.app, 30) !== "TVD") return null;
    const eoId = clean(eo?._id);
    try {
        if (!eoId) throw new Error("EO TVD sin identificador.");
        const opts = { suppressAuth: true, consistentRead: true };
        const current = await wixData.get(CMS_EO, eoId, opts);
        if (token(current?.app, 30) !== "TVD") throw new Error("APP de EO no válida.");
        const usrId = referenceId(current.admPrincipal);
        if (!usrId) throw new Error("EO TVD sin ADM Principal.");
        const usr = await wixData.get(CMS_USR, usrId, opts);
        if (!usr?._id) throw new Error("Identidad del ADM Principal no localizada.");
        let page = await wixData.query("TVD_USR").eq("eo", eoId).limit(1000).find(opts);
        const rows = [...page.items];
        while (page.hasNext()) {
            page = await page.next();
            rows.push(...page.items);
        }
        const matches = rows.filter(row => referenceId(row.usr) === usrId);
        if (matches.length > 1) throw new Error("Registros TVD_USR duplicados para el titular. Requieren revisión.");
        const now = new Date();
        for (const row of rows) {
            if (referenceId(row.usr) === usrId) continue;
            const roles = Array.isArray(row.roles) ? row.roles : [];
            if (!roles.includes("ADM")) continue;
            const retained = [...new Set(["USU", ...roles.filter(role => role !== "ADM")])];
            const conservaOtroRol = retained.some(role => role !== "USU");
            await wixData.update("TVD_USR", {
                ...row, roles: retained,
                activo: conservaOtroRol && row.activo === true,
                fechaBaja: conservaOtroRol && row.activo === true ? null : (row.fechaBaja || now)
            }, { suppressAuth: true });
        }
        const row = matches[0];
        const roles = [...new Set(["USU", "ADM", ...(Array.isArray(row?.roles) ? row.roles : [])])];
        const activo = current.activo === true;
        if (row) {
            if (row.activo !== activo || !Array.isArray(row.roles) || roles.length !== row.roles.length ||
                roles.some(role => !row.roles.includes(role)) || (activo && row.fechaBaja) ||
                (!activo && !row.fechaBaja)) {
                await wixData.update("TVD_USR", {
                    ...row, roles, activo,
                    fechaBaja: activo ? null : (row.fechaBaja || now)
                }, { suppressAuth: true });
            }
        } else {
            await wixData.insert("TVD_USR", {
                title: clean(current.codigoEO) + " · " + (clean(usr.codigoUSR) || usrId),
                eo: eoId, usr: usrId, roles, activo,
                fechaAlta: now, fechaBaja: activo ? null : now
            }, { suppressAuth: true });
        }
        const latest = await wixData.get(CMS_EO, eoId, opts);
        if (referenceId(latest.admPrincipal) !== usrId || latest.activo !== current.activo)
            throw new Error("La EO cambió durante la sincronización. Guarda nuevamente.");
        const check = await wixData.query("TVD_USR").eq("eo", eoId).hasSome("roles", ["ADM"]).limit(2).find(opts);
        if (check.items.length !== 1 || referenceId(check.items[0].usr) !== usrId ||
            check.items[0].activo !== activo || !check.items[0].roles.includes("USU"))
            throw new Error("No se confirmó la persistencia del ADM Principal TVD.");
        return null;
    } catch (error) {
        console.error("SYS TVD_USR | sincronización pendiente", eoId, error);
        return { ok: false, code: "TVD_USR_SYNC_PENDING", eoPersistida: true, eo: mapEO(eo),
            mensaje: "La EO se guardó en SYS, pero la sincronización de TVD_USR quedó pendiente. Vuelve a guardar la EO existente. " + clean(error?.message) };
    }
}

async function getEOActiveUsage(eo) {

    const app = token(eo?.app, 30);
    const codigoContexto =
        clean(eo?.codigoContexto);

    if (!app || !codigoContexto) {
        return {
            usuariosActivos: 0,
            documentosActivos: 0
        };
    }

    // v0.11.18: el admSys no cuenta, salvo que también sea el ADM Principal.
    const admSysId = referenceId(eo?.admSys);
    const excluirAdmSys =
        !!admSysId && admSysId !== referenceId(eo?.admPrincipal);
    let consultaUsuarios = app === "TVD"
        ? wixData.query("TVD_USR").eq("eo", clean(eo._id)).eq("activo", true)
        : wixData.query(CMS_USR).eq("app", app).eq("enteOperador", codigoContexto).eq("activo", true);
    if (excluirAdmSys) {
        consultaUsuarios = consultaUsuarios.ne(app === "TVD" ? "usr" : "_id", admSysId);
    }
    const [usuariosActivos, documentosActivos] =
        await Promise.all([
            consultaUsuarios
                .count({ suppressAuth: true }),

            wixData.query(CMS_DOCUMENTOS)
                .eq("app", app)
                .eq("enteOperador", codigoContexto)
                .eq("activo", true)
                .count({ suppressAuth: true })
        ]);

    return {
        usuariosActivos,
        documentosActivos
    };
}

function getUserCapacityState({
    usuariosIlimitados = false,
    limiteUsuarios = null,
    usuariosActivos = 0
} = {}) {

    const activos = Number.isInteger(usuariosActivos)
        ? Math.max(0, usuariosActivos)
        : 0;

    if (usuariosIlimitados === true) {
        return {
            estadoCapacidadUsuarios: "SIN_LIMITE",
            usuariosDisponibles: null,
            usuariosExcedentes: 0,
            porcentajeCapacidadUsuarios: null
        };
    }

    if (
        !Number.isInteger(limiteUsuarios) ||
        limiteUsuarios < 0
    ) {
        return {
            estadoCapacidadUsuarios: "SIN_CONFIGURAR",
            usuariosDisponibles: null,
            usuariosExcedentes: 0,
            porcentajeCapacidadUsuarios: null
        };
    }

    const disponibles = Math.max(
        0,
        limiteUsuarios - activos
    );

    const excedentes = Math.max(
        0,
        activos - limiteUsuarios
    );

    const porcentaje = limiteUsuarios === 0
        ? (activos > 0 ? 100 : 0)
        : Math.round(
            (activos / limiteUsuarios) * 100
        );

    let estado = "DISPONIBLE";

    if (activos > limiteUsuarios) {
        estado = "EXCEDENTE";
    } else if (activos === limiteUsuarios) {
        estado = "LIMITE_ALCANZADO";
    } else if (porcentaje >= 80) {
        estado = "PROXIMO_AL_LIMITE";
    }

    return {
        estadoCapacidadUsuarios: estado,
        usuariosDisponibles: disponibles,
        usuariosExcedentes: excedentes,
        porcentajeCapacidadUsuarios: porcentaje
    };
}


function getDocumentCapacityState({
    limiteDocumentos = null,
    documentosActivos = 0
} = {}) {

    const activos = Number.isInteger(documentosActivos)
        ? Math.max(0, documentosActivos)
        : 0;

    if (
        !Number.isInteger(limiteDocumentos) ||
        limiteDocumentos < 0
    ) {
        return {
            limiteDocumentos: null,
            documentosActivos: activos,
            documentosDisponibles: null,
            documentosExcedentes: 0,
            porcentajeCapacidadDocumentos: null,
            estadoCapacidadDocumentos: "SIN_CONFIGURAR"
        };
    }

    const disponibles = Math.max(
        0,
        limiteDocumentos - activos
    );

    const excedentes = Math.max(
        0,
        activos - limiteDocumentos
    );

    const porcentaje = limiteDocumentos === 0
        ? (activos > 0 ? 100 : 0)
        : Math.round(
            (activos / limiteDocumentos) * 100
        );

    let estado = "DISPONIBLE";

    if (activos > limiteDocumentos) {
        estado = "EXCEDENTE";
    } else if (activos === limiteDocumentos) {
        estado = "LIMITE_ALCANZADO";
    } else if (porcentaje >= 80) {
        estado = "PROXIMO_AL_LIMITE";
    }

    return {
        limiteDocumentos,
        documentosActivos: activos,
        documentosDisponibles: disponibles,
        documentosExcedentes: excedentes,
        porcentajeCapacidadDocumentos: porcentaje,
        estadoCapacidadDocumentos: estado
    };
}

// =====================================================
// SALIDA NORMALIZADA EO
// =====================================================

function mapEO(item) {

    return {
        id:
            item?._id || "",

        codigoEO:
            clean(
                item?.codigoEO
            ),

        idEO:
            clean(
                item?.codigoCliente
            ),

        codigoContexto:
            clean(
                item?.codigoContexto
            ),

        app:
            clean(
                item?.app
            ),

        nombre:
            clean(
                item?.nombre
            ),

        nombreVisible:
            clean(
                item?.nombreVisible
            ),

        usuariosIlimitados:
            item?.usuariosIlimitados === true,

        limiteUsuarios:
            Number.isInteger(
                item?.limiteUsuarios
            ) && item.limiteUsuarios >= 0
                ? item.limiteUsuarios
                : null,

limiteDocumentos:
    Number.isInteger(
        item?.limiteDocumentos
    ) && item.limiteDocumentos >= 0
        ? item.limiteDocumentos
        : null,

limiteRoles:
    Number.isInteger(
        item?.limiteRoles
    ) && item.limiteRoles >= 0
        ? item.limiteRoles
        : null,

limiteTiposEvento:
    Number.isInteger(
        item?.limiteTiposEvento
    ) && item.limiteTiposEvento >= 0
        ? item.limiteTiposEvento
        : null,

evidenciasBit:
    item?.evidenciasBit === true,

carpetaEvidenciasId:
    clean(item?.carpetaEvidenciasId),

carpetaAvataresId:
    clean(item?.carpetaAvataresId),

// Autorización SYS · módulo Pagos.
sysPagos:
    item?.sysPagos === true,

// Nombre corregido para UI.
// Nunca se devuelve el valor del código.
tieneCodigoLocalizacion:

            Boolean(
                clean(
                    item?.codigoAcceso
                )
            ),

        // Compatibilidad temporal con HTML v0.2.1.
        tieneCodigoAcceso:
            Boolean(
                clean(
                    item?.codigoAcceso
                )
            ),

        localizable:
            item?.localizable === true,

        modoAcceso:
            normalizeAccessMode(
                item?.modoAcceso
            ) ||
            "SIN_CONFIGURAR",

        accesoPricing:
            item?.accesoPricing === true,

        accesoCodigo:
            item?.accesoCodigo === true,

        activo:
            item?.activo === true,

        fechaAlta:
            item?.fechaAlta || null,

        fechaBaja:
            item?.fechaBaja || null,

        fechaActualizacion:
            item?.fechaActualizacion ||
            null
    };
}

// =====================================================
// SALIDA NORMALIZADA CÓDIGOS
// =====================================================

function mapAccessCode(item) {

    return {
        id:
            item?._id || "",

        codigo:
            clean(
                item?.codigo
            ),

        app:
            clean(
                item?.app
            ),

        codigoEO:
            clean(
                item?.enteOperador
            ),

        referencia:
            clean(
                item?.referencia
            ),

        estado:
            accessCodeStatus(
                item
            ),

        activo:
            item?.activo === true,

        usado:
            item?.usado === true,

        memberIdUso:
            clean(
                item?.memberIdUso
            ),

        fechaAlta:
            item?.fechaAlta || null,

        fechaVencimiento:
            item?.fechaVencimiento ||
            null,

        fechaUso:
            item?.fechaUso || null,

        fechaRevocacion:
            item?.fechaRevocacion ||
            null
    };
}



// =====================================================
// TV_SCaD · PANEL ADM EO
// =====================================================
//
// Canal virtual por APP + EO.
// - TV Digital Internet NO interviene aquí.
// - Fuera del aire o parrilla vacía => sin transmisión.
// - Al aire => parrilla propia de la EO.
// - No existe video institucional ni contenido sustituto.
// - El reloj común es TV_SCaD_Canal.inicioEmision.
// - Cada operación valida al ADM Principal de la EO activa.
// =====================================================

export const tvScadGetPanel = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = ""
    } = {}) => {

        const context =
            await scadRequireEOAdmin(
                app,
                codigoEO
            );

        if (!context.ok) {
            return context;
        }

        const playlist =
            await tvScadGetPlaylist(
                context.app,
                context.codigoEO
            );

        const canal =
            await tvScadEnsureChannel(
                context.app,
                context.codigoEO
            );

        return {
            ok: true,

            eo: {
                codigoEO:
                    context.codigoEO,
                nombre:
                    clean(
                        context.eo.nombre
                    ),
                nombreVisible:
                    clean(
                        context.eo.nombreVisible ||
                        context.eo.nombre
                    )
            },

            canal:
                tvScadMapChannel(
                    canal
                ),

            playlist:
                playlist.map(
                    tvScadMapItem
                ),

            transmission:
                tvScadResolveTransmission({
                    canal,
                    playlist,
                    now:
                        new Date()
                })
        };
    }
);

export const tvScadAddVideo = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = "",
        youtubeUrl = "",
        youtubeId = "",
        titulo = "",
        miniaturaUrl = "",
        duracionSegundos = 0
    } = {}) => {

        const context =
            await scadRequireEOAdmin(
                app,
                codigoEO
            );

        if (!context.ok) {
            return context;
        }

        const id =
            tvScadYoutubeId(
                youtubeId ||
                youtubeUrl
            );

        const url =
            clean(
                youtubeUrl
            );

        const duration =
            Math.floor(
                Number(
                    duracionSegundos
                ) ||
                0
            );

        if (!id) {
            return {
                ok: false,
                code:
                    "TV_YOUTUBE_INVALID",
                mensaje:
                    "La URL de YouTube no es válida."
            };
        }

        if (duration <= 0) {
            return {
                ok: false,
                code:
                    "TV_DURATION_INVALID",
                mensaje:
                    "No fue posible obtener la duración del video."
            };
        }

        const duplicate =
            await wixData
                .query(
                    CMS_TV_PARRILLA
                )
                .eq(
                    "app",
                    context.app
                )
                .eq(
                    "enteOperador",
                    context.codigoEO
                )
                .eq(
                    "youtubeId",
                    id
                )
                .eq(
                    "activo",
                    true
                )
                .limit(1)
                .find({
                    suppressAuth: true
                });

        if (
            duplicate.items.length
        ) {
            return {
                ok: false,
                code:
                    "TV_DUPLICATE",
                mensaje:
                    "Ese video ya está en la parrilla."
            };
        }

        const playlist =
            await tvScadGetPlaylist(
                context.app,
                context.codigoEO
            );

        const now =
            new Date();

        await wixData.insert(
            CMS_TV_PARRILLA,
            {
                app:
                    context.app,
                enteOperador:
                    context.codigoEO,
                youtubeUrl:
                    url ||
                    `https://youtu.be/${id}`,
                youtubeId:
                    id,
                titulo:
                    clean(titulo) ||
                    "Video YouTube",
                miniaturaUrl:
                    clean(miniaturaUrl) ||
                    `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
                duracionSegundos:
                    duration,
                orden:
                    playlist.length + 1,
                activo:
                    true,
                fechaAlta:
                    now,
                fechaActualizacion:
                    now
            },
            {
                suppressAuth: true
            }
        );

        return {
            ok: true,
            mensaje:
                "Video agregado a la parrilla."
        };
    }
);

export const tvScadMoveVideo = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = "",
        id = "",
        direction = ""
    } = {}) => {

        const context =
            await scadRequireEOAdmin(
                app,
                codigoEO
            );

        if (!context.ok) {
            return context;
        }

        const itemId =
            clean(id);

        const dir =
            clean(direction)
                .toUpperCase();

        if (
            !itemId ||
            ![
                "UP",
                "DOWN"
            ].includes(dir)
        ) {
            return {
                ok: false,
                mensaje:
                    "Movimiento no válido."
            };
        }

        const playlist =
            await tvScadGetPlaylist(
                context.app,
                context.codigoEO
            );

        const index =
            playlist.findIndex(
                item =>
                    clean(
                        item._id
                    ) ===
                    itemId
            );

        if (index < 0) {
            return {
                ok: false,
                mensaje:
                    "Video no encontrado en esta parrilla."
            };
        }

        const targetIndex =
            dir === "UP"
                ? index - 1
                : index + 1;

        if (
            targetIndex < 0 ||
            targetIndex >=
                playlist.length
        ) {
            return {
                ok: true,
                mensaje: ""
            };
        }

        const current =
            playlist[index];

        const target =
            playlist[targetIndex];

        const currentOrder =
            Number(
                current.orden
            ) ||
            index + 1;

        const targetOrder =
            Number(
                target.orden
            ) ||
            targetIndex + 1;

        current.orden =
            targetOrder;

        target.orden =
            currentOrder;

        current.fechaActualizacion =
            new Date();

        target.fechaActualizacion =
            new Date();

        await wixData.update(
            CMS_TV_PARRILLA,
            current,
            {
                suppressAuth: true
            }
        );

        await wixData.update(
            CMS_TV_PARRILLA,
            target,
            {
                suppressAuth: true
            }
        );

        return {
            ok: true,
            mensaje:
                "Orden actualizado."
        };
    }
);

export const tvScadRemoveVideo = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = "",
        id = ""
    } = {}) => {

        const context =
            await scadRequireEOAdmin(
                app,
                codigoEO
            );

        if (!context.ok) {
            return context;
        }

        const itemId =
            clean(id);

        if (!itemId) {
            return {
                ok: false,
                mensaje:
                    "Video no especificado."
            };
        }

        const playlist =
            await tvScadGetPlaylist(
                context.app,
                context.codigoEO
            );

        const target =
            playlist.find(
                item =>
                    clean(
                        item._id
                    ) ===
                    itemId
            );

        if (!target) {
            return {
                ok: false,
                mensaje:
                    "Video no encontrado en esta parrilla."
            };
        }

        await wixData.remove(
            CMS_TV_PARRILLA,
            itemId,
            {
                suppressAuth: true
            }
        );

        const remaining =
            await tvScadGetPlaylist(
                context.app,
                context.codigoEO
            );

        for (
            let index = 0;
            index < remaining.length;
            index += 1
        ) {
            const item =
                remaining[index];

            const order =
                index + 1;

            if (
                Number(
                    item.orden
                ) ===
                order
            ) {
                continue;
            }

            item.orden =
                order;

            item.fechaActualizacion =
                new Date();

            await wixData.update(
                CMS_TV_PARRILLA,
                item,
                {
                    suppressAuth: true
                }
            );
        }

        if (!remaining.length) {
            const canal =
                await tvScadEnsureChannel(
                    context.app,
                    context.codigoEO
                );

            canal.alAire =
                false;

            canal.inicioEmision =
                null;

            canal.fechaActualizacion =
                new Date();

            await wixData.update(
                CMS_TV_CANAL,
                canal,
                {
                    suppressAuth: true
                }
            );
        }

        return {
            ok: true,
            mensaje:
                "Video eliminado."
        };
    }
);

export const tvScadSetOnAir = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = "",
        alAire = false
    } = {}) => {

        const context =
            await scadRequireEOAdmin(
                app,
                codigoEO
            );

        if (!context.ok) {
            return context;
        }

        const playlist =
            await tvScadGetPlaylist(
                context.app,
                context.codigoEO
            );

        const requested =
            alAire === true;

        if (
            requested &&
            !playlist.length
        ) {
            return {
                ok: false,
                code:
                    "TV_EMPTY_PLAYLIST",
                mensaje:
                    "Agrega al menos un video antes de poner TV al aire."
            };
        }

        const canal =
            await tvScadEnsureChannel(
                context.app,
                context.codigoEO
            );

        canal.alAire =
            requested;

        canal.inicioEmision =
            requested
                ? new Date()
                : null;

        canal.fechaActualizacion =
            new Date();

        await wixData.update(
            CMS_TV_CANAL,
            canal,
            {
                suppressAuth: true
            }
        );

        return {
            ok: true,
            mensaje:
                requested
                    ? "TV al aire."
                    : "TV fuera del aire."
        };
    }
);

// =====================================================
// TV_SCaD · HELPERS
// =====================================================

async function tvScadGetPlaylist(
    app,
    codigoEO
) {

    const result =
        await wixData
            .query(
                CMS_TV_PARRILLA
            )
            .eq(
                "app",
                app
            )
            .eq(
                "enteOperador",
                codigoEO
            )
            .eq(
                "activo",
                true
            )
            .ascending(
                "orden"
            )
            .limit(1000)
            .find({
                suppressAuth: true
            });

    return (
        result.items ||
        []
    );
}

async function tvScadEnsureChannel(
    app,
    codigoEO
) {

    const result =
        await wixData
            .query(
                CMS_TV_CANAL
            )
            .eq(
                "app",
                app
            )
            .eq(
                "enteOperador",
                codigoEO
            )
            .limit(2)
            .find({
                suppressAuth: true
            });

    if (
        result.items.length
    ) {
        return result.items[0];
    }

    const now =
        new Date();

    return await wixData.insert(
        CMS_TV_CANAL,
        {
            app,
            enteOperador:
                codigoEO,
            alAire:
                false,
            inicioEmision:
                null,
            fechaActualizacion:
                now
        },
        {
            suppressAuth: true
        }
    );
}

function tvScadResolveTransmission({
    canal,
    playlist,
    now
}) {

    if (
        canal?.alAire !== true ||
        !playlist.length ||
        !canal?.inicioEmision
    ) {
        return null;
    }

    const durations =
        playlist.map(
            item =>
                Math.max(
                    1,
                    Math.floor(
                        Number(
                            item.duracionSegundos
                        ) ||
                        0
                    )
                )
        );

    const total =
        durations.reduce(
            (sum, value) =>
                sum + value,
            0
        );

    if (total <= 0) {
        return null;
    }

    const start =
        toDate(
            canal.inicioEmision
        );

    if (!start) {
        return null;
    }

    const elapsed =
        Math.max(
            0,
            Math.floor(
                (
                    now.getTime() -
                    start.getTime()
                ) /
                1000
            )
        );

    let cursor =
        elapsed %
        total;

    let index =
        0;

    for (
        let i = 0;
        i < playlist.length;
        i += 1
    ) {
        if (
            cursor <
            durations[i]
        ) {
            index =
                i;
            break;
        }

        cursor -=
            durations[i];
    }

    const item =
        playlist[index];

    const next =
        playlist[
            (
                index + 1
            ) %
            playlist.length
        ];

    return {
        modo:
            "PARRILLA",
        itemId:
            clean(
                item._id
            ),
        youtubeId:
            clean(
                item.youtubeId
            ),
        youtubeUrl:
            clean(
                item.youtubeUrl
            ),
        titulo:
            clean(
                item.titulo
            ) ||
            "Video YouTube",
        segundoInicio:
            cursor,
        siguiente:
            next
                ? {
                    id:
                        clean(
                            next._id
                        ),
                    titulo:
                        clean(
                            next.titulo
                        ) ||
                        "Video YouTube"
                }
                : null
    };
}

function tvScadYoutubeId(
    value
) {

    const raw =
        clean(
            value
        );

    if (
        /^[A-Za-z0-9_-]{11}$/.test(
            raw
        )
    ) {
        return raw;
    }

    const patterns = [
        /youtu\.be\/([A-Za-z0-9_-]{11})/i,
        /youtube\.com\/watch\?.*v=([A-Za-z0-9_-]{11})/i,
        /youtube\.com\/embed\/([A-Za-z0-9_-]{11})/i,
        /youtube\.com\/shorts\/([A-Za-z0-9_-]{11})/i
    ];

    for (
        const pattern
        of patterns
    ) {
        const match =
            raw.match(
                pattern
            );

        if (match?.[1]) {
            return match[1];
        }
    }

    return "";
}

function tvScadMapChannel(
    item
) {
    return {
        alAire:
            item?.alAire === true,
        inicioEmision:
            item?.inicioEmision ||
            null,
        fechaActualizacion:
            item?.fechaActualizacion ||
            null
    };
}

function tvScadMapItem(
    item
) {
    return {
        id:
            clean(
                item?._id
            ),
        youtubeUrl:
            clean(
                item?.youtubeUrl
            ),
        youtubeId:
            clean(
                item?.youtubeId
            ),
        titulo:
            clean(
                item?.titulo
            ),
        miniaturaUrl:
            clean(
                item?.miniaturaUrl
            ),
        duracionSegundos:
            Number(
                item?.duracionSegundos
            ) ||
            0,
        orden:
            Number(
                item?.orden
            ) ||
            0
    };
}


// =====================================================
// PWA SCaD COMUNIDAD · CONTEXTO OPERATIVO
// =====================================================
// Wix Members = identidad autenticada.
// SCaD_USR = identidad operativa APP + EO.
// SCaD_EO = contexto de Empresa Operadora.
// Este flujo NO usa autorización ADM del Panel.
// =====================================================

export const scadGetPwaContext = webMethod(
    Permissions.Anyone,
    async ({
        app = "COM",
        memberId = "",
        enteOperador = "",
        authToken = ""
    } = {}) => {

        memberId =
            clean(memberId);

        enteOperador =
            clean(enteOperador);

        // APPs SYS (NEXUS, GESTION): la identidad sale del token SYS firmado o de la
        // sesión Wix; nunca del memberId recibido. COM/CPC (legacy) sin cambio.
        if (["NEXUS", "GESTION"].includes(token(app, 30))) {
            const rawToken = clean(authToken);
            let trusted = "";
            if (rawToken) {
                const v = await verifyNexusToken(rawToken, { app: token(app, 30) });
                if (!v.ok) {
                    return { ok: false, code: "AUTH_REQUIRED", mensaje: "Sesión no válida o vencida. Inicia sesión de nuevo." };
                }
                trusted = clean(v.memberId);
            } else {
                try { trusted = clean((await currentMember.getMember())?._id); } catch (_) { trusted = ""; }
            }
            memberId = trusted;
        }

        if (!memberId) {
            return {
                ok: false,
                code: "NO_MEMBER",
                mensaje:
                    "Debes iniciar sesión."
            };
        }

        const appCode =
            token(app, 30);

        // =================================================
        // MODELOS PWA SOPORTADOS
        // =================================================
        // LEGACY: COM y CPC conservan su flujo actual.
        // SYS: NEXUS es la primera APP normalizada bajo AUT + CTX.
        // Las futuras APP SYS se incorporan a SYS_PWA_APPS sin
        // crear ramas específicas por aplicación.
        // =================================================

        const LEGACY_PWA_APPS =
            new Set([
                "COM",
                "CPC",
                "GYM"
            ]);

        const SYS_PWA_APPS =
            new Set([
                "NEXUS",
                "GESTION"
            ]);

        if (
            !appCode ||
            !(
                LEGACY_PWA_APPS.has(appCode) ||
                SYS_PWA_APPS.has(appCode)
            )
        ) {
            return {
                ok: false,
                code: "APP_INVALID",
                mensaje:
                    "APP no válida."
            };
        }

        // =================================================
        // CPC · PWA
        // =================================================
        // CPC conserva su identidad operativa en CPC_Usuario.
        // No se exige SCaD_USR a los participantes CPC.
        // La TV se resuelve contra la única EO activa de CPC.
        // =================================================

        // =================================================
        // GYM · PWA (réplica del bloque CPC)
        // La identidad GYM se valida en gymPwaContext.
        // Aquí sólo se resuelve la TV contra la única EO activa de GYM.
        // =================================================

        if (appCode === "GYM") {

            const eoResult =
                await wixData
                    .query(CMS_EO)
                    .eq("app", "GYM")
                    .eq("activo", true)
                    .limit(2)
                    .find({
                        suppressAuth: true
                    });

            if (eoResult.items.length !== 1) {
                return {
                    ok: false,
                    code:
                        eoResult.items.length
                            ? "MULTIPLE_GYM_EO"
                            : "GYM_EO_NOT_FOUND",
                    mensaje:
                        eoResult.items.length
                            ? "Existe más de una Empresa Operadora activa para GYM."
                            : "No existe una Empresa Operadora activa para GYM."
                };
            }

            const codigoEO =
                clean(eoResult.items[0].codigoEO);

            if (!codigoEO) {
                return {
                    ok: false,
                    code: "GYM_EO_CODE_MISSING",
                    mensaje: "La Empresa Operadora de GYM no tiene Código EO."
                };
            }

            const now = new Date();

            const [tvPlaylist, tvCanal] =
                await Promise.all([
                    tvScadGetPlaylist(appCode, codigoEO),
                    tvScadEnsureChannel(appCode, codigoEO)
                ]);

            const tv =
                tvScadResolveTransmission({
                    canal: tvCanal,
                    playlist: tvPlaylist,
                    now
                });

            return {
                ok: true,
                tv: tv
                    ? {
                        modo: clean(tv.modo),
                        youtubeId: clean(tv.youtubeId),
                        youtubeUrl: clean(tv.youtubeUrl),
                        titulo: clean(tv.titulo),
                        segundoInicio: Number(tv.segundoInicio || 0)
                    }
                    : null
            };
        }

        if (appCode === "CPC") {

            const cpcUserResult =
                await wixData
                    .query(CMS_CPC_USUARIO)
                    .eq("memberId", memberId)
                    .eq("activo", true)
                    .limit(2)
                    .find({
                        suppressAuth: true
                    });

            if (
                cpcUserResult.items.length !== 1
            ) {
                return {
                    ok: false,
                    code:
                        cpcUserResult.items.length
                            ? "MULTIPLE_CPC_USERS"
                            : "CPC_USER_NOT_FOUND",
                    mensaje:
                        cpcUserResult.items.length
                            ? "Existe más de un usuario CPC activo para este miembro."
                            : "No tienes un usuario CPC activo."
                };
            }

            const cpcUser =
                cpcUserResult.items[0];

            const eoResult =
                await wixData
                    .query(CMS_EO)
                    .eq("app", "CPC")
                    .eq("activo", true)
                    .limit(2)
                    .find({
                        suppressAuth: true
                    });

            if (
                eoResult.items.length !== 1
            ) {
                return {
                    ok: false,
                    code:
                        eoResult.items.length
                            ? "MULTIPLE_CPC_EO"
                            : "CPC_EO_NOT_FOUND",
                    mensaje:
                        eoResult.items.length
                            ? "Existe más de una Empresa Operadora activa para CPC."
                            : "No existe una Empresa Operadora activa para CPC."
                };
            }

            const eo =
                eoResult.items[0];

            const codigoEO =
                clean(
                    eo.codigoEO
                );

            if (!codigoEO) {
                return {
                    ok: false,
                    code: "CPC_EO_CODE_MISSING",
                    mensaje:
                        "La Empresa Operadora de CPC no tiene Código EO."
                };
            }

            const now =
                new Date();

            const [
                tvPlaylist,
                tvCanal
            ] =
                await Promise.all([
                    tvScadGetPlaylist(
                        appCode,
                        codigoEO
                    ),

                    tvScadEnsureChannel(
                        appCode,
                        codigoEO
                    )
                ]);

            const tv =
                tvScadResolveTransmission({
                    canal:
                        tvCanal,
                    playlist:
                        tvPlaylist,
                    now
                });

            return {
                ok: true,

                auth: {
                    Se: 1,
                    Eo: 1,
                    Us: 1
                },

                usuario: {
                    id:
                        clean(
                            cpcUser._id
                        ),
                    memberId,
                    nombre:
                        clean(
                            cpcUser.nombreCompleto ||
                            [
                                cpcUser.apellidoPaterno,
                                cpcUser.apellidoMaterno,
                                cpcUser.nombre
                            ]
                            .filter(Boolean)
                            .join(" ")
                        ),
                    nombreVisible:
                        clean(
                            cpcUser.nombreCompleto ||
                            cpcUser.nombre
                        ),
                    email:
                        clean(
                            cpcUser.email
                        ),
                    activo:
                        true
                },

                eo: {
                    id:
                        clean(
                            eo._id
                        ),
                    codigoEO,
                    codigoContexto:
                        clean(
                            eo.codigoContexto
                        ),
                    nombre:
                        clean(
                            eo.nombre
                        ),
                    nombreVisible:
                        clean(
                            eo.nombreVisible ||
                            eo.nombre
                        ),
                    activo:
                        true
                },

                actividades: [],
                documentos: [],

                tv: tv
                    ? {
                        modo:
                            clean(
                                tv.modo
                            ),
                        youtubeId:
                            clean(
                                tv.youtubeId
                            ),
                        youtubeUrl:
                            clean(
                                tv.youtubeUrl
                            ),
                        titulo:
                            clean(
                                tv.titulo
                            ),
                        segundoInicio:
                            Number(
                                tv.segundoInicio ||
                                0
                            )
                    }
                    : null,

                meta: {
                    app:
                        appCode,
                    generadoEn:
                        now
                }
            };
        }

        let usrQuery =
            wixData
                .query(CMS_USR)
                .eq("memberId", memberId)
                .eq("app", appCode);

        if (enteOperador) {
            usrQuery =
                usrQuery.eq(
                    "enteOperador",
                    enteOperador
                );
        }

        const usrResult =
            await usrQuery
                .limit(2)
                .find({
                    suppressAuth: true
                });

        if (
            usrResult.items.length !== 1
        ) {
            return {
                ok: false,
                code:
                    usrResult.items.length
                        ? "MULTIPLE_USR_CONTEXTS"
                        : "USR_NOT_FOUND",
                mensaje:
                    usrResult.items.length
                        ? "Existe más de un contexto operativo para esta APP."
                        : "No tienes un registro operativo en esta APP."
            };
        }

        const usr =
            usrResult.items[0];

        if (
            usr.activo !== true
        ) {
            return {
                ok: false,
                code: "USR_INACTIVE",
                mensaje:
                    "Tu acceso a esta APP no está activo."
            };
        }

        const eoContext =
            clean(
                usr.enteOperador
            );

        const eoResult =
            await wixData
                .query(CMS_EO)
                .eq("app", appCode)
                .eq(
                    "codigoContexto",
                    eoContext
                )
                .limit(2)
                .find({
                    suppressAuth: true
                });

        if (
            eoResult.items.length !== 1
        ) {
            return {
                ok: false,
                code: "EO_NOT_FOUND",
                mensaje:
                    "No fue posible resolver la Empresa Operadora."
            };
        }

        const eo =
            eoResult.items[0];

        if (
            eo.activo !== true
        ) {
            return {
                ok: false,
                code: "EO_INACTIVE",
                mensaje:
                    "La Empresa Operadora no está activa."
            };
        }

        const codigoEO =
            clean(
                eo.codigoEO
            );

        const now =
            new Date();

        const actividadesHasta =
            new Date(
                now.getTime() +
                45 * 24 * 60 * 60 * 1000
            );

        // =================================================
        // PROGRAMACIÓN PWA
        // =================================================
        // COM conserva SCaD_Actividades.
        // NEXUS consume el motor SYS real: SCaD_Programacion.
        // No modifica autenticación, contexto ni otros módulos.
        // =================================================

        const actividadesQuery =
            appCode === "NEXUS"
                ? wixData
                    .query(CMS_PROGRAMACION)
                    .eq("app", appCode)
                    .eq(
                        "enteOperador",
                        codigoEO
                    )
                    .eq("activo", true)
                    // v0.11.15: la ventana de visibilidad se evalúa en código
                    // (scadPwaProgramacionVisible) porque hay registros con la
                    // fecha guardada como texto o sin fecha final.
                    .ascending("inicioConsulta")
                    .limit(1000)
                    .find({
                        suppressAuth: true
                    })
                : wixData
                    .query(CMS_ACTIVIDADES)
                    .eq("app", appCode)
                    .eq(
                        "enteOperador",
                        codigoEO
                    )
                    .eq("activo", true)
                    .ge("fin", now)
                    .le(
                        "inicio",
                        actividadesHasta
                    )
                    .ascending("inicio")
                    .limit(250)
                    .find({
                        suppressAuth: true
                    });

        const programacionTiposQuery =
            appCode === "NEXUS"
                ? wixData
                    .query(CMS_PROGRAMACION_TIPOS)
                    .eq("app", appCode)
                    .eq(
                        "enteOperador",
                        codigoEO
                    )
                    .eq("activo", true)
                    .limit(250)
                    .find({
                        suppressAuth: true
                    })
                : Promise.resolve({
                    items: []
                });

        const [
            actividadesResult,
            programacionTiposResult,
            documentosResult,
            tvPlaylist,
            tvCanal
        ] =
            await Promise.all([
                actividadesQuery,
                programacionTiposQuery,

                wixData
                    .query(CMS_DOCUMENTOS)
                    .eq("app", appCode)
                    .eq(
                        "enteOperador",
                        clean(
                            eo.codigoContexto
                        )
                    )
                    .eq("activo", true)
                    .limit(1000)
                    .find({
                        suppressAuth: true
                    }),

                tvScadGetPlaylist(
                    appCode,
                    codigoEO
                ),

                tvScadEnsureChannel(
                    appCode,
                    codigoEO
                )
            ]);

        const usrRoles =
            normalizeUsrRoles(
                usr.roles
            );

        const usrId =
            clean(
                usr._id
            );

        const esAdmEfectivo =
            referenceId(
                eo?.admPrincipal
            ) === usrId ||
            referenceId(
            eo?.admSys
            ) === usrId ||
            usrRoles.includes("ADM");            

        const informesRoles =
            Array.isArray(eo.informesAccesoRoles)
                ? eo.informesAccesoRoles
                    .map(x => clean(x).toUpperCase())
                    .filter(Boolean)
                : [];

        const informesUsuarios =
            Array.isArray(eo.informesAccesoUsuarios)
                ? eo.informesAccesoUsuarios
                    .map(clean)
                    .filter(Boolean)
                : [];

        const informesAutorizado =
            informesUsuarios.includes(usrId) ||
            usrRoles.some(rol =>
                informesRoles.includes(
                    String(rol).toUpperCase()
                )
            );

const documentos =
    (documentosResult.items || [])
        .filter(item =>
            scadPwaCanReadDocument(
                item,
                usrId,
                usrRoles,
                esAdmEfectivo
            )
        )

                .map(
                    scadPwaMapDocument
                )
                .sort((a,b) =>
                    a.titulo.localeCompare(
                        b.titulo,
                        "es",
                        {
                            sensitivity:
                                "base"
                        }
                    )
                );

        const programacionTipos =
            new Map(
                (programacionTiposResult.items || [])
                    .map(item => [
                        clean(item?._id),
                        item
                    ])
            );

        const actividades =
            appCode === "NEXUS"
                ? (actividadesResult.items || [])
                    .filter(item =>
                        scadPwaProgramacionVisible(
                            item,
                            now
                        )
                    )
                    .filter(item =>
                        scadPwaCanReadProgramacion(
                            item,
                            usrId,
                            memberId,
                            usrRoles
                        )
                    )
                    .map(item =>
                        scadPwaMapProgramacion(
                            item,
                            programacionTipos
                        )
                    )
                : (actividadesResult.items || [])
                    .map(
                        scadPwaMapActivity
                    );

        const tv =
            tvScadResolveTransmission({
                canal:
                    tvCanal,
                playlist:
                    tvPlaylist,
                now
            });

        // =================================================
        // DIAGNÓSTICO DE ACCESO PWA · COM
        // =================================================
        // Regla de autorización:
        //   ACCESO = Se1 AND Eo1 AND Us1
        //
        // Se = sesión / identidad Wix resuelta por el flujo.
        // Eo = Empresa Operadora activa.
        // Us = SCaD_USR activo en la APP.
        //
        // Pr, Co y Ad son referencias diagnósticas/origen.
        // NO sustituyen Us ni agregan condiciones de acceso:
        //   Pr = activoPricing
        //   Co = activoCodigo
        //   Ad = SCaD_USR referenciado por EO.admPrincipal
        //
        // Ejemplo válido:
        //   Se1 · Eo1 · Us1 · Pr0 · Co0 · Ad1
        // =================================================

        const auth = {
            Se: 1,
            Eo: eo.activo === true ? 1 : 0,
            Us: usr.activo === true ? 1 : 0,
            Pr: usr.activoPricing === true ? 1 : 0,
            Co: usr.activoCodigo === true ? 1 : 0,
            Ad:
                referenceId(
                    eo.admPrincipal
                ) === usrId
                    ? 1
                    : 0
        };

        return {
            ok: true,

            auth,

            usuario: {
                id:
                    usrId,
                memberId,
                codigoUSR:
                    clean(
                        usr.codigoUSR
                    ),
                codigoContexto:
                    clean(
                        usr.codigoContexto
                    ),
                nombre:
                    clean(
                        usr.nombreCompleto ||
                        usr.nombreVisible
                    ),
                nombreVisible:
                    clean(
                        usr.nombreVisible ||
                        usr.nombreCompleto
                    ),
email:
    clean(
        usr.email
    ),
                telefono:
                    clean(
                        usr.telefono
                    ),
                avatar:
                    usr.avatar ||
                    "",
                roles:
                    usrRoles,
                activo:
                    true,
                activoPricing:
                    usr.activoPricing === true,
                activoCodigo:
                    usr.activoCodigo === true
            },

            eo: {
                id:
                    clean(
                        eo._id
                    ),
                codigoEO,
                codigoContexto:
                    clean(
                        eo.codigoContexto
                    ),
                nombre:
                    clean(
                        eo.nombre
                    ),
                nombreVisible:
                    clean(
                        eo.nombreVisible ||
                        eo.nombre
                    ),
                logoEO:
                    normalizeWixImageUrl(
                        eo.logoEo
                    ),
                descripcionEo:
                    String(
                        eo.descripcionEo ||
                        ""
                    ),
                activo:
                    true
            },

            actividades,
            documentos,
            informes: {
                activo:
                    informesAutorizado
            },

            tv: tv
                ? {
                    modo:
                        clean(
                            tv.modo
                        ),
                    youtubeId:
                        clean(
                            tv.youtubeId
                        ),
                    youtubeUrl:
                        clean(
                            tv.youtubeUrl
                        ),
                    titulo:
                        clean(
                            tv.titulo
                        ),
                    segundoInicio:
                        Number(
                            tv.segundoInicio ||
                            0
                        )
                }
                : null,

            meta: {
                app:
                    appCode,
                generadoEn:
                    now
            }
        };
    }
);

function scadPwaCanReadDocument(
    item,
    usrId,
    roles,
    esAdmEfectivo = false
) {

    // ADM efectivo tiene consulta universal
    // dentro de la APP + EO ya resuelta.
    if (esAdmEfectivo === true) {
        return true;
    }

    const alcance =
        token(
            item?.alcance,
            30
        );

    if (
        alcance === "GENERAL"
    ) {
        return true;
    }

    const docRoles =
        normalizeUsrRoles(
            item?.roles
        );

    const usuarios =
        Array.isArray(
            item?.usuarios
        )
            ? item.usuarios
                .map(clean)
                .filter(Boolean)
            : [];

    const roleMatch =
        docRoles.some(
            role =>
                roles.includes(role)
        );

    const userMatch =
        usuarios.includes(
            usrId
        );

    if (
        alcance === "ROLES"
    ) {
        return roleMatch;
    }

    if (
        alcance === "USUARIOS"
    ) {
        return userMatch;
    }

    if (
        alcance === "MIXTO"
    ) {
        return (
            roleMatch ||
            userMatch
        );
    }

    return false;
}

// v0.11.15 · Fecha tolerante: acepta Date, {$date}, texto ISO y texto
// incompleto como "2026-08-01T00:00.000Z" (se toma el día).
function scadPwaFechaFlexible(value) {
    if (value === null || value === undefined || value === "") return null;
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
    if (typeof value === "object" && value.$date) return scadPwaFechaFlexible(value.$date);
    const text = String(value).trim();
    if (!text) return null;
    const direct = new Date(text);
    if (!Number.isNaN(direct.getTime())) return direct;
    const m = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
    if (!m) return null;
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0), Number(m[5] || 0)));
    return Number.isNaN(d.getTime()) ? null : d;
}

// Visible si "hoy" cae dentro de visibilidadDesde–visibilidadHasta.
// Un extremo vacío no limita (sin fecha final = visible indefinidamente).
function scadPwaProgramacionVisible(item, now) {
    const t = (now instanceof Date ? now : new Date()).getTime();
    const desde = scadPwaFechaFlexible(item?.visibilidadDesde);
    const hasta = scadPwaFechaFlexible(item?.visibilidadHasta);
    if (desde && desde.getTime() > t) return false;
    if (hasta && hasta.getTime() < t) return false;
    return true;
}

function scadPwaCanReadProgramacion(
    item,
    usrId,
    memberId,
    roles
) {
    const tipo =
        token(
            item?.segmentacionTipo || "TODOS",
            20
        );

    if (tipo === "TODOS") {
        return true;
    }

    if (tipo === "ADM") {
        return roles.includes("ADM");
    }

    if (tipo === "ROL") {
        const segmentosRol =
            Array.isArray(item?.segmentosRol)
                ? item.segmentosRol
                    .map(value =>
                        clean(value).toUpperCase()
                    )
                    .filter(Boolean)
                : [];

        return segmentosRol.some(role =>
            roles.includes(role)
        );
    }

    if (
        tipo === "USR" ||
        tipo === "USUARIO"
    ) {
        const segmentosUsr =
            Array.isArray(item?.segmentosUsr)
                ? item.segmentosUsr
                    .map(referenceId)
                    .map(clean)
                    .filter(Boolean)
                : [];

        return (
            segmentosUsr.includes(usrId) ||
            segmentosUsr.includes(memberId)
        );
    }

    // GRUPO se mantiene cerrado mientras no exista en este
    // contexto PWA una membresía SYS de grupo verificable.
    // Nunca se abre un evento de grupo por omisión.
    return false;
}

function scadPwaMapProgramacion(
    item,
    tipos
) {
    const tipoId =
        referenceId(
            item?.tipo
        );

    const tipo =
        tipos.get(tipoId) ||
        null;

    const formaTemporal =
        token(
            item?.formaTemporal,
            20
        );

    const inicio =
        formaTemporal === "PUNTO"
            ? (
                item?.fecha ||
                item?.inicioConsulta ||
                null
            )
            : (
                item?.inicio ||
                item?.inicioConsulta ||
                null
            );

    const fin =
        formaTemporal === "PUNTO"
            ? (
                item?.fecha ||
                item?.finConsulta ||
                inicio
            )
            : (
                item?.fin ||
                item?.finConsulta ||
                inicio
            );

    return {
        id:
            clean(
                item?._id
            ),
        titulo:
            clean(
                item?.titulo
            ),
        descripcion:
            clean(
                item?.observaciones
            ),
        inicio,
        fin,
        todoElDia: false,
        ubicacion: "",
        enlace: "",
        tipoActividad:
            clean(
                tipo?.etiqueta ||
                tipo?.nombre ||
                tipo?.clave ||
                tipoId
            ),
        tipoId,
        color:
            clean(
                tipo?.color
            ),
        capa:
            referenceId(
                item?.capa
            ),
        formaTemporal:
            clean(
                item?.formaTemporal
            ),
        segmentacionTipo:
            clean(
                item?.segmentacionTipo
            )
    };
}

function scadPwaMapActivity(
    item
) {
    return {
        id:
            clean(
                item?._id
            ),
        titulo:
            clean(
                item?.titulo
            ),
        descripcion:
            clean(
                item?.descripcion
            ),
        inicio:
            item?.inicio ||
            null,
        fin:
            item?.fin ||
            null,
        todoElDia:
            item?.todoElDia === true,
        ubicacion:
            clean(
                item?.ubicacion
            ),
        enlace:
            clean(
                item?.enlace
            ),
        tipoActividad:
            clean(
                item?.tipoActividad
            )
    };
}

function scadPwaMapDocument(
    item
) {
    return {
        id:
            clean(
                item?._id
            ),
        titulo:
            clean(
                item?.titulo
            ),
        descripcion:
            clean(
                item?.descripcion
            ),
        categoria:
            clean(
                item?.categoria
            ),
        documentoUrl:
            clean(
                item?.documentoUrl
            ),
        nombreArchivo:
            clean(
                item?.nombreArchivo
            ),
        fechaDocumento:
            item?.fechaDocumento ||
            null,
        alcance:
            clean(
                item?.alcance
            )
    };
}


// =====================================================
// HELPERS
// =====================================================

function normalizeUsrRoles(
    values
) {

    const allowed =
        new Set(["USU", "ADM", "PDV", ...Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ")]);

    const input =
        Array.isArray(values)
            ? values
            : [];

    const normalized =
        [
            ...new Set(
                input
                    .map(
                        value =>
                            clean(value)
                                .toUpperCase()
                    )
                    .filter(
                        value =>
                            allowed.has(value)
                    )
            )
        ];

    if (!normalized.includes("USU")) {
        normalized.unshift("USU");
    }

    const order = ["USU", "ADM", "PDV", ...Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ")];

    return order.filter(
        role =>
            normalized.includes(role)
    );
}

function normalizeCodigoEO(value) {

    const normalized =
        clean(value)
            .toUpperCase();

    if (
        !/^EO\d+$/.test(
            normalized
        )
    ) {
        return "";
    }

    return normalized;
}

function token(
    value,
    maxLength
) {

    return clean(value)
        .normalize("NFD")
        .replace(
            /[\u0300-\u036f]/g,
            ""
        )
        .toUpperCase()
        .replace(
            /[^A-Z0-9]/g,
            ""
        )
        .slice(
            0,
            maxLength
        );
}

function addDays(
    date,
    days
) {
    return new Date(
        date.getTime() +
        (
            days *
            24 *
            60 *
            60 *
            1000
        )
    );
}

function toDate(value) {

    if (!value) {
        return null;
    }

    const date =
        value instanceof Date
            ? value
            : new Date(value);

    return (
        Number.isNaN(
            date.getTime()
        )
            ? null
            : date
    );
}

function clean(value) {
    return String(
        value ?? ""
    ).trim();
}


// =====================================================
// SCaD · ACTIVIDADES / PROGRAMACIÓN
// =====================================================
// Módulo base multiempresa.
// Aislamiento obligatorio: APP + EO.
// No tiene relación con TV_SCaD.
// =====================================================

export const scadGetActividades = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = "",
        desde = "",
        hasta = ""
    } = {}) => {

        const context =
            await scadRequireEOAdmin(
                app,
                codigoEO
            );

        if (!context.ok) {
            return context;
        }

        const start =
            scadActivityDate(
                desde
            );

        const end =
            scadActivityDate(
                hasta
            );

        if (
            !start ||
            !end ||
            end <= start
        ) {
            return {
                ok: false,
                mensaje:
                    "El rango del calendario no es válido."
            };
        }

        const result =
            await wixData
                .query(
                    CMS_ACTIVIDADES
                )
                .eq(
                    "app",
                    context.app
                )
                .eq(
                    "enteOperador",
                    context.codigoEO
                )
                .lt(
                    "inicio",
                    end
                )
                .gt(
                    "fin",
                    start
                )
                .ascending(
                    "inicio"
                )
                .limit(1000)
                .find({
                    suppressAuth: true
                });

        const responsablesResult =
            await wixData
                .query(
                    CMS_USR
                )
                .eq(
                    "app",
                    context.app
                )
                .eq(
                    "enteOperador",
                    context.eo?.codigoContexto
                )
                .ascending(
                    "nombreCompleto"
                )
                .limit(1000)
                .find({
                    suppressAuth: true
                });

        return {
            ok: true,

            eo: {
                codigoEO:
                    context.codigoEO,
                nombre:
                    clean(
                        context.eo?.nombre
                    ),
                nombreVisible:
                    clean(
                        context.eo?.nombreVisible ||
                        context.eo?.nombre
                    )
            },

            actividades:
                (
                    result.items ||
                    []
                ).map(
                    scadMapActividad
                ),

            responsables:
                (
                    responsablesResult.items ||
                    []
                ).map(
                    item => ({
                        id:
                            clean(
                                item?._id
                            ),
                        nombre:
                            clean(
                                item?.nombreVisible ||
                                item?.nombreCompleto ||
                                item?.email
                            ),
                        email:
                            clean(
                                item?.email
                            )
                    })
                )
        };
    }
);

export const scadSaveActividad = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = "",
        actividad = {}
    } = {}) => {

        const context =
            await scadRequireEOAdmin(
                app,
                codigoEO
            );

        if (!context.ok) {
            return context;
        }

        const id =
            clean(
                actividad?.id
            );

        const titulo =
            clean(
                actividad?.titulo
            ).slice(
                0,
                180
            );

        const descripcion =
            clean(
                actividad?.descripcion
            ).slice(
                0,
                3000
            );

        const tipoActividad =
            clean(
                actividad?.tipoActividad
            )
                .toUpperCase()
                .slice(
                    0,
                    30
                );

        const responsableId =
            clean(
                actividad?.responsableId
            );

        const ubicacion =
            clean(
                actividad?.ubicacion
            ).slice(
                0,
                500
            );

        const enlace =
            clean(
                actividad?.enlace
            ).slice(
                0,
                1500
            );

        const inicio =
            scadActivityDate(
                actividad?.inicio
            );

        const fin =
            scadActivityDate(
                actividad?.fin
            );

        const todoElDia =
            actividad?.todoElDia ===
            true;

        const activo =
            actividad?.activo !==
            false;

        if (!titulo) {
            return {
                ok: false,
                mensaje:
                    "Captura el nombre de la actividad."
            };
        }

        if (
            !inicio ||
            !fin ||
            fin <= inicio
        ) {
            return {
                ok: false,
                mensaje:
                    "La fecha y hora de término deben ser posteriores al inicio."
            };
        }

        if (
            tipoActividad &&
            ![
                "REUNION",
                "CAPACITACION",
                "EVENTO",
                "JORNADA",
                "PERIODO",
                "OTRO"
            ].includes(
                tipoActividad
            )
        ) {
            return {
                ok: false,
                mensaje:
                    "El tipo de actividad no es válido."
            };
        }

        let responsable = null;

        if (responsableId) {

            const responsableResult =
                await wixData
                    .query(
                        CMS_USR
                    )
                    .eq(
                        "_id",
                        responsableId
                    )
                    .eq(
                        "app",
                        context.app
                    )
                    .eq(
                        "enteOperador",
                        context.eo?.codigoContexto
                    )
                    .limit(1)
                    .find({
                        suppressAuth: true
                    });

            responsable =
                responsableResult.items?.[0] ||
                null;

            if (!responsable) {
                return {
                    ok: false,
                    mensaje:
                        "El responsable no pertenece a esta Empresa Operadora."
                };
            }
        }

        if (
            enlace &&
            !/^https?:\/\//i.test(
                enlace
            )
        ) {
            return {
                ok: false,
                mensaje:
                    "El enlace debe iniciar con http:// o https://."
            };
        }

        const now =
            new Date();

        const values = {
            app:
                context.app,
            enteOperador:
                context.codigoEO,
            titulo,
            descripcion,
            inicio,
            fin,
            todoElDia,
            tipoActividad,
            responsable:
                responsable
                    ? responsable._id
                    : null,
            ubicacion,
            enlace,
            activo,
            fechaActualizacion:
                now
        };

        if (id) {

            const result =
                await wixData
                    .query(
                        CMS_ACTIVIDADES
                    )
                    .eq(
                        "_id",
                        id
                    )
                    .eq(
                        "app",
                        context.app
                    )
                    .eq(
                        "enteOperador",
                        context.codigoEO
                    )
                    .limit(1)
                    .find({
                        suppressAuth: true
                    });

            const current =
                result.items?.[0] ||
                null;

            if (!current) {
                return {
                    ok: false,
                    mensaje:
                        "La actividad no existe en esta Empresa Operadora."
                };
            }

            const saved =
                await wixData.update(
                    CMS_ACTIVIDADES,
                    {
                        ...current,
                        ...values
                    },
                    {
                        suppressAuth: true
                    }
                );

            return {
                ok: true,
                mensaje:
                    "Actividad actualizada.",
                actividad:
                    scadMapActividad(
                        saved
                    )
            };
        }

        const saved =
            await wixData.insert(
                CMS_ACTIVIDADES,
                {
                    ...values,
                    fechaAlta:
                        now
                },
                {
                    suppressAuth: true
                }
            );

        return {
            ok: true,
            mensaje:
                "Actividad programada.",
            actividad:
                scadMapActividad(
                    saved
                )
        };
    }
);

export const scadDeleteActividad = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = "",
        actividadId = ""
    } = {}) => {

        const context =
            await scadRequireEOAdmin(
                app,
                codigoEO
            );

        if (!context.ok) {
            return context;
        }

        const id =
            clean(
                actividadId
            );

        if (!id) {
            return {
                ok: false,
                mensaje:
                    "Actividad no especificada."
            };
        }

        const result =
            await wixData
                .query(
                    CMS_ACTIVIDADES
                )
                .eq(
                    "_id",
                    id
                )
                .eq(
                    "app",
                    context.app
                )
                .eq(
                    "enteOperador",
                    context.codigoEO
                )
                .limit(1)
                .find({
                    suppressAuth: true
                });

        if (
            !result.items?.length
        ) {
            return {
                ok: false,
                mensaje:
                    "La actividad no existe en esta Empresa Operadora."
            };
        }

        await wixData.remove(
            CMS_ACTIVIDADES,
            id,
            {
                suppressAuth: true
            }
        );

        return {
            ok: true,
            mensaje:
                "Actividad eliminada."
        };
    }
);

async function scadRequireEOAdmin(
    app,
    codigoEO
) {

    const appCode =
        token(app, 30);

    const eoCode =
        normalizeCodigoEO(
            codigoEO
        );

    if (!appCode || !eoCode) {
        return {
            ok: false,
            mensaje:
                "Contexto APP/EO no válido."
        };
    }

    let member = null;

    try {
        member =
            await currentMember
                .getMember();
    } catch (error) {
        console.warn(
            "scadRequireEOAdmin | sesión Wix no disponible:",
            error
        );
    }

    const memberId =
        clean(member?._id);

    if (!memberId) {
        return {
            ok: false,
            mensaje:
                "Debes iniciar sesión para administrar la programación."
        };
    }

    const eo =
        await findEOByCode(
            appCode,
            eoCode
        );

    if (!eo || eo.activo !== true) {
        return {
            ok: false,
            mensaje:
                "La Empresa Operadora no existe o está inactiva."
        };
    }

    const usrResult =
        await wixData
            .query(CMS_USR)
            .eq("memberId", memberId)
            .eq("app", appCode)
            .eq(
                "enteOperador",
                clean(
                    eo.codigoContexto
                )
            )
            .limit(2)
            .find({
                suppressAuth: true
            });

    let usr =
        usrResult.items?.[0] ||
        null;

    if (!usr) {
        return {
            ok: false,
            mensaje:
                "No tienes contexto administrativo en esta Empresa Operadora."
        };
    }

    const esAdmPrincipal =
        referenceId(
            eo.admPrincipal
        ) ===
        clean(
            usr._id
        );

    const esAdmSys =
        referenceId(
            eo.admSys
        ) ===
        clean(
            usr._id
        );

    const roles =
        normalizeUsrRoles(
            usr.roles
        );

    if (
        !esAdmPrincipal &&
        !esAdmSys &&
        !roles.includes("ADM")
    ) {
        return {
            ok: false,
            mensaje:
                "No tienes rol ADM en esta Empresa Operadora."
        };
    }

    if (
        (esAdmPrincipal || esAdmSys) &&
        !roles.includes("ADM")
    ) {
        usr.roles =
            normalizeUsrRoles([
                ...roles,
                "ADM"
            ]);

        usr.fechaActualizacion =
            new Date();

        usr =
            await wixData.update(
                CMS_USR,
                usr,
                {
                    suppressAuth: true
                }
            );
    }

    return {
        ok: true,
        app:
            appCode,
        codigoEO:
            eoCode,
        eo,
        usr,
        esAdmPrincipal,
        esAdmSys
    };
}

function scadActivityDate(
    value
) {

    const date =
        value instanceof Date
            ? value
            : new Date(
                clean(
                    value
                )
            );

    if (
        Number.isNaN(
            date.getTime()
        )
    ) {
        return null;
    }

    return date;
}

function scadMapActividad(
    item
) {

    return {
        id:
            clean(
                item?._id
            ),
        titulo:
            clean(
                item?.titulo
            ),
        descripcion:
            clean(
                item?.descripcion
            ),
        inicio:
            item?.inicio instanceof Date
                ? item.inicio.toISOString()
                : "",
        fin:
            item?.fin instanceof Date
                ? item.fin.toISOString()
                : "",
        todoElDia:
            item?.todoElDia === true,
        tipoActividad:
            clean(
                item?.tipoActividad
            ),
        responsableId:
            referenceId(
                item?.responsable
            ),
        ubicacion:
            clean(
                item?.ubicacion
            ),
        enlace:
            clean(
                item?.enlace
            ),
        activo:
            item?.activo === true
    };
}

// =====================================================
// SCaD · DOCUMENTOS
// APP + EO · Gestión ADM y permisos por rol / USR
// =====================================================

export const scadGetDocumentosAdmin = webMethod(
    Permissions.SiteMember,
    async ({ app = "", codigoEO = "" } = {}) => {

        const context =
            await scadRequireEOAdmin(app, codigoEO);

        if (!context.ok) return context;

        const codigoContexto =
            clean(context.eo.codigoContexto);

        const [docsResult, usersResult, documentosActivos] =
            await Promise.all([
                wixData.query(CMS_DOCUMENTOS)
                    .eq("app", context.app)
                    .eq(
                        "enteOperador",
                        codigoContexto
                    )
                    .limit(1000)
                    .find({ suppressAuth: true }),

                wixData.query(CMS_USR)
                    .eq("app", context.app)
                    .eq(
                        "enteOperador",
                        codigoContexto
                    )
                    .limit(1000)
                    .find({ suppressAuth: true }),

                wixData.query(CMS_DOCUMENTOS)
                    .eq("app", context.app)
                    .eq(
                        "enteOperador",
                        codigoContexto
                    )
                    .eq("activo", true)
                    .count({ suppressAuth: true })
            ]);

        const usuarios =
            (usersResult.items || [])
                .map(item => ({
                    id: clean(item._id),
                    nombre:
                        clean(
                            item.nombreCompleto ||
                            item.nombreVisible ||
                            item.email
                        ),
                    email: clean(item.email),
                    roles:
                        normalizeUsrRoles(item.roles)
                }))
                .sort((a,b) =>
                    a.nombre.localeCompare(
                        b.nombre,
                        "es",
                        { sensitivity: "base" }
                    )
                );

        const items =
            (docsResult.items || [])
                .map(mapDocumentoAdmin)
                .sort((a,b) =>
                    String(b.fechaDocumento || b.fechaAlta || "")
                        .localeCompare(
                            String(a.fechaDocumento || a.fechaAlta || "")
                        )
                );

        const capacidadDocumentos =
            getDocumentCapacityState({
                limiteDocumentos:
                    Number.isInteger(
                        context.eo?.limiteDocumentos
                    )
                        ? context.eo.limiteDocumentos
                        : null,
                documentosActivos
            });

        return {
            ok: true,
            eo: {
                codigoEO:
                    clean(context.eo.codigoEO),
                nombreVisible:
                    clean(
                        context.eo.nombreVisible ||
                        context.eo.nombre
                    )
            },
            capacidadDocumentos,
            items,
            usuarios,
            roles: ["USU","ADM","A","B","C"]
        };
    }
);

export const scadSaveDocumentoAdmin = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = "",
        documento = {}
    } = {}) => {

        const context =
            await scadRequireEOAdmin(app, codigoEO);

        if (!context.ok) return context;

        const titulo =
            clean(documento?.titulo);

        const documentoUrl =
            clean(documento?.documentoUrl);

        if (!titulo) {
            return {
                ok: false,
                mensaje:
                    "El título del documento es obligatorio."
            };
        }

        if (!documentoUrl) {
            return {
                ok: false,
                mensaje:
                    "La URL del documento es obligatoria."
            };
        }

        const alcance =
            token(
                documento?.alcance || "GENERAL",
                20
            );

        if (
            !["GENERAL","ROLES","USUARIOS","MIXTO"]
                .includes(alcance)
        ) {
            return {
                ok: false,
                mensaje:
                    "Alcance de documento no válido."
            };
        }

        const roles =
            normalizeUsrRolesForDocument(
                documento?.roles
            );

        const usuarios =
            [
                ...new Set(
                    (
                        Array.isArray(documento?.usuarios)
                            ? documento.usuarios
                            : []
                    )
                    .map(clean)
                    .filter(Boolean)
                )
            ];

        if (
            (alcance === "ROLES" ||
             alcance === "MIXTO") &&
            !roles.length
        ) {
            return {
                ok: false,
                mensaje:
                    "Selecciona al menos un rol."
            };
        }

        if (
            (alcance === "USUARIOS" ||
             alcance === "MIXTO") &&
            !usuarios.length
        ) {
            return {
                ok: false,
                mensaje:
                    "Selecciona al menos un usuario."
            };
        }

        if (usuarios.length) {
            const validUsers =
                await wixData.query(CMS_USR)
                    .eq("app", context.app)
                    .eq(
                        "enteOperador",
                        clean(context.eo.codigoContexto)
                    )
                    .hasSome("_id", usuarios)
                    .limit(1000)
                    .find({ suppressAuth: true });

            const validIds =
                new Set(
                    (validUsers.items || [])
                        .map(item => clean(item._id))
                );

            if (
                usuarios.some(id => !validIds.has(id))
            ) {
                return {
                    ok: false,
                    mensaje:
                        "Uno o más usuarios no pertenecen a esta Empresa Operadora."
                };
            }
        }

        const id =
            clean(documento?.id);

        const now = new Date();

        let item = null;

        if (id) {
            item =
                await wixData.get(
                    CMS_DOCUMENTOS,
                    id,
                    { suppressAuth: true }
                );

            if (
                !item ||
                token(item.app,30) !== context.app ||
                clean(item.enteOperador) !==
                    clean(context.eo.codigoContexto)
            ) {
                return {
                    ok: false,
                    mensaje:
                        "El documento no pertenece a esta Empresa Operadora."
                };
            }
        } else {
            item = {
                app: context.app,
                enteOperador:
                    clean(context.eo.codigoContexto),
                fechaAlta: now
            };
        }

        const requestedActivo =
            documento?.activo !== false;

        const currentActivo =
            id
                ? item?.activo === true
                : false;

        const consumeNuevoLugar =
            requestedActivo &&
            (
                !id ||
                currentActivo === false
            );

        if (consumeNuevoLugar) {

            const limiteDocumentos =
                Number.isInteger(
                    context.eo?.limiteDocumentos
                ) &&
                context.eo.limiteDocumentos >= 0
                    ? context.eo.limiteDocumentos
                    : null;

            if (limiteDocumentos === null) {
                return {
                    ok: false,
                    code:
                        "DOCUMENT_LIMIT_NOT_CONFIGURED",
                    mensaje:
                        "La Empresa Operadora no tiene configurado un límite de documentos."
                };
            }

            const documentosActivos =
                await wixData.query(CMS_DOCUMENTOS)
                    .eq("app", context.app)
                    .eq(
                        "enteOperador",
                        clean(
                            context.eo.codigoContexto
                        )
                    )
                    .eq("activo", true)
                    .count({ suppressAuth: true });

            if (
                documentosActivos >=
                limiteDocumentos
            ) {
                return {
                    ok: false,
                    code:
                        "DOCUMENT_LIMIT_REACHED",
                    mensaje:
                        `Se alcanzó el límite de ${limiteDocumentos} documentos activos autorizado para esta Empresa Operadora.`
                };
            }
        }

        item.titulo = titulo;
        item.descripcion =
            clean(documento?.descripcion);
        item.categoria =
            clean(documento?.categoria);
        item.documentoUrl =
            documentoUrl;
        item.nombreArchivo =
            clean(documento?.nombreArchivo);
        item.fechaDocumento =
            documento?.fechaDocumento
                ? new Date(documento.fechaDocumento)
                : now;
        item.alcance = alcance;
        item.roles =
            alcance === "GENERAL" ||
            alcance === "USUARIOS"
                ? []
                : roles;
        item.usuarios =
            alcance === "GENERAL" ||
            alcance === "ROLES"
                ? []
                : usuarios;
        item.activo =
            requestedActivo;
        item.fechaActualizacion = now;

        const saved =
            id
                ? await wixData.update(
                    CMS_DOCUMENTOS,
                    item,
                    { suppressAuth: true }
                )
                : await wixData.insert(
                    CMS_DOCUMENTOS,
                    item,
                    { suppressAuth: true }
                );

        return {
            ok: true,
            mensaje:
                id
                    ? "Documento actualizado."
                    : "Documento agregado.",
            documento:
                mapDocumentoAdmin(saved)
        };
    }
);

export const scadDeleteDocumentoAdmin = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = "",
        documentoId = ""
    } = {}) => {

        const context =
            await scadRequireEOAdmin(app, codigoEO);

        if (!context.ok) return context;

        const id = clean(documentoId);

        if (!id) {
            return {
                ok: false,
                mensaje:
                    "Documento no especificado."
            };
        }

        const item =
            await wixData.get(
                CMS_DOCUMENTOS,
                id,
                { suppressAuth: true }
            );

        if (
            !item ||
            token(item.app,30) !== context.app ||
            clean(item.enteOperador) !==
                clean(context.eo.codigoContexto)
        ) {
            return {
                ok: false,
                mensaje:
                    "El documento no pertenece a esta Empresa Operadora."
            };
        }

        await wixData.remove(
            CMS_DOCUMENTOS,
            id,
            { suppressAuth: true }
        );

        return {
            ok: true,
            documentoId: id,
            mensaje:
                "Documento eliminado."
        };
    }
);

function normalizeUsrRolesForDocument(values) {
    const allowed =
        new Set(["USU","ADM","A","B","C"]);

    return [
        ...new Set(
            (
                Array.isArray(values)
                    ? values
                    : []
            )
            .map(value =>
                clean(value).toUpperCase()
            )
            .filter(value =>
                allowed.has(value)
            )
        )
    ];
}

function mapDocumentoAdmin(item = {}) {
    return {
        id: clean(item._id),
        titulo: clean(item.titulo),
        descripcion:
            clean(item.descripcion),
        categoria:
            clean(item.categoria),
        documentoUrl:
            clean(item.documentoUrl),
        nombreArchivo:
            clean(item.nombreArchivo),
        fechaDocumento:
            item.fechaDocumento || null,
        alcance:
            token(
                item.alcance || "GENERAL",
                20
            ),
        roles:
            normalizeUsrRolesForDocument(
                item.roles
            ),
        usuarios:
            Array.isArray(item.usuarios)
                ? item.usuarios.map(clean).filter(Boolean)
                : [],
        activo:
            item.activo === true,
        fechaAlta:
            item.fechaAlta || null,
        fechaActualizacion:
            item.fechaActualizacion || null
    };
}

// =====================================================
// backend/sys.web.js · ACTUALIZACIÓN v0.11.2
// BLOQUE NUEVO: EO · REGISTRO DIRECTO / PREALTA DE USUARIO
// =====================================================
//
// INSERTAR como nueva exportación en backend/sys.web.js v0.11.1.
//
// No sustituye autenticación.
// No consulta Members/PrivateMembersData.
// No exige memberId.
// No modifica contexto ni autorización.
//
// El registro queda pre-registrado en SCaD_USR y todavía no es
// un usuario operativo de la app hasta que el flujo global posterior
// vincule su identidad Wix/memberId.
//
// Reutiliza helpers YA EXISTENTES en sys.web.js:
//   scadRequireEOAdmin()
//   normalizeEmail()
//   clean()
//   generarSiguienteCodigoUSR()
//   normalizeUsrRoles()
//   mapEOUsrAdmin()
//
// No requiere imports ni colecciones nuevas.
// =====================================================

export const sysPreRegisterEOUser = webMethod(
    Permissions.SiteMember,
    async ({
        app = "",
        codigoEO = "",
        nombre = "",
        apellidoPaterno = "",
        apellidoMaterno = "",
        nombreVisible = "",
        telefono = "",
        email = ""
    } = {}) => {

        // -----------------------------------------------------
        // 1. El operador debe ser ADM válido de esa APP/EO.
        // -----------------------------------------------------

        const context =
            await scadRequireEOAdmin(
                app,
                codigoEO
            );

        if (!context?.ok) {
            return context;
        }

        const appCode =
            token(
                app,
                30
            );

        const codigoContextoEO =
            clean(
                context.eo?.codigoContexto
            );

        if (!appCode) {
            return {
                ok: false,
                mensaje:
                    "APP no especificada."
            };
        }

        if (!codigoContextoEO) {
            return {
                ok: false,
                mensaje:
                    "No se resolvió el contexto de la Empresa Operadora."
            };
        }

        // -----------------------------------------------------
        // 2. Identidad capturada por PAEO.
        // -----------------------------------------------------

        const nombreUsr =
            clean(
                nombre
            );

        const apellidoPaternoUsr =
            clean(
                apellidoPaterno
            );

        const apellidoMaternoUsr =
            clean(
                apellidoMaterno
            );

        const nombreCompleto =
            [
                nombreUsr,
                apellidoPaternoUsr,
                apellidoMaternoUsr
            ]
            .filter(Boolean)
            .join(" ");

        const nombreVisibleUsr =
            clean(
                nombreVisible
            ) ||
            nombreCompleto;

        const correo =
            normalizeEmail(
                email
            );

        const telefonoUsr =
            clean(
                telefono
            );

        if (!nombreUsr) {
            return {
                ok: false,
                mensaje:
                    "Captura el nombre del usuario."
            };
        }

        if (!apellidoPaternoUsr) {
            return {
                ok: false,
                mensaje:
                    "Captura el apellido paterno."
            };
        }

        if (!nombreVisibleUsr) {
            return {
                ok: false,
                mensaje:
                    "Captura el nombre visible."
            };
        }

        if (!correo) {
            return {
                ok: false,
                mensaje:
                    "Captura un correo electrónico válido."
            };
        }

        // -----------------------------------------------------
        // 3. Evitar duplicado dentro de la misma APP/EO.
        //
        // El correo es la referencia disponible en esta etapa.
        // NO se intenta resolver memberId aquí.
        // -----------------------------------------------------

        const existing =
            await wixData
                .query(CMS_USR)
                .eq(
                    "app",
                    appCode
                )
                .eq(
                    "enteOperador",
                    codigoContextoEO
                )
                .eq(
                    "email",
                    correo
                )
                .limit(2)
                .find({
                    suppressAuth: true
                });

        if (
            existing.items.length >
            1
        ) {
            return {
                ok: false,
                code:
                    "USR_DUPLICATE_EMAIL",
                mensaje:
                    "Existe más de un SCaD_USR con ese correo en la misma APP/EO."
            };
        }

        if (
            existing.items.length ===
            1
        ) {
            return {
                ok: false,
                code:
                    "USR_ALREADY_EXISTS",
                mensaje:
                    "Ese correo ya está registrado como usuario de esta Empresa Operadora.",
                user:
                    mapEOUsrAdmin(
                        existing.items[0]
                    )
            };
        }

        // -----------------------------------------------------
        // 4. Crear SCaD_USR previo.
        //
        // IMPORTANTE:
        // memberId queda vacío porque esta operación NO es login.
        //
        // activo=false:
        // todavía no existe identidad Wix vinculada para operar.
        // Por ello tampoco consume capacidad de usuario activo.
        //
        // activoPricing / activoCodigo quedan explícitamente false.
        // -----------------------------------------------------

        const now =
            new Date();

        const codigoUSR =
            await generarSiguienteCodigoUSR();

        const codigoContextoUSR =
            `${codigoUSR}-${appCode}-${codigoContextoEO}`;

        const item = {
            codigoUSR,

            codigoContexto:
                codigoContextoUSR,

            memberId:
                "",

            app:
                appCode,

            enteOperador:
                codigoContextoEO,

            nombre:
                nombreUsr,

            apellidoPaterno:
                apellidoPaternoUsr,

            apellidoMaterno:
                apellidoMaternoUsr,

            nombreCompleto,

            nombreVisible:
                nombreVisibleUsr,

            email:
                correo,

            telefono:
                telefonoUsr,

            roles:
                normalizeUsrRoles([
                    "USU"
                ]),

            activo:
                false,

            activoPricing:
                false,

            activoCodigo:
                false,

            fechaAlta:
                now,

            fechaBaja:
                now,

            fechaActualizacion:
                now,

            ultimaVerificacionAcceso:
                null
        };

        const saved =
            await wixData.insert(
                CMS_USR,
                item,
                {
                    suppressAuth: true
                }
            );

        return {
            ok: true,
            mensaje:
                "Usuario registrado previamente en la Empresa Operadora.",

            user:
                mapEOUsrAdmin(
                    saved
                )
        };
    }
);
