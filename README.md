# scad-sys
SYS · Capa común de la plataforma SCaD (uso interno)

Código compartido por las APPs de SCaD que viven en el sitio scad.mx. Cada archivo indica su destino en Wix.

## Módulo comercial (Wix Pricing Plans)

| Archivo | Destino en Wix |
|---|---|
| `backend/sysComercialCore.js` v1.3 | `backend/sysComercialCore.js` |
| `backend/sysComercial.js` v1.0 | `backend/sysComercial.js` |

Normaliza para cualquier APP el modelo comercial que REDES ya usa en producción.

- **Planes vigentes:** órdenes `ACTIVE` del miembro para los planes de la APP. Si tiene varios, cuenta el nivel más alto.
- **Registro de EO por autoservicio:** cuando el miembro tiene un plan vigente y aún no es titular de una EO de la APP. Crea en este orden:
  1. el `SCaD_USR` titular (roles USU y ADM);
  2. la cuenta silenciosa **Asistencia SYS** como `admSys`;
  3. la `SCaD_EO` con `codigoEO` consecutivo, `codigoContexto` `EO###-APP-CORTO`, `accesoPricing: true`, los IDs de plan y los límites mínimos de Panel SYS.
- **Vigencia:**
  - Una EO comercial opera mientras su titular tenga un plan vigente.
  - Pricing se consulta como máximo cada 10 minutos y el resultado se guarda en el `SCaD_USR` del titular (`activoPricing`, `ultimaVerificacionAcceso`), los mismos campos que usa REDES.
  - Una EO sin `accesoPricing` (cortesía) solo opera si la APP declara `NIVEL_CORTESIA`, y lo hace con ese nivel. Sin `NIVEL_CORTESIA`, toda EO de la APP necesita un plan vigente. LOT no admite cortesía.

- **Plan vencido (v1.1):**
  - `eosVencidas(dias)` devuelve las EO comerciales activas cuyo titular no tiene plan vigente y cuya última orden terminó hace `dias` o más. Si Pricing no responde, no se declara vencida ninguna.
  - `desactivarEO(eo)` desactiva la EO (`activo: false`, `fechaBaja`, `motivoBaja: 'PLAN_VENCIDO'`) y todos sus `SCaD_USR`. No borra nada en SYS; cada APP borra antes sus propios datos.
  - Si el titular vuelve a comprar, `registrarEO` reactiva esa misma EO (mismo código) y los usuarios que se desactivaron con ella.

- **Límites por plan (v1.3):** la APP declara en `LIMITES_NIVEL` los campos de Panel SYS de cada nivel (por ejemplo `limiteUsuarios`, `limiteDocumentos`). Se aplican al registrar o reactivar la EO y, si el titular cambia de plan, se actualizan en la siguiente verificación con Pricing.

Cada APP declara su configuración: `APP`, `PLANES` (id y nivel), `NIVELES`, `NIVEL_CORTESIA` (opcional), `LIMITES_NIVEL` y, si hace falta, `LIMITES_EO`.

```js
import { comercial } from 'backend/sysComercial';
const C = comercial(CFG);
await C.vigenciaEO(eo);            // ¿la EO puede operar?
await C.nivelEO(eo);               // 'BASICO' | 'ESTANDAR' | 'PRO' | ''
await C.registrarEO(ident, datos); // autoservicio después de comprar (o reactivación)
await C.eosVencidas(30);           // EO sin plan desde hace 30 días
await C.desactivarEO(eo);          // EO y usuarios inactivos
```

Requiere los paquetes `@wix/pricing-plans` y `@wix/essentials` en el sitio, los mismos que REDES.

### APPs que lo usan

| APP | Desde | Configuración |
|---|---|---|
| LOT (Lotería) | v1.0 | `loteria/wix/lotPlan.js` |
| REDES | pendiente (etapa 2) | hoy conserva su propia copia en `redesCore.js` |

## Pruebas

`npm test` (Node 22 o posterior, sin dependencias).

## Seguridad

Repositorio privado. No subir claves ni secretos. La identidad siempre se obtiene en el backend, desde la sesión de Wix o el token SYS verificado, nunca del navegador.
