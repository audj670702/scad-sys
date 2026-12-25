# Biblioteca técnica SYS

Biblioteca incremental de arquitectura, reglas funcionales y contratos de integración que no se deducen directamente del código.

Consultar primero [README.md](../README.md) y [AGENTS.md](../AGENTS.md).

## Estado de la biblioteca

### Identidad, autenticación y contexto (AUT + CTX)

El 25-12-2026 se incorporaron o contrastaron 12 archivos suministrados directamente desde Wix, incluidos el backend SYS, contexto USR/EO, emisión y verificación de tokens, página de autenticación y ambos HTML, perfil, punto de entrada HTTP y dependencias comerciales. Ver rutas, versiones y responsabilidades en el [README principal](../README.md#autenticación-y-contexto-página-wix).

Fuente de referencia: copias entregadas por el responsable; publicación independiente y pruebas de operación no verificadas. El archivo HTTP contiene dependencias de múltiples aplicaciones que se recuperarán conforme se intervengan sus respectivos módulos.

Pendiente de completar: esquemas CMS de identidad y acceso (`SCaD_USR`, `SCaD_EO`, `SCaD_CodigosAcceso`, `MNS_Apps` y `SCaD_AuthBridge`), así como interfaces administrativas SYS y vigencia de otros archivos. No se requieren registros reales de usuarios ni credenciales.

No se declara vigente ningún código por su sola presencia en GitHub.

Incorporar documentación conforme se auditen o intervengan componentes. Conservar las rutas existentes de código (`backend/`, `html/`, `tests/`, `tvd/`) hasta que se justifique un cambio. No duplicar código ni documentación.
