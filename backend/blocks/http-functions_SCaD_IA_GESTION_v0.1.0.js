// SCaD Asistente IA E07 · v0.1.0 · añadir a http-functions.js sin quitar otras funciones.
import { response as iaGestionResponse } from 'wix-http-functions';
import { runGestionAssistant } from 'backend/scadIaEngine';

const IA_GESTION_ORIGIN='https://gestion.scad.mx';
function iaGestionReply(status,body){
 return iaGestionResponse({status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',
  'Access-Control-Allow-Origin':IA_GESTION_ORIGIN,'Access-Control-Allow-Methods':'POST, OPTIONS',
  'Access-Control-Allow-Headers':'Content-Type, Authorization','Vary':'Origin'},body:JSON.stringify(body)});
}
export function options_scadIaGestion(request){
 if(request.headers.origin!==IA_GESTION_ORIGIN)return iaGestionReply(403,{ok:false});
 return iaGestionReply(200,{ok:true});
}
export async function post_scadIaGestion(request){
 if(request.headers.origin!==IA_GESTION_ORIGIN)return iaGestionReply(403,{ok:false});
 try{
  const auth=request.headers.authorization;
  const match=typeof auth==='string'?/^Bearer ([^\s]+)$/.exec(auth):null;
  if(auth!==undefined&&!match)return iaGestionReply(401,{ok:false,mensaje:'Inicia sesión nuevamente.'});
  const raw=await request.body.text();
  if(raw.length>6000)return iaGestionReply(400,{ok:false,mensaje:'Consulta demasiado extensa.'});
  let input;try{input=JSON.parse(raw);}catch(_){return iaGestionReply(400,{ok:false,mensaje:'Consulta inválida.'});}
  if(!input||!['status','ask'].includes(input.action))return iaGestionReply(400,{ok:false,mensaje:'Operación inválida.'});
  const result=await runGestionAssistant({action:input.action,question:input.question,previousQuestion:input.previousQuestion},match?match[1]:'');
  return iaGestionReply(200,{ok:true,...result});
 }catch(e){
  if(['AUTH_REQUIRED','CONTEXT_AMBIGUOUS'].includes(e?.code))return iaGestionReply(401,{ok:false,mensaje:'Tu sesión no es válida. Inicia sesión nuevamente.'});
  if(e?.code==='QUESTION_INVALID')return iaGestionReply(400,{ok:false,mensaje:e.message});
  if(e?.code==='PILOT_BUDGET'||e?.code==='PILOT_LOCKED')return iaGestionReply(429,{ok:false,mensaje:'El asistente alcanzó un límite temporal. Intenta más tarde.'});
  console.warn('SCAD_IA_GESTION | operación no completada');
  return iaGestionReply(503,{ok:false,mensaje:'El asistente no está disponible por el momento.'});
 }
}
