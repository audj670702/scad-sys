import {test} from 'node:test';
import assert from 'node:assert/strict';
import {crearPagosCore} from '../backend/sysPagosCore.js';
import {crearStripeSandbox,API_VERSION,STRIPE_SECRET_NAME} from '../backend/sysPagosStripe.js';

const owner={app:'VEN',codigoEO:'EO021',id:'internal-id-021',nombre:'Comercio prueba',activo:true,esAdmPrincipal:true};
const p={app:'VEN',codigoEO:'EO021'};
function f({admin={...owner},available=true,time=Date.now(),noInsert=false}={}){
  const rows=new Map(),created=[],links=[];
  const store={get:async id=>rows.get(id),insert:async r=>{if(rows.has(r._id)||noInsert)throw Error();rows.set(r._id,r);return r;},update:async r=>rows.set(r._id,r)};
  const stripe={disponible:async()=>available,crearCuenta:async a=>{created.push(a);return 'acct_sandbox';},estado:async()=>({estado:'VERIFICADA_PRUEBA',tarjeta:true,depositos:true}),enlace:async(id,url)=>{links.push({id,url});return 'https://accounts.stripe.com/r/test';}};
  const svc=crearPagosCore({resolveAdmin:async()=>({ok:true,autorizado:true,eo:admin}),store,stripe,clock:()=>time});
  return {rows,created,links,svc,stripe,setTime:t=>time=t};
}
test('solo el ADM Principal puede vincular',async()=>{const {svc}=f({admin:{...owner,esAdmPrincipal:false}});await assert.rejects(svc.conectar(p),{code:'NO_AUTORIZADO'});});
test('rechaza otra APP, código EO alterado y contexto inactivo',async()=>{const {svc}=f();await assert.rejects(svc.conectar({app:'GYM',codigoEO:'EO021'}),{code:'CONTEXTO'});await assert.rejects(svc.conectar({...p,codigoEO:'EO022'}),{code:'NO_AUTORIZADO'});await assert.rejects(f({admin:{...owner,activo:false}}).svc.conectar(p),{code:'NO_AUTORIZADO'});});
test('no configura ni crea cuenta sin clave válida',async()=>{const {svc,created}=f({available:false});assert.equal((await svc.estado(p)).estado,'NO_CONFIGURADO');await assert.rejects(svc.conectar(p),{code:'STRIPE_PRUEBA_NO_CONFIGURADO'});assert.equal(created.length,0);});
test('crea una vez, usa retorno permitido y nunca habilita pagos',async()=>{const {svc,created,links}=f();assert.equal((await svc.estado(p)).estado,'SIN_CONEXION');const r=await svc.conectar({...p,accountId:'acct_otra',returnUrl:'https://malicioso.invalid'});assert.equal(r.pagosHabilitados,false);await svc.conectar(p);assert.equal(created.length,1);assert.equal(links.length,2);assert.ok(links.every(l=>l.url==='https://www.scad.mx/panel-ventas?scadEO=EO021&pagos=1'&&l.id==='acct_sandbox'));const state=await svc.estado(p);assert.equal(state.estado,'VERIFICADA_PRUEBA');assert.equal(state.pagosHabilitados,false);assert.equal(state.accountId,undefined);});
test('rechaza filas de otra EO',async()=>{const {svc,rows}=f();await svc.conectar(p);const row=[...rows.values()][0];rows.set(row._id,{...row,eoId:'other'});await assert.rejects(svc.estado(p),{code:'INTEGRIDAD'});});
test('no crea segunda cuenta al quedar alta ambigua fuera de ventana',async()=>{const now=Date.now(),z=f({time:now});z.stripe.crearCuenta=async()=>{throw Error('timeout');};await assert.rejects(z.svc.conectar(p));z.setTime(now+24*60*60*1000);await assert.rejects(z.svc.conectar(p),{code:'ALTA_PENDIENTE'});});
test('idempotencia mantiene mismo nombre incluso tras cambiar identidad comercial',async()=>{const a={...owner},z=f({admin:a});let attempt=0;z.stripe.crearCuenta=async params=>{z.created.push(params);if(!attempt++)throw Error('timeout');return 'acct_sandbox';};await assert.rejects(z.svc.conectar(p));a.nombre='Nuevo nombre';await z.svc.conectar(p);assert.deepEqual(z.created[0],z.created[1]);});

