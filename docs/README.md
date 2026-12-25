# Biblioteca técnica SYS

Biblioteca incremental de arquitectura, reglas funcionales y contratos de integración que no se deducen directamente del código.

Consultar primero [README.md](../README.md) y [AGENTS.md](../AGENTS.md).

## Transversalidad definida para la Suite SCaD

Criterios aprobados por el responsable de SCaD el 25-12-2026. Se aplican a las nuevas APPs y a las existentes conforme se intervengan; no implican por sí mismos una orden de modificación o publicación masiva.

| Elemento | Clasificación | Referencia o alcance |
|---|---|---|
| Asistente IA | Módulo transversal | Motor común SYS y biblioteca de conocimiento por APP |
| Google Drive | Servicio transversal de integración | Conexión y gestión de archivos según el contexto de la APP |
| Google Calendar | Servicio transversal de integración | Conexión e integración de calendarios según el contexto de la APP |
| Monitor TVD | Componente transversal de integración | Implementaciones de GESTIÓN y NEWS como referencias de normalización |

### Asistente IA

- Mantener un motor común administrado desde SYS, con bibliotecas de conocimiento por APP y acceso según identidad, contexto y permisos.
- Integrar la ayuda de uso en las APPs mediante los mecanismos comunes; la administración de la biblioteca corresponde al módulo central.
- Recuperar y contrastar los códigos, esquemas CMS y contratos existentes antes de intervenir. La biblioteca técnica de desarrollo en GitHub no equivale a la biblioteca de ayuda al usuario.

### Google Drive y Google Calendar

- Tratar estas conexiones como servicios comunes de integración, no como módulos funcionales propios de cada APP.
- Reutilizar las conexiones, autenticación, autorización y contratos oficiales existentes cuando sean aplicables. Cada APP conserva su lógica de negocio, selecciones de carpetas o calendarios y uso funcional correspondiente.
- Distinguir el servicio compartido de sus adaptadores específicos por APP. Documentar las fuentes vigentes y el alcance de cada conexión sin almacenar credenciales ni datos de usuarios.

### Monitor TVD

- TVD es la plataforma central de administración de canales, contenidos, programación, suscripciones y asignaciones. El monitor es su componente de visualización e integración en las APPs, no una plataforma de TV independiente.
- GESTIÓN y NEWS son las implementaciones de referencia aprobadas para normalizar la integración. Contrastar sus códigos actuales y distinguir lo común de la configuración específica de cada APP antes de incorporar una referencia técnica canónica.
- Eliminar gradualmente las interfaces y la lógica particulares de administración o programación de contenidos televisivos en las APPs que conservan el modelo anterior. Retirar la reserva y uso legado de CH00, sin recrear esa reserva en las nuevas APPs.
- La asignación de canales a las EO de cualquier APP se rige por el modelo centralizado de TVD: gestión, contratación, suscripciones y capacidades. Si una suscripción de APP incluye derechos de canales, se aplican conforme a ese modelo, sin crear una administración o asignación paralela en la APP.
- Adoptar el estándar en nuevas APPs y actualizar las anteriores conforme se intervengan. Verificar dependencias y contenidos del modelo legado antes de retirarlo. No se ordena un retiro inmediato de CH00 en producción ni una migración masiva.

**Estado:** transversalidad y criterios definidos. Se incorporaron las bases técnicas del Asistente IA y de Drive/Calendar desde el editor Wix. Monitor TVD queda pendiente de recuperar y contrastar. No se ha validado una implementación en producción ni cambiado código operativo.

**Otros candidatos:** MNS, Bitácora y Programación no se declaran formalmente transversales hasta confirmar su alcance. Esto no altera los componentes ya existentes ni impide su uso actual.

## Estado de la biblioteca

### Identidad, autenticación y contexto (AUT + CTX)

