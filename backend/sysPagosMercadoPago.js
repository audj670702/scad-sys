// SCaD SYS · Adaptador Mercado Pago OAuth de prueba · v0.1.0
import {MP_CALLBACK} from './sysPagosMercadoPagoCore.js';
const AUTH='https://auth.mercadopago.com.mx/authorization',TOKEN='https://api.mercadopago.com/oauth/token';
function fail(code,message){const e=new Error(message);e.code=code;throw e;}
export function crearMercadoPagoOAuth({fetch,getSecret}){
  async function config(){const [id,secret]=await Promise.all([getSecret('SCAD_MP_CLIENT_ID'),getSecret('SCAD_MP_CLIENT_SECRET')]);if(!/^\d{8,30}$/.test(String(id))||typeof secret!=='string'||!/^[-_A-Za-z0-9]{24,}$/.test(secret))fail('MP_CONFIG','Credenciales institucionales de Mercado Pago pendientes.');return {id:String(id),secret};}
  return {
    async disponible(){try{await config();return true;}catch{return false;}},
    async enlace({state,challenge}){
      const {id}=await config(),url=new URL(AUTH);
      for(const [k,v] of Object.entries({client_id:id,response_type:'code',platform_id:'mp',state,redirect_uri:MP_CALLBACK,code_challenge:challenge,code_challenge_method:'S256'}))url.searchParams.set(k,v);
      return url.href;
    },
    async exchange({code,verifier}){
      const {id,secret}=await config();let response;
      try{response=await fetch(TOKEN,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({client_id:id,client_secret:secret,grant_type:'authorization_code',code,redirect_uri:MP_CALLBACK,code_verifier:verifier,test_token:true})});}
      catch{fail('MP_RED','No se pudo contactar Mercado Pago. Vuelve a iniciar la vinculación.');}
      if(!response.ok)fail('MP_PROVEEDOR','Mercado Pago rechazó la autorización de prueba. Vuelve a conectar.');
      let x;try{x=await response.json();}catch{fail('MP_PROTOCOLO','Mercado Pago devolvió una respuesta inválida.');}
      // No fallback to production: a real-mode token is never persisted or returned.
      if(x?.live_mode!==false||typeof x.access_token!=='string'||!x.access_token.startsWith('TEST-')||typeof x.refresh_token!=='string'||!x.refresh_token||!/^\d{1,30}$/.test(String(x.user_id))||(typeof x.user_id==='number'&&!Number.isSafeInteger(x.user_id))||!Number.isSafeInteger(x.expires_in)||x.expires_in<=0)fail('MP_ENTORNO','Mercado Pago no devolvió credenciales de prueba verificables.');
      if(!String(x.scope||'').split(/[ ,]+/).includes('offline_access'))fail('MP_PROTOCOLO','Mercado Pago no otorgó acceso offline de prueba.');
      return {entorno:'TEST',userId:String(x.user_id),accessToken:x.access_token,refreshToken:x.refresh_token,expiresIn:x.expires_in};
    }
  };
}
