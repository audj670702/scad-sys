// SCaD SYS · Pagos EO · núcleo de vinculación TEST/LIVE · v0.1.1
import {createHash} from 'crypto';
const APP_ROUTES=Object.freeze({VEN:'https://www.scad.mx/panel-ventas'});
const PROVIDER='STRIPE';
const MAX_RETRY_MS=23*60*60*1000;
const clean=v=>typeof v==='string'?v.trim():'';
function fail(code,message){const e=new Error(message);e.code=code;throw e;}
const refFor=(app,eoId,entorno)=>createHash('sha256').update(JSON.stringify([app,eoId,PROVIDER,entorno])).digest('hex').slice(0,32);
export function crearPagosCore({resolveAdmin,store,stripe,entorno='TEST',clock=()=>Date.now()}){
  if(!['TEST','LIVE'].includes(entorno))fail('CONTEXTO','Entorno de Stripe inválido.');
  const ENV=entorno;
  const noConfig=ENV==='LIVE'?'STRIPE_REAL_NO_CONFIGURADO':'STRIPE_PRUEBA_NO_CONFIGURADO';
  async function ctx(input={}){
    const app=clean(input.app).toUpperCase(),codigoEO=clean(input.codigoEO);
    if(!Object.hasOwn(APP_ROUTES,app)||!/^EO\d{3,10}$/.test(codigoEO))fail('CONTEXTO','Selecciona una EO del piloto VENTAS.');
    const r=await resolveAdmin({app,codigoEO});
    const eo=r?.eo;
    if(r?.ok!==true||r?.autorizado!==true||eo?.esAdmPrincipal!==true||eo?.app!==app||eo?.codigoEO!==codigoEO||eo?.activo!==true||!clean(eo?.id))fail('NO_AUTORIZADO','La conexión de cobros corresponde al ADM Principal de la EO.');
    return {app,eoId:eo.id,codigoEO,nombre:clean(eo.nombreVisible||eo.nombre)||codigoEO,id:refFor(app,eo.id,ENV)};
  }
  function validarFila(row,c){
    if(row&&(row._id!==c.id||row.app!==c.app||row.eoId!==c.eoId||row.proveedor!==PROVIDER||row.entorno!==ENV))fail('INTEGRIDAD','La conexión no pertenece al contexto seleccionado.');
    return row;
  }
  async function estado(input){
    const c=await ctx(input),row=validarFila(await store.get(c.id),c);
    const disponible=await stripe.disponible();
    if(!disponible)return {entorno:ENV,estado:'NO_CONFIGURADO',puedeConectar:false,pagosHabilitados:false};
    if(!row?.accountId){
      const age=row?clock()-new Date(row.fechaAlta).valueOf():0;
      const revisar=!!row&&(!Number.isFinite(age)||age<0||age>=MAX_RETRY_MS||!clean(row.creacionNombre));
      return {entorno:ENV,estado:revisar?'ALTA_REVISION':row?'PENDIENTE_ALTA':'SIN_CONEXION',puedeConectar:!revisar,pagosHabilitados:false};
    }
    const p=await stripe.estado(row.accountId,c.id);
    return {entorno:ENV,estado:p.estado,tarjeta:p.tarjeta,depositos:p.depositos,puedeConectar:!['VERIFICADA','VERIFICADA_PRUEBA'].includes(p.estado),pagosHabilitados:false};
  }
  async function conectar(input){
    const c=await ctx(input);
    if(!await stripe.disponible())fail(noConfig,ENV==='LIVE'?'La conexión real aún no está disponible.':'La conexión de prueba no está disponible.');
    let row=validarFila(await store.get(c.id),c);
    if(!row){
      const seed={_id:c.id,app:c.app,eoId:c.eoId,proveedor:PROVIDER,entorno:ENV,accountId:'',fechaAlta:new Date(clock()),creacionNombre:c.nombre};
      try{row=await store.insert(seed);}catch(e){row=await store.get(c.id);if(!row)throw e;}
      validarFila(row,c);
    }
    if(!row.accountId){
      const age=clock()-new Date(row.fechaAlta).valueOf();
      if(!Number.isFinite(age)||age<0||age>=MAX_RETRY_MS||!clean(row.creacionNombre))fail('ALTA_PENDIENTE','Existe un alta pendiente que requiere revisión. No se creará otra cuenta.');
      // Same body + deterministic idempotency key, including concurrent retries and timeouts.
      const id=await stripe.crearCuenta({nombre:row.creacionNombre,referencia:c.id});
      const current=validarFila(await store.get(c.id),c);
      if(!current)fail('INTEGRIDAD','No se pudo recuperar la conexión.');
      if(current.accountId&&current.accountId!==id)fail('INTEGRIDAD','Se detectó una referencia de cuenta inconsistente.');
      if(!current.accountId)await store.update({...current,accountId:id});
      row=validarFila(await store.get(c.id),c);
      if(row?.accountId!==id)fail('INTEGRIDAD','No se pudo confirmar la referencia de cuenta.');
    }
    // No provider account ID or callback token supplied by browser. Return URL is fixed to the authorized APP/EO.
    const url=new URL(APP_ROUTES[c.app]);url.searchParams.set('scadEO',c.codigoEO);url.searchParams.set('pagos','1');
    // A real account must match this EO's opaque reference and model before issuing an onboarding link.
    if(ENV==='LIVE'){
      const p=await stripe.estado(row.accountId,c.id);
      if(p.estado==='VERIFICADA')fail('YA_VERIFICADA','La cuenta ya está conectada. Actualiza su estado o administra tus datos en Stripe.');
    }
    const enlace=await stripe.enlace(row.accountId,url.href);
    return {entorno:ENV,enlace,pagosHabilitados:false};
  }
  return {estado,conectar};
}
