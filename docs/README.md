# Biblioteca técnica SYS

Biblioteca incremental de arquitectura, reglas funcionales y contratos de integración que no se deducen directamente del código.

Consultar primero [README.md](../README.md) y [AGENTS.md](../AGENTS.md).

## Estado de la biblioteca

### Identidad, autenticación y contexto (AUT + CTX)

El 25-12-2026 se incorporaron o contrastaron 12 archivos suministrados directamente desde Wix, incluidos el backend SYS, contexto USR/EO, emisión y verificación de tokens, página de autenticación y ambos HTML, perfil, punto de entrada HTTP y dependencias comerciales. Ver rutas, versiones y responsabilidades en el [README principal](../README.md#autenticación-y-contexto-página-wix).

Fuente de referencia: copias entregadas por el responsable; publicación independiente y pruebas de operación no verificadas. El archivo HTTP contiene dependencias de múltiples aplicaciones que se recuperarán conforme se intervengan sus respectivos módulos.

Esquemas CMS de identidad y acceso: [cms-aut-ctx.json](cms-aut-ctx.json), obtenidos directamente del sitio Wix SCaD el 25-12-2026. Contiene campos, tipos, relaciones, revisiones y permisos de `SCaD_USR`, `SCaD_EO`, `SCaD_CodigosAcceso` y `MNS_Apps` (90 campos incluidos los de sistema). No contiene registros reales ni credenciales.

Pendiente: `SCaD_AuthBridge`, referenciada en `scadUsr.web.js`, no se localizó en el catálogo completo de colecciones del sitio. Confirmar su situación antes de intervenir ese flujo. También queda pendiente la vigencia de otros archivos.

### Administración central y ADM-EO

El 25-12-2026 se incorporaron cinco fuentes recuperadas del editor de Wix: Velo de `SYS_Panel` v0.7.7, TopBar v0.5.1, accesos del panel v1.4.9, Gestión EO v0.5.3 y `public/sysAccesoPanel.js` v0.1.0. Consultar [Panel de administración central SYS](../README.md#panel-de-administración-central-sys). Las dos interfaces compartidas ADM-EO fueron contrastadas con el editor de Wix (`LOT_Panel`): Gestión de acceso v0.1.10 idéntica a GitHub y Gestión de usuarios v0.4.10 idéntica salvo salto de línea final. `NEX_Panel` conserva versiones previas (v0.1.8 y v0.4.9 respectivamente). No se modificaron los HTML; la sincronización de APPs se realizará solamente cuando corresponda intervenirlas. No se ha comprobado publicación ni ejecutado pruebas funcionales. Capacitación, Asistente IA y configuración TVD se completarán por bloques.

No se declara vigente ningún código por su sola presencia en GitHub.

Incorporar documentación conforme se auditen o intervengan componentes. Conservar las rutas existentes de código (`backend/`, `html/`, `tests/`, `tvd/`) hasta que se justifique un cambio. No duplicar código ni documentación.
