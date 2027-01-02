// SCaD SYS · pagos de EO · Stripe Connect V2 · v0.1.2 (vinculación TEST/LIVE; sin cargos)
export const API_VERSION='2026-12-16.endive';
export const STRIPE_SECRET_NAME='SCAD_STRIPE_TEST_SECRET';
export const STRIPE_LIVE_SECRET_NAME='SCAD_STRIPE_LIVE_SECRET';
export const esCuenta=id=>typeof id==='string'&&/^acct_[A-Za-z0-9]+$/.test(id);
export const esEnlaceStripe=value=>{
  try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&['accounts.stripe.com','connect.stripe.com'].includes(u.hostname);}catch{return false;}
};
function fail(code,message){const e=new Error(message);e.code=code;throw e;}
export function crearStripeConnect({fetch,getSecret,entorno}){
  if(!['TEST','LIVE'].includes(entorno))fail('STRIPE_ENTORNO','Entorno de Stripe inválido.');
  const live=entorno==='LIVE',secretName=live?STRIPE_LIVE_SECRET_NAME:STRIPE_SECRET_NAME;
  const keyPattern=live?/^(sk|rk)_live_[A-Za-z0-9_]+$/:/^(sk|rk)_test_[A-Za-z0-9_]+$/;
  const noConfig=live?'STRIPE_REAL_NO_CONFIGURADO':'STRIPE_PRUEBA_NO_CONFIGURADO';
  async function key(){
    let k;try{k=await getSecret(secretName);}catch{}
    if(typeof k!=='string'||!keyPattern.test(k))fail(noConfig,live?'La conexión real aún no está disponible. Contacta a SCaD.':'La conexión de prueba no está disponible. Contacta a SCaD.');
    return k;
  }
  async function request(path,{method='GET',body,idempotency}={}){
    const headers={'Authorization':'Bearer '+await key(),'Stripe-Version':API_VERSION,'Content-Type':'application/json'};
    if(idempotency)headers['Idempotency-Key']=idempotency;
    let r;try{r=await fetch('https://api.stripe.com/v2/core/'+path,{method,headers,...(body?{body:JSON.stringify(body)}:{})});}catch{fail('STRIPE_RED','No se pudo comunicar con Stripe. Intenta nuevamente.');}
    if(!r.ok)fail('STRIPE_PROVEEDOR','Stripe no completó la operación. Revisa la conexión o inténtalo nuevamente.');
    let obj;try{obj=await r.json();}catch{fail('STRIPE_PROTOCOLO','Respuesta de Stripe inválida.');}
    if(obj?.livemode!==live)fail('STRIPE_ENTORNO','Se rechazó una respuesta de un entorno distinto del solicitado.');
    return obj;
  }
  return {
    async disponible(){try{await key();return true;}catch{return false;}},
    async crearCuenta({nombre,referencia}){
      const data=await request('accounts',{method:'POST',idempotency:'SCAD-PAGOS-'+entorno+'-'+referencia,body:{
        display_name:nombre,identity:{country:'MX'},dashboard:'full',
        defaults:{responsibilities:{fees_collector:'stripe',losses_collector:'stripe'}},
        configuration:{merchant:{capabilities:{card_payments:{requested:true}}}},
        metadata:{scad_reference:referencia}
      }});
      if(!esCuenta(data.id))fail('STRIPE_PROTOCOLO','Stripe no proporcionó una cuenta válida.');
      return data.id;
    },
    async estado(accountId,referencia){
      if(!esCuenta(accountId))fail('STRIPE_INTEGRIDAD','Referencia de cuenta inválida.');
      const q='?include%5B0%5D=configuration.merchant&include%5B1%5D=defaults'+(live?'&include%5B2%5D=requirements':'');
      const data=await request('accounts/'+accountId+q);
      if(data.id!==accountId||(live&&(!referencia||data.metadata?.scad_reference!==referencia)))fail('STRIPE_INTEGRIDAD','La referencia de cuenta no coincide.');
      const caps=data.configuration?.merchant?.capabilities;
      const resp=data.defaults?.responsibilities;
      const modelo=data.dashboard==='full'&&resp?.fees_collector==='stripe'&&resp?.losses_collector==='stripe';
      if(!modelo)fail('STRIPE_MODELO','La cuenta no coincide con el modelo de cobros directos de SCaD.');
      const tarjeta=caps?.card_payments?.status==='active';
      // Payout status may be unavailable during onboarding; do not equate with ready to receive funds.
      const depositos=caps?.stripe_balance?.payouts?.status==='active';
      // Only expose boolean capabilities and pending status; never return verification documents or account details.
      const pendientes=live&&(
        ['currently_due','past_due'].includes(data.requirements?.summary?.minimum_deadline?.status)||
        (Array.isArray(data.requirements?.entries)&&data.requirements.entries.some(r=>['currently_due','past_due'].includes(r?.minimum_deadline?.status)))
      );
      const verificada=tarjeta&&depositos&&!pendientes;
      return {tarjeta,depositos,estado:verificada?(live?'VERIFICADA':'VERIFICADA_PRUEBA'):'PENDIENTE_VERIFICACION'};
    },
    async enlace(accountId,returnUrl){
      if(!esCuenta(accountId))fail('STRIPE_INTEGRIDAD','Referencia de cuenta inválida.');
      const result=await request('account_links',{method:'POST',body:{
        account:accountId,use_case:{type:'account_onboarding',account_onboarding:{
          return_url:returnUrl,refresh_url:returnUrl
        }}
      }});
      if(result.account!==accountId||!esEnlaceStripe(result.url))fail('STRIPE_PROTOCOLO','Stripe no proporcionó un enlace válido.');
      return result.url;
    }
  };
}

// Legacy pilot API remains explicitly restricted to TEST.
export const crearStripeSandbox=({fetch,getSecret})=>crearStripeConnect({fetch,getSecret,entorno:'TEST'});