El 25-12-2026 se incorporaron o contrastaron 12 archivos suministrados directamente desde Wix, incluidos el backend SYS, contexto USR/EO, emisión y verificación de tokens, página de autenticación y ambos HTML, perfil, punto de entrada HTTP y dependencias comerciales. Ver rutas, versiones y responsabilidades en el [README principal](../README.md#autenticación-y-contexto-página-wix).

Fuente de referencia: copias entregadas por el responsable; publicación independiente y pruebas de operación no verificadas. El archivo HTTP contiene dependencias de múltiples aplicaciones que se recuperarán conforme se intervengan sus respectivos módulos.

Esquemas CMS de identidad y acceso: [cms-aut-ctx.json](cms-aut-ctx.json), obtenidos directamente del sitio Wix SCaD el 25-12-2026. Contiene campos, tipos, relaciones, revisiones y permisos de `SCaD_USR`, `SCaD_EO`, `SCaD_CodigosAcceso` y `MNS_Apps` (90 campos incluidos los de sistema). No contiene registros reales ni credenciales.

Pendiente: `SCaD_AuthBridge`, referenciada en `scadUsr.web.js`, no se localizó en el catálogo completo de colecciones del sitio. Confirmar su situación antes de intervenir ese flujo. También queda pendiente la vigencia de otros archivos.

### Administración central y ADM-EO

El 25-12-2026 se incorporaron cinco fuentes recuperadas del editor de Wix: Velo de `SYS_Panel` v0.7.7, TopBar v0.5.1, accesos del panel v1.4.9, Gestión EO v0.5.3 y `public/sysAccesoPanel.js` v0.1.0. Consultar [Panel de administración central SYS](../README.md#panel-de-administración-central-sys). Las dos interfaces compartidas ADM-EO fueron contrastadas con el editor de Wix (`LOT_Panel`): Gestión de acceso v0.1.10 idéntica a GitHub y Gestión de usuarios v0.4.10 idéntica salvo salto de línea final. `NEX_Panel` conserva versiones previas (v0.1.8 y v0.4.9 respectivamente). No se modificaron los HTML; la sincronización de APPs se realizará solamente cuando corresponda intervenirlas. No se ha comprobado publicación ni ejecutado pruebas funcionales. Capacitación y configuración TVD se completarán por bloques. Asistente IA se documenta en el bloque siguiente.

### Asistente IA: biblioteca técnica

El 25-12-2026 se recuperaron seis fuentes centrales del editor Wix (núcleo, almacenamiento, contexto, motor, administración y HTML institucional). Versiones y rutas en el [README principal](../README.md#asistente-ia-sys).

- Contratos: biblioteca por `appKey`; sólo unidades `PUBLISHED`, con acceso `PUBLIC`, `AUTHENTICATED` o `ROLE` según contexto validado por backend. Ciclo editorial `DRAFT → REVIEW → PUBLISHED → RETIRED`; edición y transiciones controladas en administración institucional.
- El motor existente recupera unidades autorizadas, controla consumo y registra consultas no resueltas cuando corresponde. El adaptador y el endpoint recuperados son específicos de GESTIÓN; no se declara que todas las APPs tengan acceso habilitado. La incorporación de nuevas APPs debe verificar su adaptador y UI sin duplicar el motor.
- [cms-asistente-ia.json](cms-asistente-ia.json): seis esquemas consultados directamente en Wix (`SCaD_IA_Config`, `SCaD_IA_Conocimiento`, `SCaD_IA_Conversaciones`, `SCaD_IA_Mensajes`, `SCaD_IA_Atencion`, `SCaD_IA_Consumo`), 84 campos incluyendo campos de sistema. No se consultaron registros de esas colecciones.
- Pendiente: confirmar versiones publicadas, configuración operativa por APP, integraciones cliente y adaptadores específicos. No se realizaron pruebas del motor ni consultas al proveedor; no se modificó configuración, conocimiento ni código operativo.

### Servicios Google Drive y Calendar: biblioteca técnica

El 25-12-2026 se recuperaron seis archivos del editor Wix, tres por servicio, y tres esquemas CMS (39 campos incluyendo campos de sistema): [cms-google.json](cms-google.json). Versiones, responsabilidades y dependencias en el [README principal](../README.md#servicios-google-drive-y-google-calendar-sys).

- Drive centraliza conexiones por EO; Calendar utiliza conexiones por APP + EO + USR. Preservar estos contextos y las verificaciones de identidad/permisos. Separar credenciales OAuth, almacenamiento de conexiones y lógica de negocio de la APP.
- Las colecciones `SCaD_GoogleConexiones`, `SCaD_GCalConexiones` y `SCaD_GCalOAuthEstados` están restringidas a administración según el esquema consultado. No se accedió a registros, tokens, verificadores, archivos ni eventos.
- El archivo `sysGoogleCalendarCore.js` está identificado en Wix pero contiene código de Programación; queda pendiente de aclaración y no se usará como referencia del servicio. La transversalidad de Programación no se decide mediante esta recuperación.
- Pendiente: contrastar publicación, adaptadores de APP, configuración de proyectos OAuth y tareas de sincronización que correspondan, sólo cuando se requiera intervenir. No se ejecutaron pruebas funcionales, conexiones o desconexiones, ni se modificó Wix.

No se declara vigente ningún código por su sola presencia en GitHub.

Incorporar documentación conforme se auditen o intervengan componentes. Conservar las rutas existentes de código (`backend/`, `html/`, `tests/`, `tvd/`) hasta que se justifique un cambio. No duplicar código ni documentación.
