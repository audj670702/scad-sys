// SCaD SYS · métodos web ADM Principal · v0.1.1 TEST/LIVE · vinculación sin cargos
import wixData from 'wix-data';
import {fetch} from 'wix-fetch';
import {getSecret} from 'wix-secrets-backend';
import {webMethod,Permissions} from 'wix-web-module';
import {sysResolveEOAdminContext} from 'backend/sys.web';
import {crearStripeConnect} from 'backend/sysPagosStripe';
import {crearPagosCore} from 'backend/sysPagosCore';
const COL='SYS_PagosConexiones',READ={suppressAuth:true,consistentRead:true},WRITE={suppressAuth:true};
const store={
  async get(id){const a=(await wixData.query(COL).eq('_id',id).limit(2).find(READ)).items;if(a.length>1)throw Error('Integridad');return a[0]||null;},
  insert:row=>wixData.insert(COL,row,WRITE),
  update:row=>wixData.update(COL,row,WRITE)
};
const servicios=Object.freeze(Object.fromEntries(['TEST','LIVE'].map(entorno=>[entorno,crearPagosCore({
  resolveAdmin:sysResolveEOAdminContext,store,entorno,stripe:crearStripeConnect({fetch,getSecret,entorno})
})])));
function servicio(p){
  // Legacy callers default to TEST; LIVE requires an explicit selection. Never fall back.
  const entorno=p?.entorno===undefined?'TEST':p.entorno;
  if(typeof entorno!=='string'||!Object.hasOwn(servicios,entorno)){const e=new Error('Entorno de Stripe inválido.');e.code='CONTEXTO';throw e;}
  return servicios[entorno];
}
const safe=new Set(['CONTEXTO','NO_AUTORIZADO','INTEGRIDAD','ALTA_PENDIENTE','STRIPE_PRUEBA_NO_CONFIGURADO','STRIPE_REAL_NO_CONFIGURADO','YA_VERIFICADA','STRIPE_RED','STRIPE_PROVEEDOR','STRIPE_PROTOCOLO','STRIPE_ENTORNO','STRIPE_INTEGRIDAD','STRIPE_MODELO']);
const call=async fn=>{try{return {ok:true,data:await fn()};}catch(e){return safe.has(e?.code)?{ok:false,code:e.code,mensaje:e.message}:{ok:false,code:'ERROR',mensaje:'No se pudo completar la conexión de Stripe. Contacta a SCaD.'};}};
export const sysPagosEstado=webMethod(Permissions.SiteMember,p=>call(()=>servicio(p).estado(p)));
export const sysPagosConectarStripe=webMethod(Permissions.SiteMember,p=>call(()=>servicio(p).conectar(p)));
