// SCaD · Formato seguro de respuesta v0.1.0. No HTML de entrada, no navegación libre.
function formatAnswerText(value) {
  const text=String(value??'').replace(/\r\n?/g,'\n').trim();
  // Convertir enumeraciones corridas 1. ... 2. ... en líneas, solo si son consecutivas.
  return text.split('\n').map(line=>{
    const markers=[...line.matchAll(/(?:^|\s)(\d{1,2})\.\s+(?=\S)/g)];
    if(markers.length>=2 && Number(markers[0][1])===1 && markers.every((m,i)=>Number(m[1])===i+1)){
      let out='',start=0;
      for(const m of markers){const pos=m.index+(m[0].startsWith(' ')?1:0);out+=line.slice(start,pos).trimEnd()+'\n';start=pos;}
      return (out+line.slice(start)).trim();
    }
    // Identificar instrucciones sucesivas sin cambiar sus palabras.
    return line.replace(/([.!?])\s+(?=(?:Abre|Selecciona|Pulsa|Presiona|Escribe|Introduce|Completa|Elige|Guarda|Confirma|Después|Luego|A continuación)\b)/g,'$1\n\n');
  }).join('\n');
}
const IA_ROUTES=Object.freeze({
  inicio:{label:'Ir al resumen de trabajo',href:'https://gestion.scad.mx/#/inicio'},
  proyectos:{label:'Ir a Proyectos',href:'https://gestion.scad.mx/#/'},
  programacion:{label:'Ir a Programación',href:'https://gestion.scad.mx/#/programacion'},
  seguimientos:{label:'Ir a Seguimientos',href:'https://gestion.scad.mx/#/seguimientos'}
});
function approvedLinks(sources,access){
  if(access!=='AUTHENTICATED')return [];
  const keys=new Set();
  for(const s of Array.isArray(sources)?sources:[]){
    const t=s?.title;
    if(t==='Temas de ayuda para usuarios autenticados de GESTIÓN'||t==='Navegar por GESTIÓN') ['inicio','proyectos','programacion','seguimientos'].forEach(k=>keys.add(k));
    else if(t==='Consultar el resumen de trabajo'||t==='Actualizar información y perfil')keys.add('inicio');
    else if(['Consultar proyectos','Filtrar por proyectos','Vistas de tarjetas, tabla y reporte por hitos','Estatus de los proyectos','Abrir el expediente y la ficha','Consultar requerimientos','Qué es la parrilla y categorías de requerimientos','Filtrar y buscar requerimientos','Consultar y marcar hitos','Exportar reportes de proyectos'].includes(t))keys.add('proyectos');
    else if(['Consultar seguimientos','Banderas de seguimiento y alertas','Exportar requerimientos y seguimientos'].includes(t))keys.add('seguimientos');
    else if(['Consultar actividades programadas','Programar una actividad','Editar o eliminar una actividad','Participación y visibilidad de actividades','Registrar seguimiento de una actividad','Elaborar y guardar una minuta','Adjuntar documentos a una minuta','Marcar cumplida y cerrar una actividad','Exportar actividad o minuta a PDF','Enviar actividad a Google Calendar'].includes(t))keys.add('programacion');
  }
  return [...keys].slice(0,4).map(k=>({id:k,...IA_ROUTES[k]}));
}
function renderIaAnswer(container,answer,links=[],onNavigate){
  const doc=container.ownerDocument;
  const create=(tag,text)=>{const e=doc.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
  // Solo negritas / énfasis declarativo; sin interpretar HTML ni href procedentes del texto.
  function inline(el,text){
    const re=/\*\*([^*\n]+)\*\*|\*([^*\n]+)\*/g;let offset=0;
    for(const m of text.matchAll(re)){el.append(doc.createTextNode(text.slice(offset,m.index)),create(m[1]?'strong':'em',m[1]||m[2]));offset=m.index+m[0].length;}
    el.append(doc.createTextNode(text.slice(offset)));
  }
  const body=create('div');body.className='ia-rich';
  const lines=formatAnswerText(answer).split('\n');let list=null,paragraph=null;
  for(let i=0;i<lines.length;i++){
    const line=lines[i].trim();
    if(!line){list=null;paragraph=null;continue;}
    const match=/^(?:(\d{1,2})\.\s+|[-•]\s+)(.+)$/.exec(line);
    const heading=/^#{1,4}\s+(.+)$/.exec(line);
    // Tabla Markdown compacta: solo filas delimitadas y separador explícito.
    const cells=s=>s.trim().replace(/^\||\|$/g,'').split('|').map(v=>v.trim());
    if(line.startsWith('|')&&lines[i+1]?.trim().startsWith('|')&&cells(lines[i+1]).every(v=>/^:?-{3,}:?$/.test(v))){
      const table=create('table'),head=create('thead'),tr=create('tr'),cols=cells(line);
      if(cols.length>=2&&cols.length<=6){
        for(const c of cols){const th=create('th');th.scope='col';inline(th,c);tr.append(th);}head.append(tr);table.append(head);const tb=create('tbody');i++;
        while(lines[i+1]?.trim().startsWith('|')&&cells(lines[i+1]).length===cols.length){const row=create('tr');for(const c of cells(lines[++i])){const td=create('td');inline(td,c);row.append(td);}tb.append(row);}
        table.append(tb);const wrapper=create('div');wrapper.className='ia-table-wrap';wrapper.append(table);body.append(wrapper);list=null;paragraph=null;continue;
      }
    }
    if(match){const tag=match[1]?'ol':'ul';if(!list||list.localName!==tag){list=create(tag);if(match[1]&&Number(match[1])!==1)list.start=Number(match[1]);body.append(list);}const li=create('li');const lead=/^([^:*]{2,45}):\s+(.+)$/.exec(match[2]);if(lead){li.append(create('strong',lead[1]+': '));inline(li,lead[2]);}else inline(li,match[2]);list.append(li);paragraph=null;}
    else if(heading){const h=create('h4');inline(h,heading[1]);body.append(h);list=null;paragraph=null;}
    else {list=null;if(!paragraph){paragraph=create('p');body.append(paragraph);}else paragraph.append(create('br'));inline(paragraph,line);}
  }
  container.append(body);
  const valid=[];for(const item of Array.isArray(links)?links:[]){const route=IA_ROUTES[item?.id];if(route&&item.href===route.href&&!valid.some(v=>v.href===route.href))valid.push(route);}
  if(valid.length){const nav=create('div');nav.className='ia-links';nav.append(create('strong','Accesos directos'));for(const route of valid){const a=create('a',route.label);a.href=route.href;
    if(onNavigate)a.addEventListener('click',e=>{if(!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey){e.preventDefault();onNavigate(route.href);}});else{a.target='_blank';a.rel='noopener noreferrer';}
    nav.append(a);}container.append(nav);}
}
