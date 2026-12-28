# Biblioteca técnica SYS

Biblioteca incremental de arquitectura, reglas funcionales y contratos de integración que no se deducen directamente del código.

Consultar primero [README.md](../README.md) y [AGENTS.md](../AGENTS.md).

## Transversalidad definida para la Suite SCaD

Criterios aprobados por el responsable de SCaD desde el 25-12-2026; Instalación PWA incorporada el 28-12-2026. Se aplican a las nuevas APPs y a las existentes conforme se intervengan; no implican por sí mismos una orden de modificación o publicación masiva.

| Elemento | Clasificación | Referencia o alcance |
|---|---|---|
| Asistente IA | Módulo transversal | Motor común SYS y biblioteca de conocimiento por APP |
| Google Drive | Servicio transversal de integración | Conexión y gestión de archivos según el contexto de la APP |
| Google Calendar | Servicio transversal de integración | Conexión e integración de calendarios según el contexto de la APP |
| Monitor TVD | Componente transversal de integración | Implementaciones de GESTIÓN y NEWS como referencias de normalización |
| Instalación PWA | Componente transversal de interfaz y navegador | [Código, diseño y tutorial común](#instalación-pwa--componente-transversal) |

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
- GESTIÓN y NEWS son las implementaciones de referencia aprobadas para normalizar la integración. Consultar la [referencia técnica del Monitor TVD](#monitor-tvd-referencia-técnica) para distinguir el componente común de la configuración particular de cada APP.
- Eliminar gradualmente las interfaces y la lógica particulares de administración o programación de contenidos televisivos en las APPs que conservan el modelo anterior. Retirar la reserva y uso legado de CH00, sin recrear esa reserva en las nuevas APPs.
- La asignación de canales a las EO de cualquier APP se rige por el modelo centralizado de TVD: gestión, contratación, suscripciones y capacidades. Si una suscripción de APP incluye derechos de canales, se aplican conforme a ese modelo, sin crear una administración o asignación paralela en la APP.
- Adoptar el estándar en nuevas APPs y actualizar las anteriores conforme se intervengan. Verificar dependencias y contenidos del modelo legado antes de retirarlo. No se ordena un retiro inmediato de CH00 en producción ni una migración masiva.

**Estado:** transversalidad y criterios definidos. Se incorporaron las bases técnicas del Asistente IA y de Drive/Calendar desde el editor Wix. Monitor TVD cuenta con una referencia técnica contrastada en NEWS y TVD; la referencia GESTIÓN queda pendiente de localizar. Instalación PWA cuenta con un componente común registrado y pendiente de adopción operativa. No se ha validado una implementación en producción ni cambiado código operativo.

### Instalación PWA · componente transversal

**Aprobado el 28-12-2026.** Una sola función común de instalación y referencia de estado para la Suite SCaD. Se adopta desde TVD (APP en revisión) y en las nuevas APPs; las demás se incorporan progresivamente cuando se intervengan. No se ordena una migración masiva, modificación de otras APPs ni publicación automática.

**Fuente canónica SYS v0.1.0:** [control y comportamiento](../pwa/instalacion/install.js), [estilo del componente](../pwa/instalacion/install.css) y [pruebas](../tests/pwa-instalacion.test.mjs). La APP aporta su identidad y el lugar de montaje, conserva su propio manifiesto, iconos, URL de inicio, scope, service worker y contexto (APP/EO/HUB según corresponda). No duplicar la función, estilos, carpetas de tutoriales ni contenido multimedia por APP.

#### Elemento y diseño

- Usar un botón semántico de acción «Instalar app», con icono de descarga, texto visible y área táctil mínima de 44 px. Presentarlo en la cabecera o menú de identidad de la APP, con estilo compacto, sin píldoras, animaciones ni protagonismo excesivo. El color se adapta al tema de la APP mediante variables CSS del componente; conservar contraste y foco visible.
- Tras confirmación de instalación, sustituir el botón por una referencia no interactiva: icono de verificación y texto «App instalada». No mostrar el botón instalable en modo standalone ni marcar una instalación al abrir o cerrar un tutorial, pulsar Instalar o aceptar un prompt sin confirmación. La referencia local se conserva por identidad de manifiesto y contexto, y se revalida cuando el navegador vuelve a ofrecer instalación. El navegador no expone un inventario completo de instalaciones/desinstalaciones; no presentar la marca local como certificación del estado del dispositivo.
- Antes de que el navegador habilite la instalación nativa, y durante su ejecución, atenuar e inhabilitar el control; no simular que una acción no disponible es operativa.

#### Ejecución normalizada

- **Android / navegadores compatibles:** capturar `beforeinstallprompt` tempranamente, antes de iniciar la APP; impedir la presentación automática y conservar el evento. Debe existir un manifiesto válido, identidad y URL de inicio definitivas, HTTPS y condiciones de instalabilidad del navegador. Al toque directo del botón, invocar `prompt()` sin modal explicativo intermedio, sin esperas previas y sin instrucciones manuales. El usuario confirma en el diálogo nativo. Gestionar cancelación, rechazo y consumo del evento sin marcar instalada; esperar una nueva oportunidad si no hay prompt. Registrar `appinstalled` o ejecución independiente comprobada (`display-mode: standalone` / `navigator.standalone`) como evidencia de instalación. No prometer instalación silenciosa ni apertura de prompt cuando el navegador no lo permite.
- **iPhone / iPad:** detectar iOS/iPadOS y abrir directamente el tutorial de instalación en un diálogo con reproductor de video, controles nativos, reproducción en línea y cierre. Safari no permite ejecutar el diálogo de instalación nativo de Android; el usuario completa la instalación según el tutorial. No pedir registro, ni marcar instalada al mostrar el video.
- **Otros entornos:** aplicar ejecución nativa si el navegador ofrece el evento; si no, presentar el control inhabilitado. Evitar instrucciones genéricas de Android.

#### Integración y recurso común

- Cargar el script clásico común en `<head>` sin `defer` ni `async`, para capturar los eventos antes del código principal. Incorporar la hoja de estilo desde el mismo origen público compartido de recursos. Montar una sola vez tras disponer de la interfaz con `SCAD_PWA_INSTALL.mount({ target, app, context, name })`; `target` es el contenedor, `app` identifica la APP, `context` identifica su ámbito de instalación estable y `name` es el nombre visible. No compartir una marca local entre identidades de instalación distintas. El manifiesto es propio de la APP; si cambia su identidad instalable, iniciar un nuevo documento y no reutilizar el prompt anterior.
- El directorio común de código es [`pwa/instalacion/`](../pwa/instalacion/). La publicación de sus recursos cliente deberá hacerse desde una única ubicación pública HTTPS de recursos compartidos, sin exponer otros archivos internos SYS. Todas las APPs adoptadas referenciarán la misma versión publicada de JS/CSS, sin copias locales; controlar compatibilidad y actualización de caché. **La ubicación de publicación aún no está configurada ni autorizada en esta etapa de biblioteca.**
- Tutorial inicial: [archivo existente en GESTIÓN](https://github.com/audj670702/gestion/blob/main/assets/tutorial-instalar-app.mp4), recuperado como referencia (blob `285613b4f61fe9886164952ba7f2a1928b6bdeeb`). Su URL compartida inicial es [gestion.scad.mx/assets/tutorial-instalar-app.mp4](https://gestion.scad.mx/assets/tutorial-instalar-app.mp4), referenciada por el componente; no duplicar el MP4 en TVD u otras APPs. El archivo, 13.18 MB, consta en el repositorio de GESTIÓN; no se ha contrastado su reproducción en el dominio. Conservar esa ruta mientras las APPs previas dependan de ella. Cuando se habilite el alojamiento común definitivo, validar el contenido/reproducción del tutorial y trasladarlo una sola vez, actualizando el recurso central sin romper enlaces anteriores.
- Referencias existentes: [GESTIÓN captura temprana](https://github.com/audj670702/gestion/blob/main/index.html), [ejecución y tutorial](https://github.com/audj670702/gestion/blob/main/js/app.js) y [TVD instalación previa](https://github.com/audj670702/tvd/blob/main/js/install.js). No trasladar literalmente sus fallbacks manuales a la norma común.

**Estado:** componente y estilo registrados en biblioteca SYS; pruebas automatizadas de captura temprana, prompt directo, ausencia de instrucciones, confirmación de instalación, persistencia por contexto, cancelación/rechazo y tutorial iOS aprobadas (6 pruebas simuladas). No se ha publicado el recurso común, ni integrado en TVD u otras APPs. Pendiente: validar instalación real en Android, tutorial real en Safari/iPhone y estabilidad de identidad HUB/EO, incluidas las respuestas del manifiesto y del service worker, antes de publicar TVD. No afirmar instalación real por las simulaciones.

**Otros candidatos:** MNS, Bitácora y Programación no se declaran formalmente transversales hasta confirmar su alcance. Esto no altera los componentes ya existentes ni impide su uso actual.

## Bibliotecas por aplicación

- **GESTIÓN:** [fuentes privadas Wix y esquemas CMS](https://github.com/audj670702/scad-gestion), [PWA y documentación cliente](https://github.com/audj670702/gestion). Revisar las instrucciones de ambos repositorios según el alcance; mantener las fuentes compartidas en SYS.

- **MRD / NEWS:** [referencia técnica del Panel MRD](https://github.com/audj670702/news/blob/main/docs/mrd-panel.md), asociada a [la PWA NEWS](https://github.com/audj670702/news). Las fuentes Wix se conservan en respaldos privados autorizados; verificar la versión operativa antes de intervenir.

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

### Monitor TVD: referencia técnica

Contraste de las fuentes de NEWS y TVD en GitHub el 25-12-2026. No se replica el motor de TVD en SYS.

**Integración oficial observada:** NEWS v0.2.19 (versión visible del HTML en GitHub) incrusta el monitor de la plataforma con un iframe adaptable:

```text
https://tvd.scad.mx/?monitor=1&embed=1&canal=CH05
```

- `monitor=1` abre la interfaz de monitor; `embed=1` activa la presentación embebida; `canal` selecciona inicialmente un canal disponible en el catálogo de TVD. CH05 es el ejemplo particular de NEWS, no una asignación fija universal ni prueba de contratación.
- El iframe de NEWS permite autoplay, fullscreen, encrypted-media y picture-in-picture; ofrece enlace alternativo al monitor de TVD sin `embed=1`. La aplicación anfitriona sólo resuelve su ubicación y presentación; no reproduce lógica de canales, programación ni reproducción.
- Las superposiciones, el selector de canales, programación y otras capacidades existentes pertenecen al monitor central y se rigen por TVD. No copiar el reproductor, su motor ni los CMS de TVD a cada APP. El parámetro de canal no otorga derechos: la asignación y capacidades de la EO se rigen por el modelo comercial y administrativo central.
- Al incorporar una APP, verificar el contexto y canal que correspondan conforme al modelo TVD, su presentación responsive y el funcionamiento del monitor. En APPs legadas, inventariar y retirar gradualmente las interfaces y lógica locales de programación televisiva, así como su reserva de CH00, sin eliminar contenido ni interrumpir operación antes de validar la sustitución. No confundir programación funcional propia de una APP con programación de televisión.

**Fuentes consultadas (commits de referencia):**

| Fuente | Responsabilidad |
|---|---|
| [NEWS · index.html](https://github.com/audj670702/news/blob/35fc6ef39a03edeaad8df9f3538d7dc3a6455b2d/index.html#L36-L39), [css/app.css](https://github.com/audj670702/news/blob/35fc6ef39a03edeaad8df9f3538d7dc3a6455b2d/css/app.css) | Integración y presentación del iframe |
| [TVD · js/app.js](https://github.com/audj670702/tvd/blob/63d4b70eb0c0f2871f1fe013dba4a89863c43102/js/app.js) | Parámetros de integración, contexto y selección inicial |
| [TVD · js/monitor.js](https://github.com/audj670702/tvd/blob/63d4b70eb0c0f2871f1fe013dba4a89863c43102/js/monitor.js) | Motor central de visualización, selección y reproducción |
| [TVD · contrato público](https://github.com/audj670702/tvd/blob/63d4b70eb0c0f2871f1fe013dba4a89863c43102/docs/contrato-publico.md), [superposiciones](https://github.com/audj670702/tvd/blob/63d4b70eb0c0f2871f1fe013dba4a89863c43102/docs/superposiciones.md) | Contratos propios de la plataforma TVD |

**Pendientes de contraste:** GESTIÓN sigue siendo referencia aprobada por el responsable, pero no se identificó el monitor en los archivos principales de [su PWA](https://github.com/audj670702/gestion/tree/5f086116480f5ca2b7e2138ccc00544e5fd62a71) ni en la vista inicial del editor Wix de `GES_Panel` (HTML v0.10.6, acceso sin validar). Localizar la interfaz concreta antes de documentar su implementación. El motor central de TVD aún conserva un fallback CH00 antes de CH01 cuando no hay preferencia de usuario y existe CH00 en el catálogo; no se considera eliminado por esta norma. Revisarlo en el módulo TVD cuando corresponda. No se cambió código, CMS, asignaciones ni publicación; no se ejecutaron pruebas funcionales.

No se declara vigente ningún código por su sola presencia en GitHub.

Incorporar documentación conforme se auditen o intervengan componentes. Conservar las rutas existentes de código (`backend/`, `html/`, `tests/`, `tvd/`) hasta que se justifique un cambio. No duplicar código ni documentación.
