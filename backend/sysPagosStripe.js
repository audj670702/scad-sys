// SCaD SYS · pagos de EO · Stripe Connect V2 · v0.1.0 (solo sandbox)
export const API_VERSION='2026-12-16.endive';
export const STRIPE_SECRET_NAME='SCAD_STRIPE_TEST_SECRET';
export const esCuenta=id=>typeof id==='string'&&/^acct_[A-Za-z0-9]+$/.test(id);
export const esEnlaceStripe=value=>{
  try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['accounts.stripe.com','connect.stripe.com'].includes(u.hostname);}catch{return false;}
};
function fail(code,message){const e=new Error(message);e.code=code;throw e;}
export function crearStripeSandbox({fetch,getSecret}){
  async function key(){
    let k;try{k=await getSecret(STRIPE_SECRET_NAME);}catch{}
    if(typeof k!=='string'||! /^(sk|rk)_test_[A-Za-z0-9_]+$/.test(k))fail('STRIPE_PRUEBA_NO_CONFIGURADO','La conexión de prueba no está disponible. Contacta al administrador de SCaD.');
    return k;
  }
  async function request(path,{method='GET',body,idempotency}={}){
    const headers={'Authorization':'Bearer '+await key(),'Stripe-Version':API_VERSION,'Content-Type':'application/json'};
    if(idempotency)headers['Idempotency-Key']=idempotency;
    let r;try{r=await fetch('https://api.stripe.com/v2/core/'+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})});}catch{fail('STRIPE_RED','No se pudo comunicar con Stripe. Intenta nuevamente.');}
    if(!r.ok)fail('STRIPE_PROVEEDOR','Stripe no completó la operación. Revisa la conexión o inténtalo nuevamente.');
    let obj;try{obj=await r.json();}catch{fail('STRIPE_PROTOCOLO','Respuesta de Stripe inválida.');}
    if(obj?.livemode!==false)fail('STRIPE_ENTORNO','Se rechazó una respuesta fuera del entorno de prueba.');
    return obj;
  }
  return {
    async disponible(){try{await key();return true;}catch{return false;}},
    async crearCuenta({nombre,referencia}){
      const data=await request('accounts',{method:'POST',idempotency:'SCAD-PAGOS-TEST-'+referencia,body:{
        display_name:nombre,identity:{country:'MX'},dashboard:'full',
        defaults:{responsibilities:{fees_collector:'stripe',losses_collector:'stripe'}},
        configuration:{merchant:{capabilities:{card_payments:{requested:true}}}},
        metadata:{scad_reference:referencia}
      }});
      if(!esCuenta(data.id))fail('STRIPE_PROTOCOLO','Stripe no proporcionó una cuenta válida.');
      return data.id;
    },
    async estado(accountId){
      if(!esCuenta(accountId))fail('STRIPE_INTEGRIDAD','Referencia de cuenta inválida.');
      const q='?include%5B0%5D=configuration.merchant&include%5B1%5D=defaults';
      const data=await request('accounts/'+accountId+q);
      if(data.id!==accountId)fail('STRIPE_INTEGRIDAD','La referencia de cuenta no coincide.');
      const caps=data.configuration?.merchant?.capabilities;
      const resp=data.defaults?.responsibilities;
      const modelo=data.dashboard==='full'&&resp?.fees_collector==='stripe'&&resp?.losses_collector==='stripe';
      if(!modelo)fail('STRIPE_MODELO','La cuenta no coincide con el modelo de cobros directos de SCaD.');
      const tarjeta=caps?.card_payments?.status==='active';
      // Payout status may be unavailable during onboarding; do not equate with ready to receive funds.
      const depositos=caps?.stripe_balance?.payouts?.status==='active';
      return {tarjeta,depositos,estado:tarjeta&&depositos?'VERIFICADA_PRUEBA':'PENDIENTE_VERIFICACION'};
    },
    async enlace(accountId,returnUrl){
      if(!esCuenta(accountId))fail('STRIPE_INTEGRIDAD','Referencia de cuenta inválida.');
      const result=await request('account_links',{method:'POST',body:{
        account:accountId,use_case:{type:'account_onboarding',account_onboarding:{
          configurations:['merchant'],return_url:returnUrl,refresh_url:returnUrl
        }}
      }});
      if(result.account!==accountId||!esEnlaceStripe(result.url))fail('STRIPE_PROTOCOLO','Stripe no proporcionó un enlace válido.');
      return result.url;
    }
  };
}
