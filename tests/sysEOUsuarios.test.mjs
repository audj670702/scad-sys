import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const src=fs.readFileSync(new URL('../backend/sys.web.js',import.meta.url),'utf8');
const section=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
const code=section('function isSilentEOUser(', '// EO · IDENTIDAD PÚBLICA DE LA COMUNIDAD')
  .replaceAll('export const ','const ')+
  section('function normalizeUsrRoles(', 'function normalizeCodigoEO(')+
  'globalThis.api={sysListEOUsers,sysSetEOUserRoles,sysSetEOUserActive,sysSetEOUserCodeAccess,sysGetEORoleLabels,sysSaveEORoleLabels};';
function setup(app='VEN',principal=false,same=false){
 const eo={app,activo:true,codigoContexto:'ctx',limiteRoles:5,admPrincipal:'p',admSys:same?{_id:'p'}:{_id:'s'}};
 const rows=[{_id:'p',app,enteOperador:'ctx',roles:['USU','ADM'],activo:true},{_id:'s',app,enteOperador:'ctx',roles:['USU','ADM'],activo:true},{_id:'u',app,enteOperador:'ctx',roles:['USU'],activo:true},{_id:'a',app,enteOperador:'ctx',roles:['USU','ADM'],activo:true},{_id:'other',app,enteOperador:'elsewhere',roles:['USU'],activo:true}];
 const writes=[];
 const ctx={ok:true,eo,app,esAdmPrincipal:principal};
 const wixData={query:()=>{let items=[...rows];const q={eq(k,v){items=items.filter(r=>r[k]===v);return q},ascending(){return q},limit(){return q},async find(){return {items:structuredClone(items)}}};return q},get:async(_c,id)=>structuredClone(rows.find(r=>r._id===id)),update:async(_c,u)=>{writes.push(structuredClone(u));return u}};
 const vmCtx={webMethod:(_,fn)=>fn,Permissions:{SiteMember:'member'},CMS_EO:'EO',CMS_USR:'USR',clean:v=>String(v??'').trim(),token:v=>String(v??'').trim().toUpperCase(),normalizeCodigoEO:v=>v,referenceId:v=>typeof v==='string'?v:v?._id||v?.id||'',wixData,requireScadOrEOAdmin:async()=>({ok:true}),scadRequireEOAdmin:async()=>ctx,findEOByCode:async()=>eo};
 vm.createContext(vmCtx);vm.runInContext(code,vmCtx);
 const args=(usrId,p={})=>({app,codigoEO:'EO001',usrId,...p});
 return {api:vmCtx.api,args,writes,eo};
}
test('listado ordinario omite admSYS por referencia, mantiene principal y separa EO',async()=>{
 let {api,args}=setup();let r=await api.sysListEOUsers(args(''));
 assert.equal(r.ok,true);assert.equal(r.items.some(x=>x.id==='s'),false);assert.equal(r.items.find(x=>x.id==='p').esAdmPrincipal,true);assert.equal(r.items.some(x=>x.id==='other'),false);
 ({api,args}=setup('VEN',true,true));r=await api.sysListEOUsers(args(''));assert.equal(r.items.find(x=>x.id==='p').esAdmSys,true);
});
test('admSYS queda protegido incluso con solicitud directa de roles, estado o acceso',async()=>{
 const {api,args,writes}=setup('VEN',true);
 for(const [fn,p] of [[api.sysSetEOUserRoles,{roles:['USU','ADM','PDV']}],[api.sysSetEOUserActive,{activo:false}],[api.sysSetEOUserCodeAccess,{activoCodigo:false}]])assert.equal((await fn(args('s',p))).code,'ADM_SYS_PROTECTED');
 assert.equal(writes.length,0);
});
test('ADM delegado no concede ni retira ADM; admPrincipal sí',async()=>{
 const a=setup(),p=setup('VEN',true);
 assert.equal((await a.api.sysSetEOUserRoles(a.args('u',{roles:['USU','ADM']}))).code,'ADM_PRINCIPAL_REQUIRED');
 assert.equal((await a.api.sysSetEOUserRoles(a.args('a',{roles:['USU']}))).code,'ADM_PRINCIPAL_REQUIRED');
 assert.equal(a.writes.length,0);
 const r=await p.api.sysSetEOUserRoles(p.args('u',{roles:['ADM']}));assert.equal(r.ok,true);assert.deepEqual(Array.from(r.user.roles),['USU','ADM']);
 assert.equal((await p.api.sysSetEOUserRoles(p.args('p',{roles:['USU']}))).code,'ADM_PRINCIPAL_PROTECTED');
});
test('PDV nativo sólo en VEN, no consume roles A-Z ni etiqueta editable y no cambia ADM',async()=>{
 const {api,args}=setup();const r=await api.sysGetEORoleLabels(args(''));
 assert.deepEqual(Array.from(r.rolesNativos),['PDV']);assert.deepEqual(Array.from(r.roles),['A','B','C']);
 assert.equal((await api.sysSaveEORoleLabels(args('',{etiquetas:{PDV:'Otro'}}))).ok,false);
 const x=await api.sysSetEOUserRoles(args('a',{roles:['ADM','PDV','A']}));assert.deepEqual(Array.from(x.user.roles),['USU','ADM','PDV','A']);
 const y=setup('GESTION',true);assert.equal((await y.api.sysSetEOUserRoles(y.args('u',{roles:['PDV']}))).code,'ROL_NO_DISPONIBLE');
});
