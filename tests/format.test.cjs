const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
class Node{
 constructor(tag,text=''){this.localName=tag;this.textContent=text;this.children=[];this.ownerDocument=doc;}
 append(...nodes){this.children.push(...nodes)}
 addEventListener(){}
}
const doc={createElement:t=>new Node(t),createTextNode:t=>new Node('#text',t)};
const env=vm.createContext({});
vm.runInContext(fs.readFileSync(__dirname+'/../shared/answer-format.js','utf8')+'\nthis.f=formatAnswerText;this.l=approvedLinks;this.r=renderIaAnswer;',env);
const input='Puedo ayudarte: 1. Proyectos: consulta. 2. Programación: calendario. 3. Seguimientos: plazos.';
assert.equal(env.f(input),'Puedo ayudarte:\n1. Proyectos: consulta.\n2. Programación: calendario.\n3. Seguimientos: plazos.');
assert.equal(env.f('Versión 1.2.3. Sin cambios.'),'Versión 1.2.3. Sin cambios.');
assert.equal(env.f('Abre Proyectos. Pulsa Nuevo proyecto.'),'Abre Proyectos.\n\nPulsa Nuevo proyecto.');
const sources=[{title:'Temas de ayuda para usuarios autenticados de GESTIÓN'}];
assert.equal(env.l(sources,'PUBLIC').length,0);assert.equal(env.l(sources,'AUTHENTICATED').length,4);
assert.equal(env.l([{title:'https://evil.example'}],'AUTHENTICATED').length,0);
let root=new Node('div');env.r(root,input,env.l(sources,'AUTHENTICATED'));
const rich=root.children[0];assert.equal(rich.children[1].localName,'ol');assert.equal(rich.children[1].children.length,3);assert.equal(rich.children[1].children[0].children[0].localName,'strong');assert.equal(root.children[1].children.length,5);
root=new Node('div');env.r(root,'**Negrita** <img src=x onerror=alert(1)>\n\n| A | B |\n| --- | --- |\n| x | y |',[{id:'programacion',href:'javascript:alert(1)'}]);assert.equal(root.children.length,1);assert.equal(root.children[0].children[0].children[1].localName,'strong');assert.equal(root.children[0].children[1].children[0].localName,'table');
console.log('Formato, listas, negritas, tablas, aislamiento público y enlaces no autorizados: OK');
