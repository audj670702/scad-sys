# SYS Pagos v0.1.0 · piloto Stripe
Rama de desarrollo; **no integrado en Wix ni publicado**.
- Núcleo SYS: sysPagosCore.js, sysPagosStripe.js, sysPagosConexiones.web.js. Solo APP VEN, EO activa y ADM Principal validado por SYS. Persistencia por APP/EO/proveedor/entorno; idempotencia provider y reserva local antes de crear cuenta; alta ambigua antigua exige revisión. El panel nunca elige IDs de cuenta.
- Stripe Accounts v2, versión API 2026-12-16.endive: Merchant con Dashboard completo, responsabilidades de comisión y pérdidas a Stripe. Onboarding alojado, retorna a /panel-ventas de EO. Retorno no acredita pagos habilitados; consulta capacidad de tarjetas y depósitos. Compatibilidad con cuentas existentes y disponibilidad de v2 deben comprobarse en sandbox.
- Bloqueo de producción por prefijo de clave y livemode. Todos los resultados indican pagosHabilitados=false. No endpoint de cobro, webhook o transferencias en este avance. No se crean clientes ni cuentas reales.
- CMS: docs/cms-pagos.json (esquema creado y cotejado en Wix SCaD el 30-12-2026, permisos ADMIN); [documentación oficial](https://docs.stripe.com/api/v2/core/accounts/create), [Account Links](https://docs.stripe.com/api/v2/core/account-links/create).
- Wix Secrets Manager: crear SCAD_STRIPE_TEST_SECRET desde el entorno de prueba SCaD PAGOS (sk_test o clave restringida rk_test con permisos requeridos). El titular debe introducirla directamente en Wix, nunca en chat ni en GitHub. No utilizar claves actuales de la cuenta Wix ni claves live.
- Pruebas locales: node --test tests/pagos.test.mjs; 10 pruebas con proveedor y CMS simulados. No prueba Stripe real ni instalación Wix. Tres archivos backend comprobados con node --check.
- Siguiente: instalación autorizada en Wix, secreto de prueba; conexión real EO021 en sandbox y prueba de casos; comprobación de flujo VENTAS y luego checkout test con inventario/reembolsos/conciliación.

- 30-12-2026: cotejo del editor Wix reveló `backend/sysPagos.web.js` preexistente, motor económico CPC. Se conserva intacto; métodos de vinculación de proveedores en `backend/sysPagosConexiones.web.js` para evitar colisión.
