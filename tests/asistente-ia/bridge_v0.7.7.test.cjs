const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(__dirname+'/../../pages/SYS_Panel_v0.7.7.js','utf8');
const bridge=source.slice(source.indexOf('function iaElement('));
const sent=[];let receive;
const element={postMessage:m=>sent.push(m),onMessage:f=>receive=f};
const cb=async input=>({ok:true,items:[{appKey:'A',nombre:'GESTION'}],input});
const ctx=vm.createContext({$w:()=>element,HTML_IA:'#htmlAsistenteIA',SOURCE_IA_HTML:'SYS_HTML_IA',SOURCE_IA_VELO:'SYS_VELO_IA',iaActive:true,iaEpoch:1,iaAdminApps:cb,iaAdminList:cb,iaAdminSave:cb,iaAdminTransition:cb,iaAdminOverview:cb,iaAdminHealth:cb,iaAdminPilot:cb,console});
vm.runInContext(bridge,ctx);ctx.conectarAsistenteIA();
(async()=>{
 await receive({data:{source:'SYS_HTML_IA',type:'READY'}});assert.equal(sent.pop().type,'REFRESH');
 await receive({data:{source:'SYS_HTML_IA',type:'APPS',payload:{requestId:'r1',input:{}}}});assert.equal(sent[0].type,'ACK');assert.equal(sent[0].payload.id,'r1');assert.equal(sent[1].payload.result.ok,true);
 sent.length=0;await receive({data:{source:'SYS_HTML_IA',type:'LIST',payload:{requestId:'r2',input:{appKey:'A'}}}});assert.equal(sent[1].payload.result.input.appKey,'A');
 sent.length=0;ctx.iaActive=false;await receive({data:{source:'SYS_HTML_IA',type:'APPS',payload:{requestId:'r3',input:{}}}});assert.equal(sent[1].payload.result.ok,false);
 sent.length=0;ctx.iaActive=true;await receive({data:{source:'WRONG',type:'APPS',payload:{requestId:'r4'}}});assert.equal(sent.length,0);
 await receive({data:{source:'SYS_HTML_IA',type:'APPS',id:'legacy',payload:{}}});assert.equal(sent[1].payload.id,'legacy');
 for (const type of ['LIST','SAVE','TRANSITION','OVERVIEW','HEALTH','PILOT']) {
 sent.length=0;await receive({data:{source:'SYS_HTML_IA',type,payload:{requestId:type,input:{appKey:'A'}}}});
 assert.equal(sent[0].type,'ACK');assert.equal(sent[1].payload.result.ok,true);
}
assert.equal(source.includes('IA_METHOD_UNAVAILABLE'),false);
console.log('21 comprobaciones del puente superadas (simulación de Wix).');
})().catch(e=>{console.error(e);process.exit(1)});
