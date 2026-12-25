// SCaD Asistente IA · Administrador SYS · E06 · v0.1.3
// Solo administración institucional; no acceso EO, no métodos de chat, no activación.
import wixData from 'wix-data';
import { currentMember } from 'wix-members-backend';
import { webMethod, Permissions } from 'wix-web-module';
import { C, canReadUnit } from 'backend/scadIaCore';
import { getConfig } from 'backend/scadIaStore';
import { resolveGestionIaContext } from 'backend/scadIaContext';
import { runGestionPilot } from 'backend/scadIaEngine';

const ROLE_ID='34b43339-9a32-4c26-822f-efbd7385bc9b';
const READ={suppressAuth:true,consistentRead:true}, WRITE={suppressAuth:true};
const STATES=['DRAFT','REVIEW','PUBLISHED','RETIRED'];
const ACCESSES=['PUBLIC','AUTHENTICATED','ROLE'];
const ROLES=['GESTION_ADM','GESTION_CLIENTE','GESTION_EJECUTIVO','GESTION_OPERACION'];
const clean=v=>typeof v==='string'?v.trim():'';
function error(code,message){throw Object.assign(new Error(message),{code,iaSafe:true});}
function text(v,min,max){const t=clean(v);if(t.length<min||t.length>max)error('INVALID_FIELD','Revisa los campos obligatorios y su extensión.');return t;}
async function requireAdmin(){
  const [member,roles]=await Promise.all([currentMember.getMember(),currentMember.getRoles()]);
  if(!member?._id||!(roles||[]).some(r=>r?._id===ROLE_ID||r?.title==='Admin'))
    error('SYS_ADMIN_REQUIRED','Se requiere administración institucional de SCaD.');
  return member._id;
}
async function executeAdmin(input,fn){
  try {const actor=await requireAdmin();return {ok:true,...await fn(input||{},actor)};}
  catch(e){if(!(e?.iaSafe||e?.iaPilotSafe))console.error('SCAD_IA_ADMIN | backend',e);return {ok:false,code:(e?.iaSafe||e?.iaPilotSafe)?e.code:'IA_ADMIN_ERROR',mensaje:(e?.iaSafe||e?.iaPilotSafe)?e.message:'No fue posible completar la operación en el backend.'};}
}
async function appByKey(value){
  const key=text(value,1,128);
  const r=await wixData.query('MNS_Apps').eq('appKey',key).eq('activo',true).limit(2).find(READ);
  if(r.items.length!==1)error('APP_INVALID','Aplicación no disponible o ambigua.');
  return r.items[0];
}
async function configFor(key){
  const r=await wixData.query(C.config).eq('appKey',key).limit(2).find(READ);
  if(r.items.length>1)error('CONFIG_AMBIGUOUS','La configuración tiene registros duplicados.');
  return r.items[0]||null;
}
function listRow(u){return {_id:u._id,appKey:u.appKey,title:u.title,topic:u.topic,body:u.body,keywords:u.keywords||[],access:u.access,roles:u.roles||[],status:u.status,source:u.source,sourceVersion:u.sourceVersion,revisionNumber:u.revisionNumber||1};}
async function iaAdminAppsImpl(){
  const r=await wixData.query('MNS_Apps').eq('activo',true).ascending('nombre').limit(100).find(READ);
  const counts=new Map();for(const a of r.items){const k=clean(a.appKey);if(k)counts.set(k,(counts.get(k)||0)+1);}
  const items=r.items.filter(a=>clean(a.appKey)&&counts.get(a.appKey)===1&&clean(a.nombre)).map(a=>({appKey:a.appKey,nombre:a.nombre}));
  const order=['GESTION','TVD','CPC','GYM'];items.sort((a,b)=>(order.indexOf(a.nombre)<0?99:order.indexOf(a.nombre))-(order.indexOf(b.nombre)<0?99:order.indexOf(b.nombre))||a.nombre.localeCompare(b.nombre));
  return {items, apiVersion:"0.1.3"};
}
async function iaAdminListImpl(input){
  const app=await appByKey(input.appKey), q=clean(input.search).slice(0,120), status=clean(input.status);
  const offset=Number.isInteger(input.offset)&&input.offset>=0?Math.min(input.offset,100000):0;
  let query=wixData.query(C.units).eq('appKey',app.appKey);
  if(STATES.includes(status))query=query.eq('status',status);
  if(q)query=query.and(wixData.query(C.units).contains('title',q).or(wixData.query(C.units).contains('topic',q)).or(wixData.query(C.units).contains('body',q)));
  const [r,cfg,...counts]=await Promise.all([query.descending('_updatedDate').skip(offset).limit(30).find(READ),configFor(app.appKey),...STATES.map(s=>wixData.query(C.units).eq('appKey',app.appKey).eq('status',s).count(READ))]);
  return {items:r.items.map(listRow),total:r.totalCount,offset,counts:Object.fromEntries(STATES.map((s,i)=>[s,counts[i]])),enabled:cfg?.enabled===true};
}
function unitInput(input,app){
  const access=clean(input.access);
  if(!ACCESSES.includes(access))error('INVALID_ACCESS','Selecciona un alcance válido.');
  const roles=access==='ROLE'?[...new Set(Array.isArray(input.roles)?input.roles:[])]:[];
  if(access==='ROLE'&&(app.nombre!=='GESTION'||!roles.length||roles.some(x=>!ROLES.includes(x))))
    error('INVALID_ROLES','Selecciona perfiles autorizados de GESTIÓN.');
  return {appKey:app.appKey,title:text(input.title,3,180),topic:text(input.topic,2,100),body:text(input.body,10,12000),access,roles,keywords:[...new Set((Array.isArray(input.keywords)?input.keywords:[]).map(clean).filter(x=>x&&x.length<=80))].slice(0,30),source:text(input.source,3,300),sourceVersion:text(input.sourceVersion,1,120)};
}
async function unitFor(key,id,revision){
  const u=await wixData.get(C.units,text(id,1,128),READ);
  if(!u||u.appKey!==key)error('UNIT_NOT_FOUND','Unidad no encontrada en esta aplicación.');
  if(!Number.isInteger(revision)||revision!==(u.revisionNumber||1))error('STALE','La unidad cambió. Actualiza el listado.');
  return u;
}
async function iaAdminSaveImpl(input){
  const app=await appByKey(input.appKey), fields=unitInput(input,app);
  if(!input._id){const u=await wixData.insert(C.units,{...fields,status:'DRAFT',revisionNumber:1},WRITE);return{unit:listRow(u)};}
  const prev=await unitFor(app.appKey,input._id,input.revisionNumber);
  // Edición de contenido siempre vuelve a borrador y no entra a recuperación IA.
  const u=await wixData.update(C.units,{...prev,...fields,status:'DRAFT',revisionNumber:(prev.revisionNumber||1)+1,reviewedAt:null,reviewedBy:''},WRITE);
  return {unit:listRow(u)};
}
async function iaAdminTransitionImpl(input,actor){
  const app=await appByKey(input.appKey),prev=await unitFor(app.appKey,input._id,input.revisionNumber);
  const target=clean(input.status),allowed={DRAFT:['REVIEW'],REVIEW:['DRAFT','PUBLISHED'],PUBLISHED:['RETIRED'],RETIRED:['DRAFT']};
  if(!(allowed[prev.status]||[]).includes(target))error('INVALID_TRANSITION','Transición de estado no permitida.');
  if(target==='PUBLISHED')unitInput(prev,app);
  const u=await wixData.update(C.units,{...prev,status:target,revisionNumber:(prev.revisionNumber||1)+1,reviewedAt:target==='PUBLISHED'?new Date():null,reviewedBy:target==='PUBLISHED'?actor:''},WRITE);
  return {unit:listRow(u)};
}
async function iaAdminOverviewImpl(input){
  const app=await appByKey(input.appKey), cfg=await configFor(app.appKey);
  const [pending,queries]=await Promise.all([wixData.query(C.cases).eq('appKey',app.appKey).ne('status','RESOLVED').count(READ),wixData.query(C.usage).eq('appKey',app.appKey).count(READ)]);
  return{enabled:cfg?.enabled===true,historyEnabled:cfg?.historyEnabled===true,whatsapp:cfg?.whatsapp||'',email:cfg?.email||'',monthlyBudgetUsd:cfg?.monthlyBudgetUsd??null,pending,queries};
}
// Prueba real de integración de los tres módulos, sin escribir datos ni llamar a un proveedor.
async function iaAdminHealthImpl(){
  const ctx=await resolveGestionIaContext('');
  let blocked=false;try{await getConfig(ctx);}catch(e){if(e?.code==='ASSISTANT_DISABLED')blocked=true;else throw e;}
  return {checks:{publicContext:ctx.access==='PUBLIC',disabled:blocked,crossAppDenied:!canReadUnit(ctx,{appKey:'OTHER',status:'PUBLISHED',access:'PUBLIC'}),draftDenied:!canReadUnit(ctx,{appKey:ctx.appKey,status:'DRAFT',access:'PUBLIC'})}};
}

