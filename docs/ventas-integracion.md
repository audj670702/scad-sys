# Integración SYS · SCaD VENTAS (VEN) v0.1.1

Fecha: 2026-12-29. Estado: integración publicada y verificada en Wix y cliente público.

- APP: VEN, MULTIEMPRESA, origen https://ventas.scad.mx; registro en MNS_Apps con activo=true desde el 29/12/2026 para alta ordinaria de EO; VENTAS publicada y disponible en el dominio.
- Emisión y firma de token: nexusAuth v0.1.6 y sysToken.web v0.1.4. SYS AUT+CTX v0.1.13: sólo token #t= y retorno HTTPS restringido a ventas.scad.mx.
- SYS Panel: navegación a /panel-ventas con contexto scadEO.
- API Wix: venTiendas, venCatalogo, venContexto, venPedidos y venCrearPedido; wrappers en http-functions.js, implementación en backend/venHttp.js y biblioteca privada scad-ventas.
- Registro USU, política LIBRE/CONTROLADO, admisión y contexto EO siguen siendo responsabilidad exclusiva de SYS. El perfil comercial VEN_Clientes referencia el USR existente.
- Panel VENTAS v0.1.1 publicado: componentes normalizados SYS acceso v0.1.10/usuarios v0.4.10 con conector público SYS y adaptadores locales HOME. EO021 MR. LEAN MEALS activa, modalidad LIBRE, registro USU obligatorio, catálogo público y solicitudes sin cobro habilitados. No se alteraron los HTML SYS globales. 
- Repositorios: https://github.com/audj670702/scad-ventas (privado, código y técnica) y https://github.com/audj670702/ventas (cliente web).
- Verificación: código Velo vigente cotejado contra biblioteca antes del cambio, cambios guardados y releídos en Wix; cinco archivos SYS superan node --check, dominio VEN 8/8 pruebas. Prueba de producción: endpoint venTiendas, carga de tienda, módulos de acceso/usuarios y retorno, autenticación SYS con usuario existente y consulta de historial; el alta nueva y el pedido real sin cobro requieren prueba con un producto. Cliente v0.1.2 publicado y verificado: carrito sin sesión redirige a SYS, retorna autenticado, abre/cierra y permite consultar historial. Pago electrónico y fidelidad pendientes.

No añadir modelos de credenciales, roles ni registro alternativos en VENTAS.


## VEN v0.1.3 · Publicada y verificada
SYS AUT+CTX v0.1.14: para APP VEN y `eo` en returnUrl, filtra EO pública/localizable y verifica destino con los servicios SYS de registro/admisión y emisión token. No cambia otras APPs. HTTP agrega opciones y POST venFavoritos (conductor venHttp). El acceso Panel es visible según permiso ADM devuelto desde el USR real; el panel sigue validando sesión Wix y EO. Favoritos privados por EO/USR/artículo. Código vigente cotejado en IDE antes del cambio y sincronizado; ver [documentación privada VENTAS](https://github.com/audj670702/scad-ventas/blob/main/docs/sys-integracion.md).
Validación real: cliente v0.1.3 publicado en GitHub Pages, panel v0.1.2 publicado en Wix; acceso invitado a Favoritos pasó por SYS, retornó autenticado al mismo EO021, mostró Panel y abrió panel administrativo EO021. Catálogo vacío: pendiente alta USU nueva y prueba de persistencia de favorito con artículo real, sin cobros.
