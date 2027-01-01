const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(__dirname+'/install.js','utf8');
function setup(nav={},standalone=false){
 const events={},children=[],url='https://tvd.scad.mx/manifest.webmanifest';
 const el=()=>({setAttribute(){},append(){},addEventListener(k,v){this[k]=v}});
 const win={navigator:nav,matchMedia:()=>({matches:standalone,addEventListener(){}}),
 document:{createElement:el,querySelector:()=>({href:url}),addEventListener(){}},
 localStorage:{getItem:()=>'1',removeItem(){},setItem(){}},
 addEventListener(k,v){events[k]=v}};
 vm.runInNewContext(source,{window:win});
 const target={append(...c){children.push(...c)}};
 let installed=false;
 const api=win.SCAD_PWA_INSTALL.mount({target,app:'TVD',onInstalled:b=>installed=b});
 return {events,target,api,children,installed:()=>installed};
}
test('Marca antigua sin confirmación',()=>{
 const s=setup();assert.equal(s.api.state(),'unavailable');assert.ok(s.target.hidden);assert.ok(!s.installed());
});
test('Prioridad, cancelación, reintento y confirmación',async()=>{
 let calls=0;
 const s=setup({install(){throw Error('No debe llamarse')}});
 const ready=()=>s.events.beforeinstallprompt({preventDefault(){},prompt(){calls++;return {outcome:'dismissed'}}});
 ready();assert.equal(s.target.hidden,false);await s.children[0].click();assert.equal(calls,1);
 ready();assert.ok(!s.children[0].hidden);s.events.appinstalled();assert.ok(s.target.hidden&&s.installed());
 s.events.beforeinstallprompt({preventDefault(){}});assert.ok(!s.installed());
});
test('Instalación directa',async()=>{
 const s=setup({install:async()=>({manifestId:'https://tvd.scad.mx/'})});await s.children[0].click();assert.ok(s.installed());
});
test('Detección por manifiesto y desinstalación',async()=>{
 let apps=[{platform:'webapp',url:'https://tvd.scad.mx/manifest.webmanifest'}];
 const s=setup({getInstalledRelatedApps:async()=>apps});await s.api.refresh();assert.ok(s.installed());
 s.events.appinstalled();apps=[];await s.events.focus();assert.ok(!s.installed());
});
test('Ejecución instalada',()=>assert.ok(setup({},true).installed()));
test('Fallo de API directa permite evento posterior',async()=>{
 const s=setup({install:async()=>{throw Error()}});await s.children[0].click();
 assert.ok(s.children[0].hidden);s.events.beforeinstallprompt({preventDefault(){}});assert.equal(s.api.state(),'ready');
});
