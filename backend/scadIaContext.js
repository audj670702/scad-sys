// SCaD · ASISTENTE IA · E04 v0.1.0
// Adaptador PRIVADO. No webMethod; no acepta app, memberId, roles ni EO del cliente.
// Piloto GESTION: identidad basada en token SYS vigente y membresía operativa real.
import wixData from 'wix-data';
import { verifyNexusToken } from 'backend/nexusAuth';
import { validateContext } from 'backend/scadIaCore';

const APP='GESTION';
const READ={suppressAuth:true,consistentRead:true};
const clean=v=>typeof v==='string'?v.trim():'';
const upper=v=>clean(v).slice(0,30).toUpperCase();
const refId=v=>typeof v==='string'?v:clean(v?._id);
const fail=code=>{throw Object.assign(new Error(code),{code});};
async function rows(q){
  let r=await q.limit(100).find(READ), all=[...r.items];
  while(r.hasNext()){
    r=await r.next();
    all.push(...r.items);
    if(all.length>1000)fail('CONTEXT_AMBIGUOUS');
  }
  return all;
}
async function appKey(){
  const r=await wixData.query('MNS_Apps').eq('nombre',APP).eq('activo',true).limit(2).find(READ);
  if(r.items.length!==1||!clean(r.items[0].appKey))fail('APP_INVALID');
  return clean(r.items[0].appKey);
}
async function resolveMembership(memberId,eoToken){
  const users=await rows(wixData.query('SCaD_USR').eq('memberId',memberId).eq('app',APP).eq('activo',true));
  if(!users.length)fail('AUTH_REQUIRED');
  const contexts=[...new Set(users.map(u=>clean(u.enteOperador)).filter(Boolean))];
  if(!contexts.length)fail('AUTH_REQUIRED');
  const eos=await rows(wixData.query('SCaD_EO').eq('app',APP).eq('activo',true).hasSome('codigoContexto',contexts));
  const candidates=users.flatMap(usr=>eos.filter(eo=>clean(eo.codigoContexto)===clean(usr.enteOperador)).map(eo=>({usr,eo})));
  const tokenEO=clean(eoToken);
  const matches=tokenEO?candidates.filter(({usr,eo})=>clean(usr.enteOperador)===tokenEO||clean(eo.codigoEO)===tokenEO):candidates;
  // Más estricto que GESTION: token EO explícito que no coincide nunca cambia de contexto.
  if(matches.length!==1)fail('AUTH_REQUIRED');
  const {usr,eo}=matches[0];
  const roles=(Array.isArray(usr.roles)?usr.roles:[]).map(upper).filter(Boolean);
  const catalogs=await rows(wixData.query('GES_Catalogos').eq('eoId',clean(eo._id)).eq('catalogo','ROL_MODO'));
  const modes=new Map();
  for(const item of catalogs){
    const role=upper(item.clave),mode=upper(item.etiqueta);
    if(item.activo!==false&&['CLIENTE','EJECUTIVO'].includes(mode)){
      if(modes.has(role)&&modes.get(role)!==mode)fail('CONTEXT_AMBIGUOUS');
      modes.set(role,mode);
    }
  }
  const admin=refId(eo.admPrincipal)===clean(usr._id)||refId(eo.admSys)===clean(usr._id)||roles.includes('ADM');
  const mode=admin?'ADM':roles.some(r=>modes.get(r)==='CLIENTE')?'CLIENTE':roles.some(r=>modes.get(r)==='EJECUTIVO')?'EJECUTIVO':'OPERACION';
  if(!clean(eo._id)||!clean(usr._id))fail('AUTH_REQUIRED');
  return {mode,eoId:clean(eo._id)};
}
// El futuro endpoint de GESTION llamará a esta función con su token, NO con un contexto construido por cliente.
export async function resolveGestionIaContext(rawToken=''){
  if(typeof rawToken!=='string'||rawToken.length>8192)fail('AUTH_REQUIRED');
  const key=await appKey();
  if(!rawToken.trim())return validateContext({appKey:key,access:'PUBLIC'});
  const token=await verifyNexusToken(rawToken.trim(),{app:APP});
  if(!token?.ok||!clean(token.memberId))fail('AUTH_REQUIRED');
  const memberId=clean(token.memberId),{mode,eoId}=await resolveMembership(memberId,token.eo);
  // Historial aislado también por contexto/rol. No se pasa información particular de la EO al modelo.
  const principalId=[memberId,eoId,mode].join(':');
  return validateContext({appKey:key,access:'AUTHENTICATED',principalId,roles:['GESTION_'+mode]});
}
