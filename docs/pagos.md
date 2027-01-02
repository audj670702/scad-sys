# SYS · Servicio transversal de pagos de EO
Fecha: 30-12-2026. **Infraestructura Stripe registrada; piloto de vinculación publicado en Wix, solo sandbox.** Piloto APP VEN, EO021, sin cobros reales.
## Premisas
- SCaD presta infraestructura SaaS, no concentra ni redistribuye importe de ventas. Cada EO es titular de su relación con el proveedor y de los cobros propios.
- Registro y autorización SYS; ADM Principal autoriza vinculación y modalidades. Contexto APP + EO SYS, no se utiliza código/sesión declarada como permiso. Compartir una cuenta entre APPs/EOs exigiría autorización expresa y una política dedicada.
- Cuenta Stripe **SCaD PAGOS** (México), nombre público SCaD PAGOS, sitio institucional https://www.scad.mx y descriptor SCAD PAGOS, independientes de la cuenta SCaD vinculada a Wix. Cuenta activa, Payments y preferencias Connect confirmadas el 30-12; cobros directos, onboarding alojado por Stripe, Dashboard completo de comerciantes, modelo de responsabilidades Stripe. Revisión de perfil y claves de producción pendientes; no se verificó un cobro. Sandbox independiente disponible; credencial TEST registrada en Wix. No almacenar claves en GitHub, chats o frontend.
- El módulo comercial SYS/Wix Pricing Plans para suscripciones SCaD no se altera.
## Modalidades
1. Stripe Connect: conectar y verificar elegibilidad; cobros directos (sin application fee inicial); Stripe aloja incorporación y checkout. No prometer reutilización de cualquier cuenta existente: depende de elegibilidad de Stripe.
2. Mercado Pago: autorización OAuth por comercio; pendiente cuenta integradora y confirmación del modelo comercial, sin split/comisión SCaD inicial.
3. Transferencia bancaria directa: instrucciones y validación autorizada por la EO; ningún comprobante por sí mismo acredita pago. Efectivo: confirmación de recepción por ADM autorizado.
## Contrato
SYS valida identidad, APP/EO, proveedor y estado; persistencia privada por APP/EO/proveedor/entorno. Ingresos y estados de pago separados de pedido/entrega. Cada APP aporta referencia de operación, importe inmutable calculado en servidor y reglas de cumplimiento. El backend genera cada sesión de cobro; verificar firma de webhook sobre cuerpo original y consultar proveedor, importe, moneda, cuenta, referencia e idempotencia; nunca confirmar por retorno de navegador. No almacenar tarjetas. Las notificaciones deben ser reintentables y conciliables. Incorporar reembolsos y control de doble pago antes de producción.
## Entregas
- Fase 1: [piloto de vinculación Stripe sandbox](pagos-piloto.md) publicado y validado hasta incorporación y retorno al Panel EO021 por ADM Principal. Clave TEST en Wix Secrets Manager; verificación de identidad simulada mediante función oficial de Stripe, confirmada por el titular. SYS reporta cuenta de prueba verificada y Stripe muestra pagos con tarjeta y transferencias activos en sandbox. Fase 1 concluida; no habilitar medios en checkout sin aprobación.
- Fase 2: preparación de pedidos/reservas de inventario, expiración, concurrencia, importes y pago único por operación; motor de Checkout de prueba, webhooks firmados, conciliación, persistencia y venta después de validación.
- Fase 3: métodos manuales y Mercado Pago; reembolsos; pruebas integrales (EO distinta, solicitante, precio alterado, evento duplicado/fuera de orden, fallos de red). Habilitación real solo previa autorización y validación.
- Adopción progresiva por APP, sin cambios masivos.
## Documentación oficial
- [Stripe Connect SaaS](https://docs.stripe.com/connect/saas)
- [Accounts v2 responsabilidades](https://docs.stripe.com/connect/accounts-v2/connected-account-configuration)
- [Stripe Checkout directo](https://docs.stripe.com/connect/direct-charges)
- [Mercado Pago OAuth](https://www.mercadopago.com.mx/developers/es/docs/security/oauth/creation)

## Vinculación real por EO · v0.1.1/v0.1.2 (desarrollo, no publicado)
- VENTAS adopta onboarding LIVE separado del piloto TEST; `SCAD_STRIPE_LIVE_SECRET` es la credencial exclusiva de SCaD PAGOS en Wix Secrets Manager. No utilizar la cuenta SCaD vinculada a Wix ni sustituir el secreto TEST. Secretos y `livemode` validados simétricamente; no fallback entre entornos. ADM Principal inicia expresamente la vinculación desde el panel. No hay migración del sandbox (mismo hash original para TEST), ni cambio de colección.
- Se conserva aislamiento por APP, EO, proveedor y entorno; idempotencia, referencia opaca verificada en el proveedor para LIVE, control de alta ambigua y enlace alojado exclusivamente en hosts Stripe. Se consulta estado directamente al proveedor tras el retorno; tarjeta, depósito, requisitos pendientes y modelo de responsabilidades. La EO completa y acepta condiciones en Stripe; no se introducen documentos ni datos bancarios en SCaD. Renovar un enlace vencido desde el panel (misma cuenta), sin alta automática por retorno. Cuando el estado es verificado, gestión de datos en su propio Dashboard Stripe y actualización de estado desde VENTAS. México, Dashboard completo, cobros directos, sin cuota inicial de plataforma. El sistema no crea sesión de cobro ni transacción; `pagosHabilitados=false` siempre.
- Fuentes: sysPagosCore v0.1.1, sysPagosStripe v0.1.2 y sysPagosConexiones.web v0.1.1. 17 pruebas SYS (11 previas + 6 nuevas) y 97 VENTAS (90 previas + 7 nuevas). Validación simulada; falta cotejar Wix, verificar elegibilidad y credencial real de la plataforma, integrar, probar y publicar. No se crea ninguna cuenta de EO en producción durante desarrollo. Rama `stripe-vinculacion-eo-v0.1.15`.