// Métodos públicos declarados explícitamente con callbacks async literales.
export const iaAdminApps = webMethod(Permissions.SiteMember, async (input = {}) => {
  return await executeAdmin(input, iaAdminAppsImpl);
});
export const iaAdminList = webMethod(Permissions.SiteMember, async (input = {}) => {
  return await executeAdmin(input, iaAdminListImpl);
});
export const iaAdminSave = webMethod(Permissions.SiteMember, async (input = {}) => {
  return await executeAdmin(input, iaAdminSaveImpl);
});
export const iaAdminTransition = webMethod(Permissions.SiteMember, async (input = {}) => {
  return await executeAdmin(input, iaAdminTransitionImpl);
});
export const iaAdminOverview = webMethod(Permissions.SiteMember, async (input = {}) => {
  return await executeAdmin(input, iaAdminOverviewImpl);
});
export const iaAdminHealth = webMethod(Permissions.SiteMember, async (input = {}) => {
  return await executeAdmin(input, iaAdminHealthImpl);
});

// Prueba restringida; solo el administrador institucional y GESTIÓN.
export const iaAdminPilot = webMethod(Permissions.SiteMember, async (input = {}) => {
  return await executeAdmin(input, async data => {
    const app = await appByKey(data.appKey);
    if (app.nombre !== "GESTION") error("PILOT_APP_INVALID","La prueba del motor solo está disponible en GESTIÓN.");
    return await runGestionPilot(data);
  });
});