function provider({key='sk_test_mock',live=false,badLink=false,mismatch=false,fail=false}={}){
  const calls=[];
  const stripe=crearStripeSandbox({getSecret:async name=>{assert.equal(name,STRIPE_SECRET_NAME);return key;},fetch:async(url,req)=>{calls.push({url,req});let body;
    if(url.endsWith('/accounts'))body={id:'acct_fake',livemode:live};
    else if(url.endsWith('/account_links'))body={account:mismatch?'acct_other':'acct_fake',livemode:live,url:badLink?'https://accounts.stripe.com.evil.invalid/r/test':'https://accounts.stripe.com/r/test'};
    else body={id:mismatch?'acct_other':'acct_fake',livemode:live,dashboard:'full',defaults:{responsibilities:{fees_collector:'stripe',losses_collector:'stripe'}},configuration:{merchant:{capabilities:{card_payments:{status:'active'},stripe_balance:{payouts:{status:'active'}}}}}};
    return {ok:!fail,json:async()=>body};}});
  return{stripe,calls};
}
test('rechaza claves de producción antes de red',async()=>{const {stripe,calls}=provider({key:'sk_live_mock'});assert.equal(await stripe.disponible(),false);await assert.rejects(stripe.crearCuenta({nombre:'Prueba',referencia:'x'}),{code:'STRIPE_PRUEBA_NO_CONFIGURADO'});assert.equal(calls.length,0);});
test('envía modelo Connect México, dashboard completo y responsabilidades Stripe',async()=>{const {stripe,calls}=provider();assert.equal(await stripe.crearCuenta({nombre:'Prueba',referencia:'opaque'}),'acct_fake');const request=calls[0].req,payload=JSON.parse(request.body);assert.equal(request.headers['Stripe-Version'],API_VERSION);assert.equal(request.headers['Idempotency-Key'],'SCAD-PAGOS-TEST-opaque');assert.equal(payload.identity.country,'MX');assert.equal(payload.dashboard,'full');assert.deepEqual(payload.defaults.responsibilities,{fees_collector:'stripe',losses_collector:'stripe'});assert.equal(payload.configuration.merchant.capabilities.card_payments.requested,true);assert.equal((await stripe.estado('acct_fake')).estado,'VERIFICADA_PRUEBA');assert.equal(await stripe.enlace('acct_fake','https://www.scad.mx/panel-ventas'),'https://accounts.stripe.com/r/test');});
test('rechaza entorno real, retorno host no oficial y referencia discordante',async()=>{await assert.rejects(provider({live:true}).stripe.crearCuenta({nombre:'Prueba',referencia:'x'}),{code:'STRIPE_ENTORNO'});await assert.rejects(provider({badLink:true}).stripe.enlace('acct_fake','https://www.scad.mx/panel-ventas'),{code:'STRIPE_PROTOCOLO'});await assert.rejects(provider({mismatch:true}).stripe.estado('acct_fake'),{code:'STRIPE_INTEGRIDAD'});await assert.rejects(provider({mismatch:true}).stripe.enlace('acct_fake','https://www.scad.mx/panel-ventas'),{code:'STRIPE_PROTOCOLO'});});

test('AccountLink v2 endive no envía campo configurations rechazado por Stripe',async()=>{const {stripe,calls}=provider();const url='https://www.scad.mx/panel-ventas?scadEO=EO021&pagos=1';await stripe.enlace('acct_fake',url);assert.deepEqual(JSON.parse(calls[0].req.body),{account:'acct_fake',use_case:{type:'account_onboarding',account_onboarding:{return_url:url,refresh_url:url}}});});
