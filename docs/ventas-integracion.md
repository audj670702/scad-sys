# Integración SYS · SCaD VENTAS (VEN) v0.1.0

Fecha: 2026-12-29. Estado: cambios guardados en borrador Wix, sin publicación.

- APP: VEN, MULTIEMPRESA, origen https://ventas.scad.mx; registro en MNS_Apps con activo=true desde el 29/12/2026 para alta ordinaria de EO; todavía sin publicación de VENTAS.
- Emisión y firma de token: nexusAuth v0.1.6 y sysToken.web v0.1.4. SYS AUT+CTX v0.1.13: sólo token #t= y retorno HTTPS restringido a ventas.scad.mx.
- SYS Panel: navegación a /panel-ventas con contexto scadEO.
- API Wix: venTiendas, venCatalogo, venContexto, venPedidos y venCrearPedido; wrappers en http-functions.js, implementación en backend/venHttp.js y biblioteca privada scad-ventas.
- Registro USU, política LIBRE/CONTROLADO, admisión y contexto EO siguen siendo responsabilidad exclusiva de SYS. El perfil comercial VEN_Clientes referencia el USR existente.
- Pendiente: incorporar los componentes normalizados de gestión de acceso y usuarios al Panel VENTAS; asignar una EO piloto y su suscripción/política; verificar login y alta reales sin afectar otras apps; publicar con autorización explícita. 
- Repositorios: https://github.com/audj670702/scad-ventas (privado, código y técnica) y https://github.com/audj670702/ventas (cliente web).
- Verificación: código Velo vigente cotejado contra biblioteca antes del cambio, cambios guardados y releídos en Wix; cinco archivos SYS superan node --check, dominio VEN 8/8 pruebas. No se ha validado todavía funcionamiento extremo a extremo en la plataforma publicada.

No añadir modelos de credenciales, roles ni registro alternativos en VENTAS.
