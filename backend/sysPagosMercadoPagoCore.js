// SCaD SYS · Mercado Pago · vinculación OAuth de prueba v0.1.0
import {createHash,randomBytes,createCipheriv,createDecipheriv} from 'crypto';
const ENV='TEST', PROVIDER='MERCADO_PAGO';
export const MP_CALLBACK='https://www.scad.mx/_functions/sysMercadoPagoOAuth';
const ROUTES=Object.freeze({VEN:'https://www.scad.mx/panel-ventas'});
const INTENT_TTL=15*60*1000, CODE_TTL=9*60*1000;
const clean=v=>typeof v==='string'?v.trim():'';
const hash=v=>createHash('sha256').update(v).digest('hex');
const ref=v=>hash(JSON.stringify(v)).slice(0,32);
const b64=v=>Buffer.from(v).toString('base64').replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const opaque=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
const identifier=v=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v);
const providerId=v=>typeof v==='string'&&/^\d{1,30}$/.test(v);
function fail(code,message){const e=new Error(message);e.code=code;throw e;}
function deriveKey(raw){if(typeof raw!=='string'||!/^[-_A-Za-z0-9]{43}$/.test(raw))fail('MP_CONFIG','Configuración segura de Mercado Pago pendiente.');const k=Buffer.from(raw.replace(/-/g,'+').replace(/_/g,'/'),'base64');if(k.length!==32)fail('MP_CONFIG','Configuración segura de Mercado Pago pendiente.');return k;}
export function crearCifradoMP({getKey,random=randomBytes}){
  const decode=s=>Buffer.from(s.replace(/-/g,'+').replace(/_/g,'/'),'base64');
  return {
    async disponible(){try{deriveKey(await getKey());return true;}catch{return false;}},
    async seal(value,aad){
      const key=deriveKey(await getKey()),iv=random(12),c=createCipheriv('aes-256-gcm',key,iv);
      c.setAAD(Buffer.from(aad));const d=Buffer.concat([c.update(JSON.stringify(value),'utf8'),c.final()]);
      return JSON.stringify({v:1,i:b64(iv),t:b64(c.getAuthTag()),d:b64(d)});
    },
    async open(value,aad){
      try{const x=JSON.parse(value);if(x.v!==1)throw Error();const key=deriveKey(await getKey()),iv=decode(x.i),t=decode(x.t);if(iv.length!==12||t.length!==16)throw Error();
        const d=createDecipheriv('aes-256-gcm',key,iv);d.setAAD(Buffer.from(aad));d.setAuthTag(t);
        return JSON.parse(Buffer.concat([d.update(decode(x.d)),d.final()]).toString('utf8'));
      }catch{fail('MP_INTEGRIDAD','No se pudo verificar la credencial cifrada. Contacta a SCaD.');}
    }
  };
}
export function crearMercadoPagoCore({resolveAdmin,store,oauth,cryptoBox,clock=()=>Date.now(),random=randomBytes}){
  const available=async()=>await oauth.disponible()&&await cryptoBox.disponible();
  async function ctx(input={}){
    const app=clean(input.app).toUpperCase(),codigoEO=clean(input.codigoEO);
    if(input.entorno!==ENV||!Object.hasOwn(ROUTES,app)||!/^EO\d{3,10}$/.test(codigoEO))fail('MP_CONTEXTO','Selecciona el entorno de prueba de una EO válida.');
    const r=await resolveAdmin({app,codigoEO}),e=r?.eo;
    if(r?.ok!==true||r.autorizado!==true||e?.esAdmPrincipal!==true||e?.activo!==true||e.app!==app||e.codigoEO!==codigoEO||!clean(e.id)||!clean(e.usrId)||!clean(e.memberId))fail('MP_AUTORIZACION','La conexión de cobros corresponde al ADM Principal de la EO.');
    return {app,codigoEO,eoId:e.id,usrId:e.usrId,memberId:e.memberId,connId:ref([app,e.id,PROVIDER,ENV])};
  }
  function matches(row,c){return !!row&&row.app===c.app&&row.eoId===c.eoId&&row.entorno===ENV&&row.proveedor===PROVIDER;}
  function connection(row,c){
    if(row&&(!matches(row,c)||row._id!==c.connId||!providerId(row.accountId)||!clean(row.credencialCifrada)))fail('MP_INTEGRIDAD','La conexión no pertenece a esta EO.');
    return row;
  }
  function validIntent(row,id){return row&&row._id===id&&row.tipo==='INTENT'&&row.entorno===ENV&&row.proveedor===PROVIDER&&Object.hasOwn(ROUTES,row.app)&&/^EO\d{3,10}$/.test(row.codigoEO)&&identifier(row.connId)&&Number.isFinite(row.venceMs)&&row.venceMs>clock();}
  function validOwner(row,c){return matches(row,c)&&row.codigoEO===c.codigoEO&&row.connId===c.connId&&row.usrId===c.usrId&&row.memberId===c.memberId;}
  function status(estado,puedeConectar=false){return {entorno:ENV,estado,puedeConectar,pagosHabilitados:false};}
  async function estado(input){
    const c=await ctx(input);if(!await available())return status('NO_CONFIGURADO');
    const row=connection(await store.getConnection(c.connId),c);
    if(!row)return status('SIN_CONEXION',true);
    if(!Number.isFinite(row.venceMs)||row.venceMs<=clock())return status('EXPIRADA',true);
    // Authentication of stored ciphertext; never return bearer, account id or provider payload.
    const secrets=await cryptoBox.open(row.credencialCifrada,'connection:'+c.connId);
    if(secrets.userId!==row.accountId||secrets.entorno!==ENV||!clean(secrets.accessToken)||!clean(secrets.refreshToken))fail('MP_INTEGRIDAD','No fue posible verificar el registro de Mercado Pago.');
    return status('VINCULADA_PRUEBA');
  }
  async function conectar(input){
    const c=await ctx(input),st=await estado(input);
    if(!st.puedeConectar)fail('MP_NO_DISPONIBLE','La conexión de prueba no está disponible o ya está vinculada.');
    const state=b64(random(32)),verifier=b64(random(32)),id=ref(['oauth-state',state]),now=clock();
    const seed={_id:id,tipo:'INTENT',proveedor:PROVIDER,entorno:ENV,app:c.app,codigoEO:c.codigoEO,eoId:c.eoId,usrId:c.usrId,memberId:c.memberId,connId:c.connId,venceMs:now+INTENT_TTL,creadoMs:now,contenido:await cryptoBox.seal({verifier},'intent:'+id)};
    await store.insertOAuth(seed);
    const enlace=await oauth.enlace({state,challenge:b64(createHash('sha256').update(verifier).digest())});
    return {entorno:ENV,enlace,pagosHabilitados:false};
  }
  // The public HTTP callback only records a sealed, short-lived code. No exchange, account or payment here.
  async function callback({state,code,error}={}){
    if(!opaque(state))fail('MP_CALLBACK','Retorno inválido o vencido.');
    const id=ref(['oauth-state',state]),intent=await store.getOAuth(id);
    if(!validIntent(intent,id))fail('MP_CALLBACK','Retorno inválido o vencido.');
    const declined=error==='access_denied';
    if(!declined&&(error!==undefined||typeof code!=='string'||code.length<8||code.length>1024||!/^[A-Za-z0-9_.~-]+$/.test(code)))fail('MP_CALLBACK','Retorno inválido o vencido.');
    const claim=ref(['oauth-callback',id]);
    const receipt={_id:claim,tipo:'CALLBACK',proveedor:PROVIDER,entorno:ENV,app:intent.app,eoId:intent.eoId,connId:intent.connId,venceMs:Math.min(intent.venceMs,clock()+CODE_TTL),creadoMs:clock(),contenido:await cryptoBox.seal({code:declined?'':code,declined},'callback:'+id)};
    // Unique _id enforces first callback wins; retries cannot replace the code.
    try{await store.insertOAuth(receipt);}catch{fail('MP_CALLBACK','El retorno ya fue recibido o no pudo registrarse.');}
    const u=new URL(ROUTES[intent.app]);u.searchParams.set('scadEO',intent.codigoEO);u.searchParams.set('pagos','1');u.searchParams.set('mpIntent',id);
    return u.href;
  }
  async function finalizar(input={}){
    const c=await ctx(input),id=input.intent;
    if(!identifier(id))fail('MP_CALLBACK','Autorización inválida o vencida.');
    const intent=await store.getOAuth(id);
    if(!validIntent(intent,id)||!validOwner(intent,c))fail('MP_AUTORIZACION','La autorización no pertenece a esta sesión administrativa o venció.');
    const receipt=await store.getOAuth(ref(['oauth-callback',id]));
    if(!matches(receipt,c)||receipt.tipo!=='CALLBACK'||receipt.connId!==c.connId||!Number.isFinite(receipt.venceMs)||receipt.venceMs<=clock())fail('MP_CALLBACK','Autorización no recibida o vencida.');
    const claimId=ref(['oauth-exchange',id]);
    // Atomic one-shot insertion; duplicates never exchange again. Ambiguous failure requires new authorization.
    try{await store.insertOAuth({_id:claimId,tipo:'EXCHANGE',proveedor:PROVIDER,entorno:ENV,app:c.app,eoId:c.eoId,connId:c.connId,creadoMs:clock(),venceMs:intent.venceMs});}
    catch{fail('MP_REINTENTO','La autorización ya fue utilizada. Actualiza el estado o vuelve a conectar.');}
    const received=await cryptoBox.open(receipt.contenido,'callback:'+id);
    const {verifier}=await cryptoBox.open(intent.contenido,'intent:'+id);
    // Keep replay markers but remove the authorization code and verifier after first consumption.
    await store.updateOAuth({...receipt,contenido:''});
    await store.updateOAuth({...intent,contenido:''});
    if(received.declined)return status('CANCELADA',true);
    if(!await available())fail('MP_CONFIG','Configuración segura de Mercado Pago pendiente.');
    const lockId=ref(['connection-exchange-lock',c.connId]);
    try{await store.insertOAuth({_id:lockId,tipo:'LOCK',proveedor:PROVIDER,entorno:ENV,app:c.app,eoId:c.eoId,connId:c.connId,creadoMs:clock()});}
    catch{fail('MP_REINTENTO','Otra vinculación está en curso. Actualiza el estado o contacta a SCaD.');}
    try{
    const prior=connection(await store.getConnection(c.connId),c);
    if(prior&&prior.venceMs>clock())return estado(input);
    if(!opaque(verifier))fail('MP_INTEGRIDAD','La autorización no superó la validación PKCE.');
    const token=await oauth.exchange({code:received.code,verifier});
    if(token?.entorno!==ENV||!providerId(token.userId)||!clean(token.accessToken)||!clean(token.refreshToken)||!Number.isFinite(token.expiresIn)||token.expiresIn<=0||token.expiresIn>31536000)fail('MP_ENTORNO','Mercado Pago no devolvió credenciales válidas de prueba.');
    // Every connected seller belongs to only one APP/EO in the pilot; no automatic replacement or sharing.
    if(prior&&prior.accountId!==token.userId)fail('MP_INTEGRIDAD','El vendedor no coincide con la conexión anterior. Solicita revisión de SCaD.');
    const sellerLock={_id:ref(['seller',PROVIDER,ENV,token.userId]),tipo:'SELLER',proveedor:PROVIDER,entorno:ENV,app:c.app,eoId:c.eoId,connId:c.connId,creadoMs:clock()};
    try{await store.insertOAuth(sellerLock);}catch{
      const existing=await store.getOAuth(sellerLock._id);
      if(!matches(existing,c)||existing.tipo!=='SELLER'||existing.connId!==c.connId)fail('MP_INTEGRIDAD','La cuenta de prueba ya pertenece a otro contexto.');
    }
    const row={_id:c.connId,app:c.app,eoId:c.eoId,proveedor:PROVIDER,entorno:ENV,accountId:token.userId,fechaAlta:prior?.fechaAlta||new Date(clock()),venceMs:clock()+token.expiresIn*1000,credencialCifrada:await cryptoBox.seal({entorno:ENV,userId:token.userId,accessToken:token.accessToken,refreshToken:token.refreshToken},'connection:'+c.connId)};
    if(prior)await store.updateConnection(row);else{
      try{await store.insertConnection(row);}catch{fail('MP_REINTENTO','Existe una vinculación concurrente. Actualiza el estado.');}
    }
    return status('VINCULADA_PRUEBA');
    }finally{try{await store.removeOAuth(lockId);}catch{/* Never expose provider or storage errors; retained lock requires review. */}}
  }
  return {estado,conectar,callback,finalizar};
}
