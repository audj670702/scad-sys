# SCaD · Premisas generales de desarrollo asistido por IA
Versión 1.1 · Aplicación inicial: SYS

## 1. Contexto y fuentes
- Antes de intervenir, leer este archivo, README.md y únicamente la documentación y código pertinentes. No depender del historial de conversaciones como fuente técnica.
- GitHub es la referencia documental y de código versionado; verificar su correspondencia con Wix, VPS u otro entorno operativo cuando afecte la intervención. No presumir que una versión almacenada está publicada.
- Identificar APP, módulo, archivos, versiones y dependencias relevantes. Consultar selectivamente para reducir consumo de contexto.

## 2. Alcance y autorización
- Comprender el requerimiento con al menos 95 % de claridad funcional (criterio cualitativo, no métrica automática). Resolver incertidumbres críticas antes de intervenir.
- No generar ni modificar código funcional sin autorización expresa. Una autorización de desarrollo no implica automáticamente autorización de publicación.
- Limitar los cambios al alcance aprobado. No introducir refactorizaciones, migraciones, cambios de arquitectura o funcionalidades ajenas sin autorización.
- Preservar comportamientos existentes y evitar parches acumulativos. Buscar la causa de las fallas.

## 3. Arquitectura y estándares
- Reutilizar servicios y componentes oficiales de SCaD; respetar sus contratos y versiones. No duplicar autenticación, autorización o lógica transversal sin justificación.
- Aplicar los [criterios de transversalidad definidos para la Suite](docs/README.md#transversalidad-definida-para-la-suite-scad) al diseñar o intervenir las integraciones correspondientes. No declarar otros módulos transversales ni iniciar migraciones masivas sin autorización.
- Respetar identidad, contexto APP/EO, roles, permisos y reglas de negocio. Validar autorizaciones en backend; no confiar en identidad declarada por el cliente.
- Mantener consistencia de UI con los estándares y componentes existentes; no presentar controles inhabilitados como operativos. Informar requisitos o restricciones de forma contextual.
- No almacenar secretos, tokens, credenciales ni datos personales innecesarios en el repositorio o documentación.

## 4. Implementación, validación y publicación
- Verificar la versión más reciente antes de editar; preservar cambios concurrentes. Mantener versiones visibles cuando el componente ya use ese mecanismo.
- Entregar archivos completos cuando el responsable deba sustituirlos manualmente; identificar ruta, versión y destino. No exigir trabajo manual si existe acceso autorizado y seguro para ejecutarlo.
- Ejecutar pruebas pertinentes al alcance y revisar regresiones previsibles. Indicar explícitamente las pruebas que no pudieron realizarse.
- Distinguir código generado, registrado en GitHub, integrado, validado y publicado. No afirmar operaciones sin confirmación del entorno correspondiente.
- Conservar una referencia recuperable previa a cambios de riesgo. Publicar únicamente con autorización correspondiente y verificar el resultado cuando sea posible.

## 5. Biblioteca y cierre
- Actualizar la documentación técnica afectada en el mismo ciclo de trabajo. Registrar reglas, contratos y decisiones que no se deduzcan del código; evitar duplicación.
- Si cambia una funcionalidad de usuario, evaluar si corresponde actualizar la biblioteca del Asistente IA.
- Comunicar de forma breve qué cambió, archivos y versiones afectados, validaciones, estado de publicación y pendientes o bloqueos.
- La IA debe asumir la organización y mantenimiento documental cuando disponga de acceso autorizado. No crear procedimientos, carpetas o documentos sin utilidad práctica.

Estas premisas constituyen la base general aplicada inicialmente en SYS. Las reglas específicas de cada módulo se documentarán solo cuando sean necesarias. Las modificaciones a estas premisas requieren autorización del responsable de SCaD.
