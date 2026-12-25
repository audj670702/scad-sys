// SCaD Asistente IA · E04 · v0.1.0 · módulo privado, sin webMethod
// El contexto solo puede provenir del adaptador SYS verificado en servidor.
// NO exponer estas funciones directamente en endpoints ni aceptar contexto del cliente.
export const C = Object.freeze({
  config:'SCaD_IA_Config',units:'SCaD_IA_Conocimiento',conversations:'SCaD_IA_Conversaciones',
  messages:'SCaD_IA_Mensajes',cases:'SCaD_IA_Atencion',usage:'SCaD_IA_Consumo'
});
const fail = code => { throw Object.assign(new Error(code),{code}); };
const str = (value,max) => {
  if(typeof value!=='string'||!value.trim()||value.length>max) fail('INVALID_TEXT');
  return value.trim();
};
const safeKey = value => str(value,128);
export function validateContext(ctx) {
  if(!ctx || typeof ctx!=='object') fail('CONTEXT_REQUIRED');
  const appKey=safeKey(ctx.appKey);
  if(ctx.access==='PUBLIC') return Object.freeze({appKey,access:'PUBLIC',principalId:null,roles:[]});
  if(ctx.access!=='AUTHENTICATED') fail('ACCESS_INVALID');
  const principalId=safeKey(ctx.principalId);
  return Object.freeze({appKey,access:'AUTHENTICATED',principalId,roles:Array.isArray(ctx.roles)?ctx.roles.filter(r=>typeof r==='string'&&r.length<=128):[]});
}
export function canReadUnit(raw,u) {
  const ctx=validateContext(raw);
  if(!u||u.appKey!==ctx.appKey||u.status!=='PUBLISHED')return false;
  if(u.access==='PUBLIC')return true;
  if(ctx.access!=='AUTHENTICATED')return false;
  if(u.access==='AUTHENTICATED')return true;
  if(u.access==='ROLE')return Array.isArray(u.roles)&&u.roles.length>0&&u.roles.some(r=>ctx.roles.includes(r));
  return false;
}
export function ownConversation(raw,row,now=new Date()) {
  const ctx=validateContext(raw);
  if(ctx.access!=='AUTHENTICATED'||!row||row.appKey!==ctx.appKey||row.principalId!==ctx.principalId||row.access!=='AUTHENTICATED'||row.status!=='ACTIVE')return false;
  const expires=new Date(row.expiresAt);
  return Number.isFinite(expires.getTime())&&expires>now;
}
const num=(v,min,max,integer=false)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max&&(!integer||Number.isInteger(v));
export function validatedConfig(raw,rows) {
  const ctx=validateContext(raw);
  if(!Array.isArray(rows)||rows.length!==1||rows[0].appKey!==ctx.appKey||rows[0].enabled!==true)fail('ASSISTANT_DISABLED');
  const x=rows[0];
  if(!num(x.dailySessionLimit,1,10000,true)||!num(x.monthlyBudgetUsd,0.01,100000)||
     !num(x.maxInputChars,1,20000,true)||!num(x.maxOutputTokens,1,10000,true)||
     (x.historyEnabled===true&&!num(x.retentionDays,1,365,true)))fail('CONFIG_INCOMPLETE');
  return x;
}
export function inputText(config,value){return str(value,config.maxInputChars);}
export function makeConversation(raw,config,now=new Date()) {
  const ctx=validateContext(raw);
  if(ctx.access!=='AUTHENTICATED'||config.historyEnabled!==true)fail('HISTORY_DISABLED');
  if(!num(config.retentionDays,1,365,true))fail('CONFIG_INCOMPLETE');
  return {appKey:ctx.appKey,principalId:ctx.principalId,access:'AUTHENTICATED',title:'Nueva conversación',status:'ACTIVE',lastActivity:now,expiresAt:new Date(now.getTime()+config.retentionDays*86400000)};
}
export function makeMessage(raw,conversation,config,data,now=new Date()){
  const ctx=validateContext(raw);
  if(!ownConversation(ctx,conversation,now))fail('CONVERSATION_DENIED');
  if(!['USER','ASSISTANT'].includes(data.role))fail('ROLE_INVALID');
  const body=str(data.body,data.role==='USER'?config.maxInputChars:40000);
  return {appKey:ctx.appKey,conversationId:safeKey(conversation._id),role:data.role,body,
    sourceIds:data.role==='ASSISTANT'&&Array.isArray(data.sourceIds)?data.sourceIds.map(safeKey).slice(0,30):[],
    outcome:data.role==='ASSISTANT'&&['ANSWERED','UNRESOLVED'].includes(data.outcome)?data.outcome:'',
    expiresAt:new Date(conversation.expiresAt)};
}
export function makeCase(raw,data){
  const ctx=validateContext(raw);
  if(!['UNRESOLVED','NEGATIVE','HUMAN'].includes(data.reason))fail('REASON_INVALID');
  if(data.sharedText||data.consentAt||data.channel)fail('HANDOFF_REQUIRES_SEPARATE_CONSENT');
  return {appKey:ctx.appKey,question:str(data.question,2000),reason:data.reason,
    status:'PENDING',sourceIds:Array.isArray(data.sourceIds)?data.sourceIds.map(safeKey).slice(0,30):[]};
}
