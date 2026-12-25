// SCaD Asistente IA · E04 · v0.1.0 · Wix Velo backend privado
// No webMethod, sin HTTP functions, sin llamada IA, sin permiso público.
// Los llamadores deben autenticar y resolver el contexto APP en servidor.
import wixData from 'wix-data';
import { C, validateContext, validatedConfig, canReadUnit, ownConversation, makeConversation, makeMessage, makeCase } from 'backend/scadIaCore';
const readOpts={suppressAuth:true,consistentRead:true};
const writeOpts={suppressAuth:true};
const deny=()=>{throw Object.assign(new Error('CONVERSATION_DENIED'),{code:'CONVERSATION_DENIED'});};
async function knownApp(ctx) {
  const v=validateContext(ctx);
  const r=await wixData.query('MNS_Apps').eq('appKey',v.appKey).eq('activo',true).limit(2).find(readOpts);
  if(r.items.length!==1) throw new Error('APP_INVALID');
  return v;
}
export async function getConfig(trustedCtx) {
  const ctx=await knownApp(trustedCtx);
  const result=await wixData.query(C.config).eq('appKey',ctx.appKey).limit(2).find(readOpts);
  return validatedConfig(ctx,result.items);
}
// Candidate pages only within the approved APP + state + access; recheck every returned row.
// Retrieval ranking, token budgets and model calls belong to E06.
export async function listPublishedCandidates(trustedCtx) {
  const ctx=await knownApp(trustedCtx);await getConfig(ctx);
  const accesses=ctx.access==='PUBLIC'?['PUBLIC']:['PUBLIC','AUTHENTICATED','ROLE'];
  let query=wixData.query(C.units).eq('appKey',ctx.appKey).eq('status','PUBLISHED').hasSome('access',accesses).limit(100);
  const result=await query.find(readOpts);
  return result.items.filter(u=>canReadUnit(ctx,u)).map(u=>({_id:u._id,title:u.title,topic:u.topic,body:u.body,keywords:u.keywords||[],sourceVersion:u.sourceVersion}));
}
async function getOwned(ctx,id) {
  const cfg=await getConfig(ctx);
  if(cfg.historyEnabled!==true||ctx.access!=='AUTHENTICATED')deny();
  const r=await wixData.query(C.conversations).eq('_id',id).eq('appKey',ctx.appKey).eq('principalId',ctx.principalId).limit(1).find(readOpts);
  if(!ownConversation(ctx,r.items[0]))deny();
  return {row:r.items[0],cfg};
}
export async function createConversation(trustedCtx) {
  const ctx=validateContext(trustedCtx),cfg=await getConfig(ctx);
  return wixData.insert(C.conversations,makeConversation(ctx,cfg),writeOpts);
}
export async function listMessages(trustedCtx,conversationId) {
  const ctx=validateContext(trustedCtx);await getOwned(ctx,conversationId);
  const r=await wixData.query(C.messages).eq('appKey',ctx.appKey).eq('conversationId',conversationId)
      .gt('expiresAt',new Date()).ascending('_createdDate').limit(100).find(readOpts);
  return r.items.map(m=>({_id:m._id,role:m.role,body:m.body,outcome:m.outcome,rating:m.rating}));
}
export async function appendMessage(trustedCtx,conversationId,data) {
  const ctx=validateContext(trustedCtx),{row,cfg}=await getOwned(ctx,conversationId);
  return wixData.insert(C.messages,makeMessage(ctx,row,cfg,data),writeOpts);
}
export async function recordDeficiency(trustedCtx,data) {
  const ctx=validateContext(trustedCtx);await getConfig(ctx);
  // No anonymous stored conversation or client-provided IDs; minimized question only.
  // Redaction and rate limits must be provided by the caller before opening endpoints.
  return wixData.insert(C.cases,makeCase(ctx,data),writeOpts);
}
// Metering table exists; reservation/atomic concurrency, pricing and enforcement in E06.
// Expiry is enforced at read; scheduled physical deletion remains required before launch.
