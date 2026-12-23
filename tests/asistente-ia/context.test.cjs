const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
let code=fs.readFileSync(__dirname+'/../../backend/scadIaContext.js','utf8').replace(/^import .*\n/gm,'').replace('export async function resolveGestionIaContext','async function resolveGestionIaContext');
const sets={MNS_Apps:[{nombre:'GESTION',activo:true,appKey:'A'}],SCaD_USR:[{_id:'u',memberId:'m',app:'GESTION',activo:true,enteOperador:'E1',roles:['R']}],SCaD_EO:[{_id:'e',app:'GESTION',activo:true,codigoContexto:'E1',codigoEO:'EO001'}],GES_Catalogos:[{eoId:'e',catalogo:'ROL_MODO',clave:'R',etiqueta:'CLIENTE'}]};
function query(name){let result=sets[name]||[];return {eq(k,v){result=result.filter(x=>x[k]===v);return this},hasSome(k,a){result=result.filter(x=>a.includes(x[k]));return this},limit(n){result=result.slice(0,n);return this},async find(){return{items:result,hasNext:()=>false}}}}
const c=vm.createContext({wixData:{query},verifyNexusToken:async(t,o)=>t==='valid'&&o.app==='GESTION'?{ok:true,memberId:'m',eo:'EO001'}:t==='wrongEO'?{ok:true,memberId:'m',eo:'NO'}:{ok:false},validateContext:x=>x});
vm.runInContext(code,c);
const f=t=>c.resolveGestionIaContext(t);
(async()=>{
assert.equal((await f('')).access,'PUBLIC');
assert.equal((await f('valid')).roles[0],'GESTION_CLIENTE');
assert.equal((await f('valid')).principalId,'m:e:CLIENTE');
await assert.rejects(f('bad'),/AUTH_REQUIRED/);
await assert.rejects(f('wrongEO'),/AUTH_REQUIRED/);
sets.SCaD_USR[0].activo=false;await assert.rejects(f('valid'),/AUTH_REQUIRED/);
sets.SCaD_USR[0].activo=true;sets.SCaD_EO[0].admPrincipal='u';assert.equal((await f('valid')).roles[0],'GESTION_ADM');
sets.MNS_Apps.push({...sets.MNS_Apps[0]});await assert.rejects(f(''),/APP_INVALID/);
console.log('8 comprobaciones superadas con adaptadores simulados');
})().catch(e=>{console.error(e);process.exit(1)});
