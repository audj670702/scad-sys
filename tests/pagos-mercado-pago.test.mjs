import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {crearCifradoMP,crearMercadoPagoCore,MP_CALLBACK} from '../backend/sysPagosMercadoPagoCore.js';
import {crearMercadoPagoOAuth} from '../backend/sysPagosMercadoPago.js';
const key=Buffer.alloc(32,7).toString('base64url'), id='1234567890123456',secret='mock_secret_not_a_real_credential_123';
const inp={app:'VEN',codigoEO:'EO021',entorno:'TEST'};
const eo={app:'VEN',codigoEO:'EO021',id:'internal-21',usrId:'usr-21',memberId:'member-21',activo:true,esAdmPrincipal:true};
const token={live_mode:false,access_token:'TEST-fictitious',refresh_token:'refresh-fictitious',user_id:101,expires_in:15552000,scope:'offline_access payments write'};
const stateOf=x=>new URL(x.enlace).searchParams.get('state');
const intentOf=url=>new URL(url).searchParams.get('mpIntent');
function fixture(){
 const rows=new Map(),connections=new Map(),calls=[],opts={authorized:true,clientSecret:secret,key,token:{...token},eo:{...eo}};
 let ts=1700000000000;
 const insert=(map,row)=>{if(map.has(row._id))throw Error('duplicate');map.set(row._id,structuredClone(row));return row;};
 const store={getConnection:async id=>connections.get(id),insertConnection:async r=>insert(connections,r),updateConnection:async r=>{connections.set(r._id,structuredClone(r));return r;},getOAuth:async id=>rows.get(id),insertOAuth:async r=>insert(rows,r),updateOAuth:async r=>{rows.set(r._id,structuredClone(r));return r;},removeOAuth:async id=>{rows.delete(id);}};
 const box=crearCifradoMP({getKey:async()=>opts.key});
 const oauth=crearMercadoPagoOAuth({getSecret:async n=>n.endsWith('_ID')?id:opts.clientSecret,fetch:async(url,r)=>{calls.push({url,r});return {ok:true,json:async()=>({...opts.token})};}});
 const service=crearMercadoPagoCore({resolveAdmin:async()=>({ok:true,autorizado:opts.authorized,eo:opts.eo}),store,oauth,cryptoBox:box,clock:()=>ts});
 async function initiate(input=inp){const link=await service.conectar(input);return {link,state:stateOf(link)};}
 async function receipt(input=inp){const attempt=await initiate(input);const url=await service.callback({state:attempt.state,code:'TG-fictitious-test'});return {...attempt,url,intent:intentOf(url)};}
 return {service,oauth,box,rows,connections,calls,opts,initiate,receipt,advance:ms=>{ts+=ms;}};
}
test('cifrado autentica contexto, detecta manipulación y no expone datos',async()=>{
 const f=fixture(), blob=await f.box.seal({access:'TEST-fake'},'connection:a');
 assert.doesNotMatch(blob,/TEST-fake/);assert.deepEqual(await f.box.open(blob,'connection:a'),{access:'TEST-fake'});
 await assert.rejects(f.box.open(blob,'connection:b'),{code:'MP_INTEGRIDAD'});
 const tam=JSON.parse(blob);tam.t='AAAAAAAAAAAAAAAAAAAAAA';await assert.rejects(f.box.open(JSON.stringify(tam),'connection:a'),{code:'MP_INTEGRIDAD'});
 f.opts.key='not-a-key';assert.equal(await f.box.disponible(),false);
});
test('requiere ADM Principal y contexto SYS TEST explícito; no inicia red',async()=>{
 const f=fixture();f.opts.eo.esAdmPrincipal=false;await assert.rejects(f.service.conectar(inp),{code:'MP_AUTORIZACION'});
 f.opts.eo.esAdmPrincipal=true;await assert.rejects(f.service.conectar({...inp,codigoEO:'EO022'}),{code:'MP_AUTORIZACION'});
 await assert.rejects(f.service.conectar({...inp,entorno:'LIVE'}),{code:'MP_CONTEXTO'});
 await assert.rejects(f.service.estado({...inp,app:'CPC'}),{code:'MP_CONTEXTO'});
 assert.equal(f.calls.length,0);assert.equal(f.rows.size,0);
});
test('configuración incompleta no permite iniciar OAuth',async()=>{
 const f=fixture();f.opts.key='';assert.equal((await f.service.estado(inp)).estado,'NO_CONFIGURADO');await assert.rejects(f.service.conectar(inp),{code:'MP_NO_DISPONIBLE'});assert.equal(f.rows.size,0);
});
test('enlace oficial, PKCE S256, estado opaco y sin credenciales',async()=>{
 const f=fixture(),{link,state}=await f.initiate(),u=new URL(link.enlace),row=[...f.rows.values()][0],{verifier}=await f.box.open(row.contenido,'intent:'+row._id);
 assert.equal(u.origin,'https://auth.mercadopago.com.mx');assert.equal(u.pathname,'/authorization');
 assert.equal(u.searchParams.get('code_challenge'),createHash('sha256').update(verifier).digest('base64url'));assert.equal(u.searchParams.get('code_challenge_method'),'S256');
 assert.equal(u.searchParams.get('redirect_uri'),MP_CALLBACK);assert.match(state,/^[\w-]{43}$/);assert.ok(!row._id.includes(state));
 assert.doesNotMatch(link.enlace,/mock_secret|internal-21|usr-21|member-21|TEST-fictitious/);assert.equal(link.pagosHabilitados,false);assert.equal(f.calls.length,0);
});
test('callback sella código y retorna a la EO correcta sin intercambiarlo',async()=>{
 const f=fixture(),a=await f.receipt();assert.equal(f.calls.length,0);assert.equal(f.connections.size,0);
 const u=new URL(a.url);assert.equal(u.origin,'https://www.scad.mx');assert.equal(u.pathname,'/panel-ventas');assert.equal(u.searchParams.get('scadEO'),'EO021');assert.equal(u.searchParams.get('pagos'),'1');assert.match(a.intent,/^[a-f0-9]{32}$/);
 assert.ok(!a.url.includes(a.state));assert.ok(!a.url.includes('TG-fictitious'));
 assert.doesNotMatch(JSON.stringify([...f.rows.values()]),/TG-fictitious-test/);
 await assert.rejects(f.service.callback({state:a.state,code:'TG-other-code'}),{code:'MP_CALLBACK'});assert.equal(f.calls.length,0);
});
test('rechaza state ajeno y vencido',async()=>{
 const f=fixture();await assert.rejects(f.service.callback({state:'x'.repeat(43),code:'TG-fictitious'}),{code:'MP_CALLBACK'});
 const a=await f.initiate();f.advance(16*60000);await assert.rejects(f.service.callback({state:a.state,code:'TG-fictitious'}),{code:'MP_CALLBACK'});
});
test('finalización revalida actor y EO; jamás consume código con sesión distinta',async()=>{
 const f=fixture(),a=await f.receipt();f.opts.eo.memberId='otro';await assert.rejects(f.service.finalizar({...inp,intent:a.intent}),{code:'MP_AUTORIZACION'});
 f.opts.eo={...eo,codigoEO:'EO022',id:'internal-22'};await assert.rejects(f.service.finalizar({...inp,codigoEO:'EO022',intent:a.intent}),{code:'MP_AUTORIZACION'});assert.equal(f.calls.length,0);
});
test('intercambio TEST explícito de un solo uso, conexión encriptada y estado sin secreto',async()=>{
 const f=fixture(),a=await f.receipt(),result=await f.service.finalizar({...inp,intent:a.intent});
 assert.deepEqual(result,{entorno:'TEST',estado:'VINCULADA_PRUEBA',puedeConectar:false,pagosHabilitados:false});
 assert.equal(f.calls.length,1);assert.equal(f.calls[0].url,'https://api.mercadopago.com/oauth/token');
 const body=JSON.parse(f.calls[0].r.body);assert.equal(body.test_token,true);assert.equal(body.grant_type,'authorization_code');assert.equal(body.redirect_uri,MP_CALLBACK);assert.equal(body.code,'TG-fictitious-test');assert.match(body.code_verifier,/^[\w-]{43}$/);
 const stored=[...f.connections.values()][0];assert.equal(stored.proveedor,'MERCADO_PAGO');assert.equal(stored.entorno,'TEST');assert.doesNotMatch(JSON.stringify(stored),/TEST-fictitious|refresh-fictitious/);assert.deepEqual(await f.service.estado(inp),result);
 await assert.rejects(f.service.finalizar({...inp,intent:a.intent}),{code:'MP_REINTENTO'});assert.equal(f.calls.length,1);assert.ok([...f.rows.values()].filter(r=>r.tipo==='INTENT'||r.tipo==='CALLBACK').every(r=>r.contenido===''));
});
test('canjes concurrentes del mismo intento: uno solo accede al proveedor',async()=>{
 const f=fixture(),a=await f.receipt(),r=await Promise.allSettled([f.service.finalizar({...inp,intent:a.intent}),f.service.finalizar({...inp,intent:a.intent})]);
 assert.equal(r.filter(x=>x.status==='fulfilled').length,1);assert.equal(f.calls.length,1);
});
test('cancelación no solicita tokens y puede reintentar',async()=>{
 const f=fixture(),a=await f.initiate(),url=await f.service.callback({state:a.state,error:'access_denied'}),r=await f.service.finalizar({...inp,intent:intentOf(url)});
 assert.equal(r.estado,'CANCELADA');assert.equal(r.puedeConectar,true);assert.equal(f.calls.length,0);assert.equal(f.connections.size,0);
});
test('retorno expira antes del intercambio',async()=>{
 const f=fixture(),a=await f.receipt();f.advance(10*60000);await assert.rejects(f.service.finalizar({...inp,intent:a.intent}),{code:'MP_CALLBACK'});assert.equal(f.calls.length,0);
});
test('respuesta LIVE o sin prefijo TEST falla cerrada y no almacena credenciales',async()=>{
 for(const t of [{live_mode:true},{access_token:'APP_USR-fictitious'},{live_mode:undefined}]){
  const f=fixture();Object.assign(f.opts.token,t);const a=await f.receipt();await assert.rejects(f.service.finalizar({...inp,intent:a.intent}),{code:'MP_ENTORNO'});assert.equal(f.connections.size,0);
 }
});
test('un vendedor de prueba no se comparte automáticamente entre distintas EO',async()=>{
 const f=fixture(),a=await f.receipt();await f.service.finalizar({...inp,intent:a.intent});
 const other={...inp,codigoEO:'EO022'};f.opts.eo={...eo,codigoEO:'EO022',id:'internal-22',usrId:'usr-22',memberId:'member-22'};
 const b=await f.receipt(other);await assert.rejects(f.service.finalizar({...other,intent:b.intent}),{code:'MP_INTEGRIDAD'});assert.equal(f.connections.size,1);
});
test('caducidad exige reconexión y conserva titular anterior',async()=>{
 const f=fixture();f.opts.token.expires_in=60;const a=await f.receipt();await f.service.finalizar({...inp,intent:a.intent});f.advance(61000);
 assert.deepEqual(await f.service.estado(inp),{entorno:'TEST',estado:'EXPIRADA',puedeConectar:true,pagosHabilitados:false});
 f.opts.token.user_id=102;const b=await f.receipt();await assert.rejects(f.service.finalizar({...inp,intent:b.intent}),{code:'MP_INTEGRIDAD'});
});
test('falla de red o falta de acceso offline nunca da estado vinculado',async()=>{
 const f=fixture();f.opts.token.scope='payments write';const a=await f.receipt();await assert.rejects(f.service.finalizar({...inp,intent:a.intent}),{code:'MP_PROTOCOLO'});assert.equal(f.connections.size,0);
});

test('dos intentos distintos simultáneos de la misma EO no provocan dos canjes',async()=>{
 const f=fixture(),a=await f.receipt(),b=await f.receipt();
 const r=await Promise.allSettled([f.service.finalizar({...inp,intent:a.intent}),f.service.finalizar({...inp,intent:b.intent})]);
 assert.ok(r.some(x=>x.status==='fulfilled'));assert.equal(f.calls.length,1);assert.equal(f.connections.size,1);
});
