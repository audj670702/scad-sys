# scad-sys
SYS · Capa común de la plataforma SCaD (uso interno)

Código compartido por las APPs de SCaD que viven en el sitio scad.mx. Cada archivo indica su destino en Wix.

## Módulo comercial (Wix Pricing Plans)

| Archivo | Destino en Wix |
|---|---|
| `backend/sysComercialCore.js` v1.0 | `backend/sysComercialCore.js` |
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
  - Las EO de cortesía, sin `accesoPricing`, siempre operan, con el nivel de cortesía de la APP.

Cada APP declara su configuración: `APP`, `PLANES` (id y nivel), `NIVELES`, `NIVEL_CORTESIA` y, si hace falta, `LIMITES_EO`.

```js
import { comercial } from 'backend/sysComercial';
const C = comercial(CFG);
await C.vigenciaEO(eo);            // ¿la EO puede operar?
await C.nivelEO(eo);               // 'BASICO' | 'ESTANDAR' | 'PRO' | ''
await C.registrarEO(ident, datos); // autoservicio después de comprar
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
