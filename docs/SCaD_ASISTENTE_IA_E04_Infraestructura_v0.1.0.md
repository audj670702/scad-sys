# SCaD · Asistente IA — Etapa 04, avance v0.1.0
Fecha: 23 de diciembre de 2026. Estado: infraestructura CMS creada y verificada; backend fuente preparado, pendiente instalación y prueba Velo. No se publicó.

## Wix — SCaD (sitio publicado existente)
Se crearon seis colecciones NATIVE nuevas, aisladas; para todas read/insert/update/remove = ADMIN; dataPermissions reporta CMS_EDITOR. Se verificó su esquema mediante GET posterior y conteo de registros:
| Colección | Campos propios | Registros |
|---|---:|---:|
| SCaD_IA_Config | 10 | 1 |
| SCaD_IA_Conocimiento | 13 | 0 |
| SCaD_IA_Conversaciones | 7 | 0 |
| SCaD_IA_Mensajes | 8 | 0 |
| SCaD_IA_Atencion | 12 | 0 |
| SCaD_IA_Consumo | 10 | 0 |

MNS_Apps revisión 11 y MNS_Roles revisión 9 verificadas sin modificar. El catálogo identifica GESTION con appKey existente; se insertó únicamente configuración GESTIÓN, enabled=false, historyEnabled=false. Lectura posterior confirmó persistencia y estado deshabilitado. Los límites y retención quedan sin valores hasta su definición; el backend falla cerrado si faltan o son inválidos. No hay datos de usuarios ni biblioteca publicada. Las colecciones existen en el sitio, pero no se añadió interfaz pública ni endpoint.
Prioridad: GESTIÓN, TVD, CPC, GYM y otras. El catálogo presenta dos filas GYM, una sin appKey; resolver antes de integrarla.

## Código
Rama privada asistente-ia/e04-infraestructura del repositorio audj670702/scad-sys. main no se modificó.
- backend/scadIaCore.js v0.1.0: reglas puras para contexto confiable, aislamiento APP, niveles PUBLIC / AUTHENTICATED / ROLE, solo PUBLISHED, historial propio y no vencido, validación de configuración y registros de deficiencia.
- backend/scadIaStore.js v0.1.0: adapter Velo privado, consulta del catálogo y configuración, candidatos publicados, creación de conversación, lectura y escritura de mensajes, registro de deficiencia. Sin webMethod ni HTTP endpoint.
- tests/asistente-ia/core.test.mjs: 17 aserciones ejecutadas satisfactoriamente en Node; syntax check del adapter. No equivale a pruebas de integración Wix.
- SYS GitHub sys.web.js v0.11.19: usa nombres GESTION/NEXUS para verificación firmada o sesión Wix; appKey de catálogo es identificador distinto. El adapter de identidad deberá resolver el nombre de APP a registro único server-side. No fiarse de parámetros memberId, rol o aplicación del cliente. No utilizar MNS_Administradores como autorización única. No cambiar código existente. Versión editor y publicación aún por verificar.

## Pendientes para cierre E04
1. Instalar ambos módulos privados en backend Wix sin publicar ni cambiar páginas; probar compilación y acceso al almacenamiento desde Velo. El editor abrió MRD_Panel en estado Guardando, publicación deshabilitada, tras dificultades de conexión; no se intervino para evitar interferir con otra edición.
2. Construir adapter de autenticación y autorización SYS verificada, configuración institucional y pruebas en contexto Wix (usuario anónimo, miembro sin permiso, miembro de otra APP, otro usuario, administrador institucional). El contexto confiable no está todavía implementado a nivel de entrada pública; no exponer funciones privadas directamente.
3. Definir política de retención real, purga física de registros, redacción de datos personales; temporalidad anónima sin historial persistente. Los casos deben minimizar información. Paginación completa e índices requeridos antes de operación; candidatos limitados a 100 en esta versión.
4. Medición de tokens, reserva concurrente, control de límites y presupuesto integrado al motor E06; no está implementado control de gasto, solo esquema y validación de configuración. Atención, consentimiento y canalización se implementarán en E08. No se hicieron llamadas a proveedores IA.
5. Verificar persistencia, aislamiento adversarial y funcionamiento SYS tras integrar en entorno no publicado. No dar etapa 04 por cerrada solo por creación de CMS.

Rollback: no se modificó ningún archivo existente ni colección previa. Mantener configuración deshabilitada. No borrar colecciones sin autorización; se puede retirar el código nuevo de la rama antes de integrarlo. No se publicó ni conectó Wix a GitHub.
