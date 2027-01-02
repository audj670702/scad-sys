# scad-sys
SYS · Capa común de la plataforma SCaD (uso interno)

Código compartido por las APPs de SCaD que viven en el sitio scad.mx. Cada archivo indica su destino en Wix.

Consultar [AGENTS.md](AGENTS.md) y [biblioteca técnica](docs/README.md) antes de intervenir. Las versiones de `sys.web.js`, `nexusAuth.js`, `sysPerfilCore.js`, `tvdComercial.js`, `scadUsr.web.js`, `sysToken.web.js`, el Velo de `/sys-autenticacion`, `sysAutenticacion.html`, `sysRegistroUSR.html`, `http-functions.js`, `sysComercial.js` y `sysComercialCore.js` fueron suministradas por el responsable desde Wix el 25-12-2026; no se ha comprobado independientemente su publicación ni la vigencia de los demás archivos.

## Integraciones transversales de la Suite

La transversalidad definida comprende el Asistente IA, los servicios de integración Google Drive y Google Calendar, el Monitor TVD, la Instalación PWA, el [servicio de pagos de EO](docs/pagos.md) y el [estándar de identificación USR y lectura QR](docs/identificacion-qr.md). Consultar los [criterios aprobados y referencias de integración](docs/README.md#transversalidad-definida-para-la-suite-scad) antes de desarrollar o intervenir estas funciones. El [contrato técnico de integración del Monitor TVD](docs/README.md#monitor-tvd-referencia-técnica) enlaza las fuentes canónicas del reproductor central y el ejemplo NEWS, sin duplicar código. La [Instalación PWA](docs/README.md#instalación-pwa--componente-transversal) dispone de código y diseño comunes en [pwa/instalacion/](pwa/instalacion/), con tutorial único; adoptar desde TVD y nuevas APPs, y gradualmente en las existentes. Fuente v0.1.2; distribución común versionada en app.scad.mx y tutorial único existente en ese dominio. TVD v0.4.30 corrige el flujo nativo; comprobación física Android/iPhone pendiente. Identificación QR: primera implementación VENTAS v0.1.10-dev publicada; lector de referencia RESIDENCIAL; extracción y distribución común SYS pendientes. Las demás candidaturas requieren confirmación de alcance.

## Backend global SYS

| Archivo | Destino en Wix |
|---|---|
| `backend/sys.web.js` v0.11.24 | `backend/sys.web.js` |
| `backend/nexusAuth.js` v0.1.5 | `backend/nexusAuth.js` |
| `backend/sysPerfilCore.js` v0.2.0 | `backend/sysPerfilCore.js` |
| `backend/tvdComercial.js` v1.3.0 | `backend/tvdComercial.js` |
| `backend/scadUsr.web.js` v0.5.11 | `backend/scadUsr.web.js` |
| `backend/sysToken.web.js` v0.1.3 | `backend/sysToken.web.js` |
| `backend/http-functions.js` (sin versión global explícita; copia 25-12-2026) | `backend/http-functions.js` |

EO, USR, política de acceso, códigos individuales, prealta y gestión de usuarios del Panel ADM-EO, para todas las APPs (NEXUS, GESTIÓN, LOT…). Cada APP llama las mismas funciones con su `app`.

- **Cupo de usuarios:** sólo cuentan los USR activos. Asistencia SYS (`admSys`) no cuenta, salvo que sea también el ADM Principal (v0.11.18).
- **Acceso libre (v0.11.19 / v0.1.10):** lo decide la EO en cualquier plan; no depende de `usuariosIlimitados`. El cupo (`limiteUsuarios`) sigue aplicando.

Dependencias locales directas de `sys.web.js`: `nexusAuth`, `sysPerfilCore` y `tvdComercial`. `tvdComercial.js` es un componente de TVD incluido aquí como dependencia directa de SYS: resuelve identidad SYS para TVD y gestiona alta comercial, vigencia y oferta. Depende de `backend/sysComercial` (contenido y dependencia `sysComercialCore` contrastados con los códigos suministrados desde Wix), Wix Data, Wix Pricing Plans v2 y Wix Auth. Su ubicación canónica definitiva se revisará al organizar TVD; evitar mantener dos copias divergentes. `sysPerfilCore.js` gestiona el perfil y utiliza Wix Members como fuente del avatar; depende de Wix Data, Wix Media, Wix Members v2 y Wix Auth. Sus funciones de modificación requieren identidad y autorización validadas por el llamador. `nexusAuth.js` es exclusivamente backend; firma y verifica tokens de sesión SYS. El flujo de autenticación y retorno se incorpora en `pages/sys-autenticacion.js`; la emisión se implementa en `sysToken.web.js` y la renovación en endpoints de `http-functions.js` y adaptadores específicos por APP.

## Autenticación y contexto (página Wix)

| Archivo | Destino en Wix |
|---|---|
| `pages/sys-autenticacion.js` v0.1.12 | Velo de `/sys-autenticacion` |
| `html/sysAutenticacion.html` v0.1.1 | `#htmlAutenticacion` |
| `html/sysRegistroUSR.html` v0.1.1 | `#htmlRegistroUSR` |

Versión efectiva indicada por la constante `VERSION` (el encabezado conserva v0.1.0). La página gestiona login/logout, selección y registro de contexto de usuario y retorno a la aplicación con token SYS cuando corresponde. Depende de `backend/scadUsr.web` y `backend/sysToken.web` (incorporados), Wix Members y Pricing Plans frontend, y los componentes `#htmlAutenticacion` y `#htmlRegistroUSR`. Ambos HTML están incorporados. El registro USR presenta selección de EO, validación de admisión y ficha de usuario. `http-functions.js` está incorporado como archivo transversal de endpoints HTTP de Wix. Contiene contexto, perfiles y renovación de tokens de distintas APP (incluidos NEXUS, REDES, GESTION y MRD); sus numerosas dependencias específicas se revisarán por módulo, sin requerir toda la Suite en el bloque inicial. No se identifica una versión global explícita; usar el commit como referencia.

`scadUsr.web.js` centraliza la resolución y registro de USR/EO, validación de admisión y puente temporal Wix→PWA (`SCaD_AuthBridge`); utiliza Wix Data, Members y Pricing Plans. `sysToken.web.js` emite tokens a partir de la sesión Wix y un contexto USR activo, mediante `getUsrContext` y `signNexusToken`.

## Panel de administración central SYS

Copias recuperadas directamente del editor Wix el 25-12-2026 (estado de edición; publicación no contrastada).

| Archivo | Versión | Destino en Wix |
|---|---|---|
| `pages/SYS_Panel.js` | v0.7.7 | Velo de la página `SYS_Panel` |
| `html/sysTopBar.html` | v0.5.1 | `#htmlTopBar` |
| `html/sysAccesosPanel.html` | v1.4.9 | `#htmlAccesosPanel` |
| `html/sysEO.html` | v0.5.3 | `#htmlEO` |
| `public/sysAccesoPanel.js` | v0.1.1 | `public/sysAccesoPanel.js` |

El Panel SYS central gestiona sesión Wix, navegación, EO, administradores y condiciones contractuales. Delega la autorización de programas, Asistente IA y configuración de límites TVD en `backend/sysCapacitacion.web.js`, `backend/scadIaAdmin.web.js` y `backend/tvdSysConfig.web.js` respectivamente; esos componentes y sus dependencias se documentarán en los bloques correspondientes. En el editor se identificó `#htmlAutProgramas` (v0.3.1), cuya fuente queda pendiente. `#htmlAsistenteIA` v0.1.2 está incorporado en el bloque Asistente IA.

El módulo público `sysAccesoPanel.js` conecta los HTML compartidos de Gestión de acceso y Gestión de usuarios del ADM-EO con `backend/sys.web.js`. Exporta `sysAccesoConectarPanel` y `sysUsuariosConectarPanel`; recibe la APP y una función de contexto del panel. El backend valida el acceso del administrador de la EO. Reutilizar este módulo cuando corresponda en lugar de duplicar la conexión.

## Componentes HTML del Panel ADM-EO (compartidos)

| Archivo | Componente en Wix |
|---|---|
| `html/sysGestionAcceso.html` v0.1.10 | `#htmlGestionAcceso` |
| `html/sysGestionUsuarios.html` v0.4.11 | HTML canónico integrado en VEN; otros paneles conservan sus versiones |

Los usan NEXUS y LOT. Desde v0.1.9 / v0.4.10 cada APP puede mandar en `CONTEXT`: `opciones.planesDePago:false` (oculta Plan de pago), `terminos` (`usuario`/`usuarios`, p. ej. jugador/jugadores) y, en Gestión de acceso, `codigoLocalizacion` (lo muestra para compartirlo). Si no los manda, se ven igual que antes.

Contraste directo con el editor Wix (25-12-2026): en `LOT_Panel`, `#htmlGestionAcceso` v0.1.10 coincide exactamente con GitHub y `#htmlGestionUsuarios` v0.4.10 coincide salvo el salto de línea final. `NEX_Panel` muestra versiones anteriores (Acceso v0.1.8 y Usuarios v0.4.9); no sustituir las fuentes canónicas por estas copias. LOT utiliza su propio cableado Velo v2.2.0 para esos componentes; no asumir que todos los paneles usan `public/sysAccesoPanel.js`. Estado de publicación no comprobado.

## Asistente IA (SYS)

Fuentes recuperadas directamente del editor Wix el 25-12-2026 (estado de edición; no contrastadas con publicación).

| Archivo | Versión | Responsabilidad |
|---|---|---|
| `backend/scadIaCore.js` | v0.1.0 | Contratos, contexto, permisos de lectura y entidades |
| `backend/scadIaStore.js` | v0.1.0 | Configuración, recuperación de unidades y persistencia |
| `backend/scadIaContext.js` | v0.1.0 | Adaptador de identidad y contexto verificado de GESTIÓN |
| `backend/scadIaEngine.js` | v0.2.0 | Motor de recuperación y respuesta, límites de consumo, piloto y operación GESTIÓN |
| `backend/scadIaAdmin.web.js` | v0.1.3 | Administración institucional de bibliotecas y piloto |
| `html/sysAsistenteIA.html` | v0.1.2 | HTML `#htmlAsistenteIA` de `SYS_Panel` |

El Velo de `SYS_Panel.js` v0.7.7 ya registrado conecta el HTML administrativo y los métodos web institucionales. `backend/http-functions.js` ya contiene `options_scadIaGestion` y `post_scadIaGestion`, con dependencia de `runGestionAssistant`. El código actual de contexto y motor tiene especialización GESTIÓN; no presume disponibilidad operativa en otras APPs. Depende de SYS (`nexusAuth`, `SCaD_USR`, `SCaD_EO`, `MNS_Apps`), `GES_Catalogos` para la membresía específica y servicios Wix Data, Members, Auth, Fetch y Secrets. Los secretos residen en Wix Secrets Manager; no se incluyen valores.

Consultar [esquemas CMS](docs/cms-asistente-ia.json) y [estado técnico](docs/README.md#asistente-ia-biblioteca-técnica). La biblioteca de ayuda al usuario permanece en sus CMS; GitHub documenta código y esquema, no los registros de conocimiento, conversaciones o consumo.

## Servicios Google Drive y Google Calendar (SYS)

Fuentes recuperadas directamente del editor Wix el 25-12-2026 (estado de edición, publicación no contrastada). En los archivos sin versión explícita, usar el commit de GitHub para identificar la copia.

| Archivo | Versión | Responsabilidad |
|---|---|---|
| `backend/sysGoogleDrive.js` | v0.1.7 | Conexión OAuth por EO, autorización, carpetas, carga, lectura y Picker |
| `backend/sysGoogleDrive.web.js` | v0.1.3 | Interfaz web con sesión Wix |
| `backend/sysGoogleDrivePickerConfig.web.js` | v0.1.1 | Configuración de Picker y entrada CPC |
| `backend/sysGoogleCalendarConexion.js` | Sin versión explícita | Estado de conexión y generación por APP + EO + USR |
| `backend/sysGoogleCalendarOAuth.js` | Sin versión explícita | OAuth, consentimiento, PKCE y validación del retorno |
| `backend/sysGoogleCalendarPiloto.js` | Sin versión explícita | Cifrado de autorización, provisión de calendario y envío/proyección de actividades |

**Drive:** servicio compartido por EO. El núcleo resuelve el contexto SYS, restringe conectar/desconectar a admPrincipal y permite gestionar archivos y carpetas desde llamadores autorizados. Incluye adaptadores específicos para GESTIÓN; los métodos web de Picker incluyen una entrada CPC. Depende de `nexusAuth`, Wix Data, Wix Fetch, Wix Secrets y Node crypto/https; las dependencias de datos SYS son `SCaD_EO`, `SCaD_USR` y `SCaD_GoogleConexiones`, con `GES_Catalogos` para reglas de GESTIÓN. La autorización de Drive utiliza cifrado; no se deben incluir tokens ni valores de secretos en GitHub.

**Calendar:** el servicio recuperado vincula la conexión por APP + EO + USR, administra estado OAuth y autorización protegida, y proyecta actividades a calendarios. `sysGoogleCalendarPiloto.js` incluye el llamador GESTIÓN y un procesador parametrizado por APP. No equivale a la lógica funcional de Programación de cada APP, ni a las piezas específicas de TVD. Los callbacks de Drive y Calendar utilizan `backend/http-functions.js`, ya registrado; incluye `sysDriveProcesarRegreso`, `crearGoogleCalendarOAuth` y `gestionGcalRegistrarConexion` como dependencias. Los adaptadores de cada APP y de TVD se contrastarán al abordarlas.

**Discrepancia:** el archivo `backend/sysGoogleCalendarCore.js` en el editor muestra encabezado `sysProgramacionCore.js` v0.1.0 y exportaciones `sysPrg*` de Programación. No se incorpora como fuente de referencia de Calendar; confirmar su identidad y uso antes de intervenir. No se modifica ni elimina en Wix.

Esquemas y permisos de [CMS Google](docs/cms-google.json), sin registros ni valores de autorización. Consultar [estado de la biblioteca](docs/README.md#servicios-google-drive-y-calendar-biblioteca-técnica).

## Módulo comercial (Wix Pricing Plans)

| Archivo | Destino en Wix |
|---|---|
| `backend/sysComercialCore.js` v1.5 | `backend/sysComercialCore.js` |
| `backend/sysComercial.js` v1.0 | `backend/sysComercial.js` |

Normaliza para cualquier APP el modelo comercial que REDES ya usa en producción.

- **Planes vigentes:** órdenes `ACTIVE` del miembro para los planes de la APP. Si tiene varios, cuenta el nivel más alto.
- **Registro de EO por autoservicio:** cuando el miembro tiene un plan vigente y aún no es titular de una EO de la APP. Crea en este orden:
  1. el `SCaD_USR` titular (roles USU y ADM);
  2. la cuenta silenciosa **Asistencia SYS** como `admSys`;
  3. la `SCaD_EO` con `codigoEO` consecutivo, `codigoContexto` `EO###-APP-CORTO`, la política de acceso de USR (controlado por código y registro directo) y los límites del plan.
- **Vigencia:**
  - Una EO comercial opera mientras su titular tenga un plan vigente.
  - Pricing se consulta como máximo cada 10 minutos y el resultado se guarda en el `SCaD_USR` del titular (`activoPricing`, `ultimaVerificacionAcceso`), los mismos campos que usa REDES.
  - Toda EO de la APP necesita que su titular tenga un plan vigente. No hay EO de cortesía.
- **Quién paga (v1.4):** la EO, a través de su titular (admPrincipal, quien compró el plan). Los USR nunca pagan. `SCaD_EO.accesoPricing` y `pricingPlanIds` son la política de acceso de USR de SYS y este módulo no los usa; el registro deja esa política en acceso controlado por código y registro directo (prealta).

- **Plan vencido (v1.1):**
  - `eosVencidas(dias)` devuelve las EO comerciales activas cuyo titular no tiene plan vigente y cuya última orden terminó hace `dias` o más. Si Pricing no responde, no se declara vencida ninguna.
  - `desactivarEO(eo)` desactiva la EO (`activo: false`, `fechaBaja`, `motivoBaja: 'PLAN_VENCIDO'`) y todos sus `SCaD_USR`. No borra nada en SYS; cada APP borra antes sus propios datos.
  - Si el titular vuelve a comprar, `registrarEO` reactiva esa misma EO (mismo código) y los usuarios que se desactivaron con ella.

- **Límites por plan (v1.3):** la APP declara en `LIMITES_NIVEL` los campos de Panel SYS de cada nivel (por ejemplo `limiteUsuarios`, `limiteDocumentos`). Se aplican al registrar o reactivar la EO y, si el titular cambia de plan, se actualizan en la siguiente verificación con Pricing.

Cada APP declara su configuración: `APP`, `PLANES` (id y nivel), `NIVELES`, `LIMITES_NIVEL` y, si hace falta, `LIMITES_EO`.

```js
import { comercial } from 'backend/sysComercial';
const C = comercial(CFG);
await C.vigenciaEO(eo);            // ¿la EO puede operar?
await C.nivelEO(eo);               // 'BASICO' | 'ESTANDAR' | 'PRO' | ''
await C.registrarEO(ident, datos); // autoservicio después de comprar (o reactivación)
await C.eosVencidas(30);           // EO sin plan desde hace 30 días
await C.desactivarEO(eo);          // EO y usuarios inactivos
```

Requiere los paquetes `@wix/pricing-plans` y `@wix/essentials` en el sitio, los mismos que REDES.

### APPs que lo usan

| APP | Desde | Configuración |
|---|---|---|
| LOT (Lotería) | v1.0 | `loteria/wix/lotPlan.js` |
| REDES | pendiente (etapa 2) | hoy conserva su propia copia en `redesCore.js` |

## Pruebas

`npm test` (Node 22 o posterior, sin dependencias).

## Seguridad

Repositorio privado. No subir claves ni secretos. La identidad siempre se obtiene en el backend, desde la sesión de Wix o el token SYS verificado, nunca del navegador.

## Gestión de usuarios y roles (01-ene-2027, publicado)
[Contrato técnico](docs/usuarios-roles.md). SYS backend v0.11.24 y conector v0.1.1 publicados en Wix; HTML canónico v0.4.11 integrado y comprobado en producción VEN EO021. La restricción ADM y cuenta silenciosa aplican transversalmente; no se sustituyeron las interfaces de otras APPs. Consultar contrato y pendientes de validación.
