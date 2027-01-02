import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {crearPagosCore} from '../backend/sysPagosCore.js';
import {crearStripeConnect,STRIPE_LIVE_SECRET_NAME,STRIPE_SECRET_NAME} from '../backend/sysPagosStripe.js';
const owner={app:'VEN',codigoEO:'EO021',id:'eo-internal',nombre:'Empresa',activo:true,esAdmPrincipal:true};
const input={app:'VEN',codigoEO:'EO021'};
const digest=entorno=>createHash('sha256').update(JSON.stringify(['VEN',owner.id,'STRIPE',entorno])).digest('hex').slice(0,32);
function fixture(){
  const rows=new Map(),calls=[],secretReads=[],accountRefs=new Map(),statuses={TEST:false,LIVE:false};
  const keys={TEST:'sk_test_mock',LIVE:'rk_live_mock'};
  const opts={mismatch:false,wrongMode:false,due:false,wrongModel:false};
  const store={get:async id=>rows.get(id),insert:async row=>{if(rows.has(row._id))throw Error('duplicate');rows.set(row._id,row);return row;},update:async row=>rows.set(row._id,row)};
  const resolveAdmin=async p=>({ok:true,autorizado:true,eo:owner});
  let clock=Date.now();
  function adapter(entorno){
    const live=entorno==='LIVE';
    return crearStripeConnect({entorno,getSecret:async name=>{secretReads.push(name);return keys[entorno];},fetch:async (url,req)=>{
      calls.push({entorno,url,req});const path=url.split('/v2/core/')[1],acct='acct_'+entorno;
      let obj={livemode:opts.wrongMode?!live:live};
      if(path==='accounts'){const body=JSON.parse(req.body);accountRefs.set(entorno,body.metadata.scad_reference);obj.id=acct;}
      else if(path==='account_links'){obj.account=acct;obj.url='https://connect.stripe.com/r/mock';}
      else if(path.startsWith('accounts/'+acct+'?'))Object.assign(obj,{id:acct,metadata:{scad_reference:opts.mismatch?'other':accountRefs.get(entorno)},dashboard:'full',defaults:{responsibilities:{fees_collector:opts.wrongModel?'application':'stripe',losses_collector:'stripe'}},configuration:{merchant:{capabilities:{card_payments:{status:statuses[entorno]?'active':'pending'},stripe_balance:{payouts:{status:statuses[entorno]?'active':'pending'}}}}},requirements:{entries:opts.due?[{minimum_deadline:{status:'currently_due'}}]:[]}});
      else throw Error('Unexpected route');
      return {ok:true,json:async()=>obj};
    }});
  }
  const testStripe=adapter('TEST'),liveStripe=adapter('LIVE');
  const mk=(entorno,stripe)=>crearPagosCore({resolveAdmin,store,stripe,entorno,clock:()=>clock});
  return{rows,calls,keys,secretReads,opts,statuses,TEST:mk('TEST',testStripe),LIVE:mk('LIVE',liveStripe),testStripe,liveStripe,setClock:t=>clock=t};
}
test('mantiene exactamente la referencia TEST existente; las cuentas LIVE se aíslan y no habilitan cobro',async()=>{
 const f=fixture();await f.TEST.conectar(input);
 const testRow=f.rows.get(digest('TEST'));assert.equal(testRow.accountId,'acct_TEST');
 assert.equal((await f.LIVE.estado(input)).estado,'SIN_CONEXION');assert.equal(f.rows.size,1);
 const link=await f.LIVE.conectar({...input,accountId:testRow.accountId,returnUrl:'https://invalid.test/'});
 assert.equal(link.entorno,'LIVE');assert.equal(link.pagosHabilitados,false);
 assert.equal(f.rows.get(digest('LIVE')).accountId,'acct_LIVE');assert.deepEqual(f.rows.get(digest('TEST')),testRow);
 const creations=f.calls.filter(c=>c.url.endsWith('/accounts'));
 assert.equal(creations.length,2);
 assert.equal(creations[1].req.headers['Idempotency-Key'],'SCAD-PAGOS-LIVE-'+digest('LIVE'));
 assert.equal(creations[1].req.headers.Authorization,'Bearer rk_live_mock');
 assert.ok(f.secretReads.includes(STRIPE_LIVE_SECRET_NAME)&&f.secretReads.includes(STRIPE_SECRET_NAME));
 const linkBody=JSON.parse(f.calls.filter(c=>c.entorno==='LIVE'&&c.url.endsWith('/account_links')).at(-1).req.body);
 assert.equal(linkBody.account,'acct_LIVE');assert.equal(linkBody.use_case.account_onboarding.return_url,'https://www.scad.mx/panel-ventas?scadEO=EO021&pagos=1');
 await f.LIVE.conectar(input);assert.equal(f.calls.filter(c=>c.url.endsWith('/accounts')).length,2);
});
test('clave real ausente o prefijo TEST: sin fallback, red ni fila',async()=>{
 const f=fixture();f.keys.LIVE='sk_test_mock';assert.equal((await f.LIVE.estado(input)).estado,'NO_CONFIGURADO');await assert.rejects(f.LIVE.conectar(input),{code:'STRIPE_REAL_NO_CONFIGURADO'});assert.equal(f.calls.length,0);assert.equal(f.rows.size,0);
});
test('estado real verifica proveedor, requisitos y retorno sin crear cargos',async()=>{
 const f=fixture();await f.LIVE.conectar(input);assert.equal((await f.LIVE.estado(input)).estado,'PENDIENTE_VERIFICACION');
 f.statuses.LIVE=true;f.opts.due=true;assert.equal((await f.LIVE.estado(input)).estado,'PENDIENTE_VERIFICACION');
 f.opts.due=false;const status=await f.LIVE.estado(input);assert.deepEqual(status,{entorno:'LIVE',estado:'VERIFICADA',tarjeta:true,depositos:true,puedeConectar:false,pagosHabilitados:false});
 await assert.rejects(f.LIVE.conectar(input),{code:'YA_VERIFICADA'});assert.ok(f.calls.every(c=>/\/v2\/core\/(accounts(?:\/|$)|account_links$)/.test(c.url)));
 assert.equal(status.accountId,undefined);assert.equal(status.requirements,undefined);
});
test('rechaza respuesta contraria al entorno, modelo distinto o metadata de otra EO',async()=>{
 const f=fixture();f.opts.wrongMode=true;await assert.rejects(f.LIVE.conectar(input),{code:'STRIPE_ENTORNO'});
 f.opts.wrongMode=false;await f.LIVE.conectar(input);
 f.opts.mismatch=true;await assert.rejects(f.LIVE.estado(input),{code:'STRIPE_INTEGRIDAD'});await assert.rejects(f.LIVE.conectar(input),{code:'STRIPE_INTEGRIDAD'});
 f.opts.mismatch=false;f.opts.wrongModel=true;await assert.rejects(f.LIVE.estado(input),{code:'STRIPE_MODELO'});
});
test('consulta y conexión real rechazan otra EO y APP',async()=>{const f=fixture();await assert.rejects(f.LIVE.estado({...input,codigoEO:'EO022'}),{code:'NO_AUTORIZADO'});await assert.rejects(f.LIVE.conectar({...input,app:'CPC'}),{code:'CONTEXTO'});assert.equal(f.rows.size,0);assert.equal(f.calls.length,0);});
test('alta ambigua antigua queda bloqueada de autoservicio',async()=>{const f=fixture();f.rows.set(digest('LIVE'),{_id:digest('LIVE'),app:'VEN',eoId:owner.id,proveedor:'STRIPE',entorno:'LIVE',accountId:'',fechaAlta:new Date(0),creacionNombre:'Empresa'});const s=await f.LIVE.estado(input);assert.equal(s.estado,'ALTA_REVISION');assert.equal(s.puedeConectar,false);await assert.rejects(f.LIVE.conectar(input),{code:'ALTA_PENDIENTE'});assert.equal(f.calls.length,0);});
