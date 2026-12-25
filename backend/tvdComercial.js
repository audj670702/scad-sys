// TV DIGITAL · backend/tvdComercial.js · v1.3.0
// Backend privado: alta comercial recuperable y vigencia por comprador.
// MNS_Apps valida el catálogo; TVD_USR es la relación funcional. SCaD_USR.apps no es requisito.
// No exportar estas funciones mediante webMethod sin autorización explícita.
import wixData from 'wix-data';
import { randomUUID, createHash } from 'crypto';
import { orders } from 'wix-pricing-plans.v2';
import { elevate } from 'wix-auth';
import { comercial } from 'backend/sysComercial';
const APP = 'TVD';
const PLAN = '983d6ede-7678-4ac7-a367-1046de1308a6';
const FORM = '0425d6e2-db72-44ac-97fd-319b4efd21b4';
// Adaptador localizado: el contrato publicado admite FULL y filtros por comprador/plan.
// Las declaraciones Velo pueden no exponer todos los campos de la respuesta.
/** @type {(options: {buyerIds: string[], planIds: string[], fieldSet: string, limit: number, offset: number}) => Promise<any>} */
const listarOrdenes = /** @type {any} */ (elevate(orders.managementListOrders));
const C = comercial({ APP, PLANES: [{ id: PLAN, nivel: 'BASICO' }], NIVELES: ['BASICO'] });
const COL = { altas:'TVD_Altas', usr:'SCaD_USR', eo:'SCaD_EO', apps:'MNS_Apps', funcional:'TVD_USR', config:'TVD_ConfigEO', canales:'TVD_Canales', sus:'TVD_Suscripciones', members:'Members/PrivateMembersData' };
const READ = { suppressAuth:true, consistentRead:true };
const WRITE = { suppressAuth:true };
const LOCK = 'TVD-ALTA-LOCK';
// Cuenta Asistencia SYS expresamente definida para TVD. Referencia existente verificada en el CMS.
const SYS = { usrId:'f921079f-3dfe-4f67-a6a6-4f9134d25b67', memberId:'0492f80e-81c7-4766-8dcd-44e36bd94cc7', email:'gestor.isp@gmail.com' };
const txt = v => String(v ?? '').trim();
const ref = v => typeof v === 'string' ? v : txt(v?._id || v?.id);
const mail = v => txt(v).toLowerCase();
const stamp = () => new Date();
const idOK = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(v);
function error(code) { return Object.assign(new Error(code), {codigoTVD:code}); }
function exige(ok, code) { if (!ok) throw error(code); }
async function todos(query) {
  let page = await query.limit(100).find(READ);
  const rows = [...page.items];
  while (page.hasNext()) { page = await page.next(); rows.push(...page.items); }
  return rows;
}
async function uno(query, code) {
  const r = await query.limit(2).find(READ);
  exige(r.items.length <= 1, code || 'REGISTRO_DUPLICADO');
  return r.items[0] || null;
}
const porId = (col,id) => uno(wixData.query(col).eq('_id',id),'ID_DUPLICADO');
async function unico(col,key,value,code) { return uno(wixData.query(col).eq(key,value),code); }
async function verificaCodigo(col,key,value,id) {
  const r = await todos(wixData.query(col).eq(key,value));
  exige(r.every(x=>x._id===id)&&r.length<=1,'CODIGO_OCUPADO_'+key.toUpperCase());
}
async function insertarUnaVez(col,id,datos,validar) {
  let row = await porId(col,id);
  if (!row) {
    try { row = await wixData.insert(col,{...datos,_id:id},WRITE); }
    catch (e) { row = await porId(col,id); if (!row) throw e; }
  }
  exige(row._id===id && validar(row),'COLISION_'+col.toUpperCase());
  return row;
}
async function actualizar(row,col,delta) {
  return wixData.update(col,{...row,...delta},WRITE);
}
// El ID único del bloqueo serializa altas TVD incluso en instancias distintas.
// No se elimina por antigüedad automáticamente: tras una caída se requiere inspección SYS.
async function conBloqueo(fn) {
  let lock;
  try { lock = await wixData.insert(COL.altas,{_id:LOCK,title:'Exclusión altas TVD',tipo:'LOCK',estado:'OCUPADO',fechaActualizacion:stamp()},WRITE); }
  catch (e) { if (await porId(COL.altas,LOCK)) throw error('ALTA_TVD_EN_PROCESO'); throw e; }
  exige(lock?._id===LOCK,'BLOQUEO_NO_CONFIRMADO');
  try { return await fn(); }
  finally { await wixData.remove(COL.altas,LOCK,WRITE); }
}
async function perfil(memberId) {
  exige(idOK(memberId),'MEMBER_ID_INVALIDO');
  const m = await porId(COL.members,memberId);
  exige(m && m._id===memberId && mail(m.loginEmail),'MIEMBRO_NO_VERIFICADO');
  exige(!['BLOCKED','APPLICANT'].includes(txt(m.status).toUpperCase()),'MIEMBRO_NO_HABILITADO');
  return m;
}
async function catalogoTVD() {
  const app = await uno(wixData.query(COL.apps).eq('nombre',APP).eq('activo',true),'APP_TVD_DUPLICADA');
  exige(app?._id,'APP_TVD_NO_DISPONIBLE');
  return app;
}
async function siguiente(col,key,re,prefix,digits,reservados=[]) {
  const rows=await todos(wixData.query(col));
  let max=0;
  for(const v of [...rows.map(x=>x[key]),...reservados]) {
    const m=txt(v).match(re);
    if(m) max=Math.max(max,Number(m[1]));
  }
  exige(Number.isSafeInteger(max+1),'CODIGO_AGOTADO');
  return prefix+String(max+1).padStart(digits,'0');
}
async function asistencia() {
  const u = await porId(COL.usr,SYS.usrId);
  exige(u && u.memberId===SYS.memberId && mail(u.email)===SYS.email,'ASISTENCIA_SYS_NO_VERIFICADA');
  return u;
}
function campoFormulario(d,key) {
  const v=d[key];
  if(v===undefined||v===null||v?.nullValue===null||v?.nullValue==='NULL_VALUE') return '';
  const raw=typeof v==='string'?v:v?.stringValue;
  exige(typeof raw==='string','FORMULARIO_CAMPO_INVALIDO');
  return raw.trim().replace(/\s+/g,' ');
}
function datosFormulario(f) {
  exige(f?.formId===FORM&&idOK(f.submissionId),'FORMULARIO_TVD_NO_DISPONIBLE');
  const d=f.submissionData;
  exige(d&&typeof d==='object'&&!Array.isArray(d),'FORMULARIO_TVD_NO_DISPONIBLE');
  const nombre=campoFormulario(d,'nombre_s_1');
  const apellidoPaterno=campoFormulario(d,'apellido_paterno_1');
  const apellidoMaterno=campoFormulario(d,'apellido_materno');
  const telefono=campoFormulario(d,'telefono');
  exige(nombre&&apellidoPaterno&&telefono,'FORMULARIO_TVD_INCOMPLETO');
  const nombreCompleto=[nombre,apellidoPaterno,apellidoMaterno].filter(Boolean).join(' ');
  const nombreVisible=[nombre.split(' ')[0],apellidoPaterno].join(' ');
  return {nombre,apellidoPaterno,apellidoMaterno,telefono,nombreCompleto,nombreVisible,
    empresa:campoFormulario(d,'nombre_de_la_empresa'),empresaVisible:campoFormulario(d,'nombre_comercial_la_empresa_visible')};
}
function fechaOrden(valor) {
  return valor instanceof Date ? valor.getTime() : Date.parse(String(valor));
}
async function formularioCompra(memberId) {
  const rows=[];
  for(let offset=0;;offset+=50){
    const r=await listarOrdenes({buyerIds:[memberId],planIds:[PLAN],fieldSet:'FULL',limit:50,offset});
    exige(Array.isArray(r?.orders),'ORDEN_TVD_NO_VERIFICADA');
    rows.push(...r.orders);
    if(r.orders.length<50)break;
  }
  const ahora=Date.now();
  const vigentes=rows.filter(o=>o.buyer?.memberId===memberId&&o.planId===PLAN&&o.status==='ACTIVE'&&
    (!o.startDate||fechaOrden(o.startDate)<=ahora)&&(!o.endDate||fechaOrden(o.endDate)>ahora));
  exige(vigentes.length>0,'ORDEN_TVD_NO_VERIFICADA');
  exige(vigentes.length===1,'MULTIPLES_ORDENES_TVD');
  const o=vigentes[0];
  exige(idOK(o._id||o.id),'ORDEN_TVD_NO_VERIFICADA');
  return datosFormulario(o.formData);
}
function datosIdentidadExistente(u,f) {
  const nombre=txt(u.nombre)||f.nombre;
  const apellidoPaterno=txt(u.apellidoPaterno)||f.apellidoPaterno;
  const apellidoMaterno=txt(u.apellidoMaterno)||f.apellidoMaterno;
  return {nombre,apellidoPaterno,apellidoMaterno,telefono:txt(u.telefono)||f.telefono,
    nombreCompleto:[nombre,apellidoPaterno,apellidoMaterno].filter(Boolean).join(' '),
    nombreVisible:txt(u.nombreVisible)||[nombre.split(/\s+/)[0],apellidoPaterno].join(' ')};
}
function datosEmpresa(u,f) {
  return {nombre:f.empresa||u.nombreCompleto,nombreVisible:f.empresaVisible||u.nombreVisible};
}
const nombreClave = v => txt(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').toUpperCase();
function nombreCatalogo(u) { return nombreClave(u.nombreCompleto || [u.nombre,u.apellidoPaterno,u.apellidoMaterno].filter(Boolean).join(' ')); }
/** @param {any} m @param {{contexto?:string,manual?:boolean,formulario?:ReturnType<typeof datosFormulario>|null,usrId?:string}} [opciones] */
async function identidad(m,{contexto='',manual=false,formulario=null,usrId=''}={}) {
  const memberId=m._id,email=mail(m.loginEmail);
  exige(idOK(memberId)&&email,'MIEMBRO_NO_VERIFICADO');
  const nombre=txt(m.firstName),apellidos=txt(m.lastName);
  const completo=txt(m.name)||[nombre,apellidos].filter(Boolean).join(' ');
  const datos=formulario?{nombre:formulario.nombre,apellidoPaterno:formulario.apellidoPaterno,apellidoMaterno:formulario.apellidoMaterno,nombreCompleto:formulario.nombreCompleto,nombreVisible:formulario.nombreVisible,telefono:formulario.telefono}:
    {nombre,apellidoPaterno:apellidos,apellidoMaterno:'',nombreCompleto:completo,nombreVisible:txt(m.nickname)||completo,telefono:txt(m.mainPhone)};
  const clave=nombreClave(datos.nombreCompleto);
  const porMiembro=await todos(wixData.query(COL.usr).eq('memberId',memberId));
  const porCorreo=await todos(wixData.query(COL.usr).eq('email',email));
  const rows=[...new Map([...porMiembro,...porCorreo].map(u=>[u._id,u])).values()];
  const cuenta=u=>mail(u.email)===email&&u.memberId===memberId;
  let u=null;
  // La referencia previamente persistida se conserva; no se deduce pertenencia del catálogo.
  if(manual&&contexto){
    const eo=await uno(wixData.query(COL.eo).eq('app',APP).eq('codigoContexto',contexto),'EO_DUPLICADA');
    const previo=rows.find(x=>x._id===ref(eo?.admPrincipal)&&cuenta(x));
    if(previo)return previo;
  }
  exige(clave,'IDENTIDAD_TVD_INCOMPLETA');
  const iguales=rows.filter(x=>mail(x.email)===email&&nombreCatalogo(x)===clave);
  exige(iguales.every(x=>!txt(x.memberId)||x.memberId===memberId),'CORREO_EN_OTRA_IDENTIDAD');
  const confirmadas=iguales.filter(cuenta);
  if(usrId) exige(confirmadas.some(x=>x._id===usrId),'IDENTIDAD_ALTA_MODIFICADA');
  // Registros históricos equivalentes: reutilizar la referencia estable, sin modificar ni fusionar filas.
  // La referencia SYS ya verificada tiene precedencia si representa exactamente a la misma persona.
  const orden=(a,b)=>String(a._id).localeCompare(String(b._id));
  u=confirmadas.find(x=>x._id===usrId)||confirmadas.find(x=>x._id===SYS.usrId)||confirmadas.find(x=>x._id===memberId)||confirmadas.sort(orden)[0]||null;
  if(!u){
    const pendientes=iguales.filter(x=>!txt(x.memberId)).sort(orden);
    if(pendientes.length)u=await actualizar(pendientes[0],COL.usr,{memberId,fechaActualizacion:stamp()});
  }
  if(!u){
    const codigoUSR=await siguiente(COL.usr,'codigoUSR',/^USR(\d+)$/,'USR',4);
    // Código de catálogo heredado; nunca identifica ni autoriza al usuario funcional de TVD.
    const ocupada=await porId(COL.usr,memberId);
    const registro={codigoUSR,memberId,email,...datos,activo:true,fechaAlta:stamp(),fechaActualizacion:stamp()};
    if(ocupada)u=await wixData.insert(COL.usr,registro,WRITE);
    else u=await insertarUnaVez(COL.usr,memberId,registro,x=>cuenta(x)&&nombreCatalogo(x)===clave);
    await verificaCodigo(COL.usr,'codigoUSR',codigoUSR,u._id);
  }
  exige(cuenta(u)&&nombreCatalogo(u)===clave,'IDENTIDAD_NO_CONGRUENTE');
  // No exigir código, roles, APP, EO ni estado funcional en el catálogo de personas.
  return {...u,...(formulario?datosIdentidadExistente(u,formulario):{})};
}
// Sólo llamado desde las operaciones SYS que ya exigen autorización de administrador.
// No modifica atributos de identidad de otras APP ni sus roles/estado heredados.
export async function tvdResolverIdentidadSYS({memberId='',email='',codigoContexto=''}={}) {
  return conBloqueo(async()=>{
    const m=await perfil(memberId);
    exige(mail(email)===mail(m.loginEmail),'CORREO_NO_CONGRUENTE');
    await catalogoTVD();
    return identidad(m,{contexto:txt(codigoContexto),manual:true});
  });
}
async function altaGuardar(a,delta) {
  return actualizar(a,COL.altas,{...delta,fechaActualizacion:stamp()});
}
async function planVigente(memberId) {
  return (await C.planesActivos(memberId)).has(PLAN);
}
async function propietarios(memberId) {
  const usrs=await todos(wixData.query(COL.usr).eq('memberId',memberId));
  const ids=new Set(usrs.map(x=>x._id));
  if(!ids.size) return [];
  const eos=await todos(wixData.query(COL.eo).eq('app',APP));
  return eos.filter(e=>ids.has(ref(e.admPrincipal)));
}
async function enlaceComprador(memberId) {
  return uno(wixData.query(COL.sus).eq('buyerMemberId',memberId),'SUSCRIPCIONES_DUPLICADAS');
}
function resumen(a,estado='COMPLETA') {
  return {ok:true,estado,codigoEO:a.codigoEO,codigoCanal:a.codigoCanal||'',eoId:a.eoId||''};
}
// Validar la configuración staged sin modificar registros si fueron cambiados manualmente.
async function configAlta(eo) {
  const q=()=>uno(wixData.query(COL.config).eq('eo',eo._id),'CONFIG_EO_DUPLICADA');
  let row=await q();
  if(!row) row=await insertarUnaVez(COL.config,eo._id,{eo:eo._id,title:eo.codigoEO,limiteCanalesVirtuales:1,limiteCanalesDigitales:0},x=>ref(x.eo)===eo._id);
  exige(ref(row.eo)===eo._id&&row.limiteCanalesVirtuales===1&&row.limiteCanalesDigitales===0,'CONFIG_ALTA_INCONGRUENTE');
  return row;
}
async function titularAlta(eo,u) {
  const q=()=>uno(wixData.query(COL.funcional).eq('eo',eo._id).eq('usr',u._id),'TVD_USR_DUPLICADO');
  let row=await q();
  if(!row) row=await insertarUnaVez(COL.funcional,eo._id,{
    eo:eo._id,usr:u._id,title:eo.codigoEO+' · '+u.nombreCompleto,roles:['USU','ADM'],activo:false,fechaAlta:stamp(),fechaBaja:null
  },x=>ref(x.eo)===eo._id&&ref(x.usr)===u._id);
  const admins=await todos(wixData.query(COL.funcional).eq('eo',eo._id).hasSome('roles',['ADM']));
  exige(admins.length===1&&admins[0]._id===row._id&&ref(row.usr)===u._id&&Array.isArray(row.roles)&&row.roles.includes('USU')&&row.roles.includes('ADM'),'TITULAR_ALTA_INCONGRUENTE');
  return row;
}
async function canalAlta(a,eo) {
  const canales=await todos(wixData.query(COL.canales));
  const propios=canales.filter(c=>c.enteOperador===eo.codigoContexto||ref(c.eoTitular)===eo._id);
  exige(propios.every(c=>c._id===a.canalId),'CANALES_ALTA_INCONGRUENTES');
  await verificaCodigo(COL.canales,'codigo',a.codigoCanal,a.canalId);
  const numero=Number(a.codigoCanal.slice(2));
  exige(Number.isInteger(numero)&&numero>=3&&numero<=99,'CANAL_FUERA_DE_RANGO');
  return insertarUnaVez(COL.canales,a.canalId,{
    codigo:a.codigoCanal,numero,nombre:'Canal '+a.codigoCanal,descripcion:'',tipo:'VIRTUAL',
    rutaHls:'',playlistYoutube:'',playlistInterna:'',espacio:'',orden:numero,
    enteOperador:eo.codigoContexto,eoTitular:eo._id,eoCompartidas:[],esInsigniaEO:true,publicarHub:false,activo:false
  },x=>x.codigo===a.codigoCanal&&x.tipo==='VIRTUAL'&&x.enteOperador===eo.codigoContexto&&ref(x.eoTitular)===eo._id&&x.esInsigniaEO===true);
}
async function enlaceAlta(a,eo) {
  let row=await enlaceComprador(a.buyerMemberId);
  if(!row) row=await insertarUnaVez(COL.sus,a.buyerMemberId,{
    app:APP,enteOperador:eo.codigoContexto,codigoEO:eo.codigoEO,planId:PLAN,buyerMemberId:a.buyerMemberId,vinculadoPor:'ALTA_COMERCIAL',fechaVinculo:stamp()
  },x=>x.app===APP&&x.buyerMemberId===a.buyerMemberId&&x.codigoEO===eo.codigoEO&&x.enteOperador===eo.codigoContexto&&x.planId===PLAN);
  exige(row.app===APP&&row.planId===PLAN&&row.codigoEO===eo.codigoEO&&row.enteOperador===eo.codigoContexto,'SUSCRIPCION_ALTA_INCONGRUENTE');
  const enEO=await todos(wixData.query(COL.sus).eq('codigoEO',eo.codigoEO));
  exige(enEO.length===1&&enEO[0]._id===row._id,'EO_CON_MULTIPLES_SUSCRIPCIONES');
  return row;
}
// Alta comercial desde el ingreso autenticado al Panel ADM EO. Sólo backend.
// Se comprueba el plan vigente del miembro antes de cualquier alta.
export async function tvdProvisionarCompra({memberId='',planId=''}={}) {
  exige(idOK(memberId),'MEMBER_ID_INVALIDO');
  exige(planId===PLAN,'PLAN_NO_TVD');
  return conBloqueo(async()=>{
    let a=null;
    try {
      exige(await planVigente(memberId),'PLAN_NO_VIGENTE_O_NO_VERIFICADO');
      const m=await perfil(memberId);
      a=await porId(COL.altas,memberId);
      if(a) exige(a.tipo==='ALTA'&&a.buyerMemberId===memberId&&a.planId===PLAN&&['PENDIENTE','LISTA','COMPLETA'].includes(a.estado),'REGISTRO_ALTA_INCONGRUENTE');
      if(a?.estado==='COMPLETA') {
        const eo=await porId(COL.eo,a.eoId), link=await enlaceComprador(memberId);
        exige(eo&&eo.app===APP&&link&&link.app===APP&&link.planId===PLAN&&link.codigoEO===eo.codigoEO&&link.enteOperador===eo.codigoContexto,'ALTA_COMPLETA_REQUIERE_REVISION');
        const u=await porId(COL.usr,ref(eo.admPrincipal));
        exige(u?.memberId===memberId,'TITULAR_COMERCIAL_MODIFICADO');
        // Una nueva compra recupera la operación comercial sin restablecer datos. Una baja SYS requiere revisión.
        return resumen(a,eo.activo===true?'YA_REGISTRADA':'EO_INACTIVA_REQUIERE_REVISION');
      }
      const existentes=await propietarios(memberId);
      exige(existentes.length<=1,'MULTIPLES_EO_TITULAR');
      if(existentes.length&&(!a||existentes[0]._id!==a.eoId)) {
        const eo=existentes[0];
        // No modificar EOs históricas ni asignarles un canal adicional por una renovación.
        return {ok:true,estado:'EO_EXISTENTE_REQUIERE_REVISION',codigoEO:eo.codigoEO,eoId:eo._id};
      }
      const formulario=await formularioCompra(memberId);
      if(!a) {
        exige(!(await enlaceComprador(memberId)),'SUSCRIPCION_EXISTENTE_REQUIERE_REVISION');
        const reservas=(await todos(wixData.query(COL.altas).eq('tipo','ALTA')));
        const codigoEO=await siguiente(COL.eo,'codigoEO',/^EO(\d+)$/,'EO',3,reservas.map(x=>x.codigoEO));
        const codigoCanal=await siguiente(COL.canales,'codigo',/^CH(\d+)$/,'CH',2,['CH02',...reservas.map(x=>x.codigoCanal)]);
        exige(/^CH\d{2}$/.test(codigoCanal),'SIN_CANALES_DISPONIBLES');
        a=await insertarUnaVez(COL.altas,memberId,{
          title:'Alta '+codigoEO,tipo:'ALTA',buyerMemberId:memberId,planId:PLAN,estado:'PENDIENTE',
          eoId:memberId,canalId:memberId,codigoEO,codigoCanal,errorAlta:'',fechaActualizacion:stamp()
        },x=>x.tipo==='ALTA'&&x.buyerMemberId===memberId&&x.planId===PLAN);
      }
      exige(a.eoId===memberId&&a.canalId===memberId&&/^EO\d{3,}$/.test(a.codigoEO)&&/^CH\d{2}$/.test(a.codigoCanal),'RESERVA_ALTA_INVALIDA');
      await catalogoTVD();
      const usr=await identidad(m,{formulario,usrId:txt(a.usrId)});
      if(a.usrId) exige(a.usrId===usr._id,'IDENTIDAD_ALTA_MODIFICADA');
      else a=await altaGuardar(a,{usrId:usr._id,codigoUSR:txt(usr.codigoUSR),errorAlta:''});
      const sys=await asistencia();
      await verificaCodigo(COL.eo,'codigoEO',a.codigoEO,a.eoId);
      const empresa=datosEmpresa(usr,formulario);
      exige(txt(empresa.nombre)&&txt(empresa.nombreVisible),'IDENTIDAD_EO_INCOMPLETA');
      // Código de cliente generado por SYS; el nombre de EO procede del formulario o del titular.
      const codigoCliente='TVD'+a.codigoEO.slice(2);
      const contexto=a.codigoEO+'-'+APP+'-'+codigoCliente;
      const mismoCliente=await uno(wixData.query(COL.eo).eq('app',APP).eq('codigoCliente',codigoCliente),'CODIGO_CLIENTE_DUPLICADO');
      exige(!mismoCliente||mismoCliente._id===a.eoId,'CODIGO_CLIENTE_OCUPADO');
      let eo=await insertarUnaVez(COL.eo,a.eoId,{
        app:APP,codigoEO:a.codigoEO,codigoCliente,codigoContexto:contexto,...empresa,
        activo:false,localizable:true,usuariosIlimitados:false,limiteUsuarios:1,limiteDocumentos:0,limiteRoles:0,limiteTiposEvento:0,evidenciasBit:false,sysPagos:false,
        modoAcceso:'SIN_CONFIGURAR',accesoCodigo:false,accesoPricing:false,accesoDirecto:false,pricingPlanIds:[],codigoAcceso:'',carpetaAvataresId:'',carpetaEvidenciasId:'',
        admPrincipal:usr._id,admSys:sys._id,fechaAlta:stamp(),fechaBaja:null,fechaActualizacion:stamp()
      },x=>x.app===APP&&x.codigoEO===a.codigoEO&&x.codigoContexto===contexto&&ref(x.admPrincipal)===usr._id&&ref(x.admSys)===sys._id);
      exige(a.estado==='LISTA'||eo.activo!==true,'EO_ALTA_ACTIVADA_EXTERNAMENTE');
      await configAlta(eo);
      let funcional=await titularAlta(eo,usr);
      let canal=await canalAlta(a,eo);
      if(a.estado==='PENDIENTE') exige(funcional.activo!==true&&canal.activo!==true&&canal.publicarHub!==true,'ALTA_ACTIVADA_EXTERNAMENTE');
      await enlaceAlta(a,eo);
      await verificaCodigo(COL.eo,'codigoEO',eo.codigoEO,eo._id);
      await verificaCodigo(COL.canales,'codigo',canal.codigo,canal._id);
      if(a.estado!=='LISTA') a=await altaGuardar(a,{estado:'LISTA',errorAlta:''});
      exige(await planVigente(memberId),'PLAN_NO_VIGENTE_O_NO_VERIFICADO');
      // Activación final: todos los registros anteriores ya existen. No activar el HUB antes que la EO.
      funcional=await porId(COL.funcional,funcional._id);
      exige(funcional&&ref(funcional.eo)===eo._id&&ref(funcional.usr)===usr._id&&funcional.roles?.includes('ADM')&&funcional.roles?.includes('USU'),'TITULAR_ALTA_INCONGRUENTE');
      if(funcional.activo!==true) funcional=await actualizar(funcional,COL.funcional,{activo:true,fechaBaja:null});
      canal=await porId(COL.canales,canal._id);
      exige(canal&&canal.codigo===a.codigoCanal&&canal.tipo==='VIRTUAL'&&canal.enteOperador===contexto&&ref(canal.eoTitular)===eo._id&&canal.esInsigniaEO===true,'CANAL_ALTA_INCONGRUENTE');
      if(canal.activo!==true) canal=await actualizar(canal,COL.canales,{activo:true});
      eo=await porId(COL.eo,eo._id);
      exige(eo&&eo.app===APP&&eo.codigoContexto===contexto&&ref(eo.admPrincipal)===usr._id&&ref(eo.admSys)===sys._id,'EO_ALTA_INCONGRUENTE');
      if(eo.activo!==true) eo=await actualizar(eo,COL.eo,{activo:true,fechaBaja:null,fechaActualizacion:stamp()});
      if(canal.publicarHub!==true) canal=await actualizar(canal,COL.canales,{publicarHub:true});
      const final=await Promise.all([porId(COL.eo,eo._id),porId(COL.funcional,funcional._id),porId(COL.canales,canal._id)]);
      exige(final[0]?.activo===true&&final[1]?.activo===true&&final[2]?.activo===true&&final[2]?.publicarHub===true,'ACTIVACION_NO_CONFIRMADA');
      a=await altaGuardar(a,{estado:'COMPLETA',errorAlta:''});
      return resumen(a);
    } catch(e) {
      if(a&&a.estado!=='COMPLETA') {
        try{const actual=await porId(COL.altas,a._id);if(actual&&actual.estado!=='COMPLETA')await altaGuardar(actual,{errorAlta:e.codigoTVD||'ERROR_PERSISTENCIA'});}catch(logError){console.error('TVD ALTA · registro de incidencia',logError);}
      }
      throw e;
    }
  });
}
// Vigencia para Panel TVD. Las EOs anteriores conservan el mecanismo SYS mientras no se vinculen.
// Los nuevos registros usan la suscripción del comprador, no activoPricing del usuario fundamental.
const cache = new Map();
export async function tvdVigenciaEO(eo,{forzar=false}={}) {
  if(!eo||eo.app!==APP||eo.activo!==true) return false;
  const a=await porId(COL.altas,eo._id);
  if(a&&(a.tipo!=='ALTA'||a.eoId!==eo._id||a.estado!=='COMPLETA')) return false;
  const enlace=await uno(wixData.query(COL.sus).eq('codigoEO',eo.codigoEO),'EO_CON_MULTIPLES_SUSCRIPCIONES');
  if(!enlace) {
    if(a&&a.tipo==='ALTA'&&a.eoId===eo._id) return false;
    return C.vigenciaEO(eo,{forzar});
  }
  if(enlace.app!==APP||enlace.planId!==PLAN||enlace.enteOperador!==eo.codigoContexto||!idOK(enlace.buyerMemberId)) return false;
  // La vigencia depende del comprador registrado; el panel valida al administrador de la EO.
  if(a&&(a.buyerMemberId!==enlace.buyerMemberId||a.planId!==PLAN)) return false;
  const unicoComprador=await enlaceComprador(enlace.buyerMemberId);
  if(!unicoComprador||unicoComprador._id!==enlace._id) return false;
  const key=eo._id+':'+enlace.buyerMemberId;
  const prev=cache.get(key),now=Date.now();
  if(!forzar&&prev&&now-prev.at<60000)return prev.vigente;
  const vigente=await planVigente(enlace.buyerMemberId);
  if(cache.size>=1000) cache.clear();
  cache.set(key,{at:now,vigente});
  return vigente;
}

// Oferta pública: vigencia reversible, sin modificar activo, roles, cupos, canales ni contenidos.
// Sólo EOs con alta/enlace TVD están sometidas a este nuevo filtro; preservar EOs históricas.
// CH01/CH02 quedan fuera del filtro por canal; no se modifican las funciones VPS.
/** @param {{canales?:any[],directorioEO?:any[]|null,codigoContexto?:string}} [opciones] */
export async function tvdFiltrarOfertaPublica({canales=[],directorioEO=null,codigoContexto=''}={}) {
  const [altas,enlaces,eos,registros]=await Promise.all([
    todos(wixData.query(COL.altas).eq('tipo','ALTA')),
    todos(wixData.query(COL.sus)),
    todos(wixData.query(COL.eo).eq('app',APP)),
    todos(wixData.query(COL.canales))
  ]);
  const administrados=eos.filter(e=>altas.some(a=>a.eoId===e._id)||enlaces.some(l=>l.codigoEO===e.codigoEO||l.enteOperador===e.codigoContexto));
  const decisiones=new Map();
  async function vigente(eo) {
    if(!decisiones.has(eo._id)) decisiones.set(eo._id,(async()=>{
      try{return await tvdVigenciaEO(eo)===true;}catch(err){console.warn('TVD · vigencia pública',eo.codigoEO,err);return false;}
    })());
    return decisiones.get(eo._id);
  }
  // Una EO comercial suspendida no puede publicar siquiera canales de terceros en su propia APP.
  const contexto=txt(codigoContexto);
  if(contexto){
    const candidatas=administrados.filter(e=>e.codigoContexto===contexto);
    const hayEnlace=enlaces.some(l=>l.enteOperador===contexto);
    if((candidatas.length||hayEnlace)&&(candidatas.length!==1||!(await vigente(candidatas[0]))))
      return {canales:[],directorioEO:Array.isArray(directorioEO)?[]:null,suspendidaComercial:true};
  }
  const permitidos=await Promise.all(canales.map(async c=>{
    if(['CH01','CH02'].includes(c.codigo))return true;
    const rows=registros.filter(r=>r.codigo===c.codigo);
    if(rows.length!==1)return false;
    const r=rows[0];
    if(r.tvdContratoCanal && !await tvdCanalComercialDisponible(r))return false;
    const reserva=altas.filter(a=>a.canalId===r._id);
    const responsables=administrados.filter(e=>e.codigoContexto===r.enteOperador||e._id===ref(r.eoTitular));
    const ligado=enlaces.some(l=>l.enteOperador&&l.enteOperador===r.enteOperador);
    // Una reserva huérfana o todavía en curso nunca se hace pública.
    if(reserva.some(a=>a.estado!=='COMPLETA'))return false;
    if(!responsables.length){
      const propietarioHistorico=eos.filter(e=>e.codigoContexto===r.enteOperador||e._id===ref(r.eoTitular));
      return !ligado&&(!reserva.length||propietarioHistorico.length===1);
    }
    if(responsables.length!==1)return false;
    return vigente(responsables[0]);
  }));
  const visibles=canales.filter((_,i)=>permitidos[i]);
  let directorio=null;
  if(Array.isArray(directorioEO)){
    const flags=await Promise.all(directorioEO.map(async d=>{
      const candidatas=administrados.filter(e=>e.codigoEO===d.codigoEO||e.codigoContexto===d.codigoContexto);
      if(!candidatas.length)return !enlaces.some(l=>l.codigoEO===d.codigoEO||l.enteOperador===d.codigoContexto);
      return candidatas.length===1&&await vigente(candidatas[0]);
    }));
    directorio=directorioEO.filter((_,i)=>flags[i]);
  }
  return {canales:visibles,directorioEO:directorio,suspendidaComercial:false};
}


// TVD Canales · comprador/EO/canal independientes · v1.3.0
export async function tvdBloqueoCanales(fn){return conBloqueo(fn);}
const PLAN_CANAL = 'decdd93c-5d2c-457d-b0fc-035fde254d55';
const CC_INT = 'TVD_CanalesCompras', CC_SUS = 'TVD_CanalesSuscripciones';
const CC_DIA = 86400000, CC_RESERVA = 30*CC_DIA;
const ccOrdenes = new Map();
const ccId = o => o._id || o.id;
const ccFecha = v => v instanceof Date ? v.getTime() : Date.parse(String(v||''));
const ccActiva = o => o?.status==='ACTIVE' && (!o.startDate||ccFecha(o.startDate)<=Date.now()) && (!o.endDate||ccFecha(o.endDate)>Date.now());
const ccPendiente = o => ['PENDING','PENDING_PAYMENT','PENDING_START'].includes(o?.status)||o?.status==='ACTIVE'&&!ccActiva(o)&&!!o.startDate&&ccFecha(o.startDate)>Date.now();
const ccComprador = c => {
 exige(c?.vigente===true&&c.rol==='ADM_PRINCIPAL'&&idOK(c.admin?.memberId)&&c.eo?.app===APP,'CANALES_NO_AUTORIZADO');
 return c.admin.memberId;
};
async function ccPedidos(memberId,forzar=false){
 const previo=ccOrdenes.get(memberId);
 if(!forzar&&previo&&Date.now()-previo.at<15000)return previo.p;
 const p=(async()=>{
  const a=[];
  for(let offset=0;offset<10000;offset+=50){
   const r=await listarOrdenes({buyerIds:[memberId],planIds:[PLAN_CANAL],fieldSet:'FULL',limit:50,offset});
   exige(Array.isArray(r?.orders),'CANALES_ORDENES_NO_VERIFICADAS');
   a.push(...r.orders.filter(o=>o.buyer?.memberId===memberId&&o.planId===PLAN_CANAL&&idOK(ccId(o))));
   if(r.orders.length<50)return a;
  }
  throw error('CANALES_ORDENES_INCOMPLETAS');
 })();
 if(ccOrdenes.size>500)ccOrdenes.clear();
 ccOrdenes.set(memberId,{at:Date.now(),p});
 try{return await p;}catch(e){if(ccOrdenes.get(memberId)?.p===p)ccOrdenes.delete(memberId);throw e;}
}
const ccIntenciones = memberId => todos(wixData.query(CC_INT).eq('buyerMemberId',memberId).hasSome('estado',['PENDIENTE','CONCILIANDO']));
const ccContrato = id => porId(CC_SUS,id);
const ccCanal = id => porId(COL.canales,id);
const ccPropio = (r,c) => r&&c&&r.canalId===c._id&&r.codigoCanal===c.codigo&&r.contexto===c.enteOperador&&r.eoId===ref(c.eoTitular)&&c.tipo==='VIRTUAL'&&c.esInsigniaEO!==true;
async function ccEO(r){const eo=await porId(COL.eo,r.eoId);return eo?.app===APP&&eo.codigoContexto===r.contexto?eo:null;}
async function ccPrincipal(eo){return !!eo&&await tvdVigenciaEO(eo,{forzar:true})===true;}
async function ccCodigoDisponible(){
 const [canales,altas,contratos,intentos]=await Promise.all([todos(wixData.query(COL.canales)),todos(wixData.query(COL.altas).eq('tipo','ALTA')),todos(wixData.query(CC_SUS)),todos(wixData.query(CC_INT).hasSome('estado',['PENDIENTE','CONCILIANDO']))]);
 const ocupados=new Set([...canales.map(c=>c.codigo),...altas.map(a=>a.codigoCanal),...contratos.filter(c=>!['LIBERADO','REEMPLAZADO'].includes(c.estado)).map(c=>c.codigoCanal),...intentos.map(c=>c.codigoCanal)]);
 // Mismo rango que el aprovisionamiento de insignias; CH00-CH02 nunca se adjudican.
 for(let i=3;i<=99;i++){const ch='CH'+String(i).padStart(2,'0');if(!ocupados.has(ch))return ch;}
 return '';
}
async function ccReservar(intento){
 if(intento.anteriorId)return;
 const c=await ccCanal(intento.canalId);
 if(c){exige(c.codigo===intento.codigoCanal&&c.tvdContratoCanal==='RESERVA:'+intento._id&&!c.activo&&!c.enteOperador,'RESERVA_CANAL_INCONGRUENTE');return;}
 await verificaCodigo(COL.canales,'codigo',intento.codigoCanal,intento.canalId);
 const n=Number(intento.codigoCanal.slice(2));
 await insertarUnaVez(COL.canales,intento.canalId,{codigo:intento.codigoCanal,numero:n,nombre:'Canal '+intento.codigoCanal,descripcion:'',tipo:'VIRTUAL',rutaHls:'',playlistYoutube:'',playlistInterna:'',espacio:'',orden:n,enteOperador:'',eoCompartidas:[],esInsigniaEO:false,publicarHub:false,activo:false,tvdContratoCanal:'RESERVA:'+intento._id},x=>x.tvdContratoCanal==='RESERVA:'+intento._id&&x.codigo===intento.codigoCanal&&!x.activo&&!x.enteOperador);
}
async function ccCerrarIntento(i,estado){
 if(!i.anteriorId){
  const c=await ccCanal(i.canalId);
  if(c){exige(c.tvdContratoCanal==='RESERVA:'+i._id&&!c.activo&&!c.enteOperador,'RESERVA_CANAL_INCONGRUENTE');await wixData.remove(COL.canales,c._id,WRITE);}
 }
 return actualizar(i,CC_INT,{estado});
}
async function ccConciliar(i,pedidos){
 if(!['PENDIENTE','CONCILIANDO'].includes(i.estado))return i;
 // Una única orden nueva y no adjudicada. Nunca inferir EO por identidad del comprador.
 let candidatos=[];
 if(i.ordenId){
  const o=pedidos.find(o=>ccId(o)===i.ordenId);
  if(o)candidatos=[o];
 }else{
  for(const o of pedidos){
   if((i.previas||[]).includes(ccId(o))||!(ccFecha(o._createdDate||o.createdDate)>=ccFecha(i.desde)-1000))continue;
   if(!ccActiva(o)&&!ccPendiente(o))continue;
   const vinculo=await ccContrato(ccId(o));
   if(!vinculo||vinculo.intentoId===i._id)candidatos.push(o);
  }
 }
 if(candidatos.length>1)return i; // no atribuir una compra ambigua
 if(!candidatos.length){
  if(i.estado==='PENDIENTE'&&Date.now()>ccFecha(i.vence))return ccCerrarIntento(i,'VENCIDA');
  return i;
 }
 const o=candidatos[0];if(!ccActiva(o))return i;
 const oid=ccId(o), eo=await ccEO(i);if(!await ccPrincipal(eo))return i;
 if(i.ordenId!==oid)i=await actualizar(i,CC_INT,{estado:'CONCILIANDO',ordenId:oid});
 let contrato=await ccContrato(oid);
 if(!contrato)contrato=await insertarUnaVez(CC_SUS,oid,{title:i.codigoCanal,planId:PLAN_CANAL,buyerMemberId:i.buyerMemberId,eoId:i.eoId,contexto:i.contexto,canalId:i.canalId,codigoCanal:i.codigoCanal,estado:'PENDIENTE',fechaVinculo:stamp(),intentoId:i._id,anteriorId:i.anteriorId||'',error:''},x=>x.intentoId===i._id&&x.eoId===i.eoId&&x.buyerMemberId===i.buyerMemberId);
 exige(contrato.intentoId===i._id&&contrato.canalId===i.canalId&&contrato.eoId===i.eoId,'ORDEN_CANAL_YA_VINCULADA');
 let c=await ccCanal(i.canalId);
 if(!c&&!i.anteriorId){await ccReservar(i);c=await ccCanal(i.canalId);}
 exige(c&&c.codigo===i.codigoCanal&&c.tipo==='VIRTUAL'&&c.esInsigniaEO!==true,'CANAL_RESERVADO_NO_DISPONIBLE');
 await verificaCodigo(COL.canales,'codigo',c.codigo,c._id);
 if(i.anteriorId){
  const anterior=await ccContrato(i.anteriorId);
  exige(anterior&&anterior.eoId===i.eoId&&ccPropio(anterior,c)&&['SUSPENDIDO','REEMPLAZADO'].includes(anterior.estado),'REACTIVACION_NO_DISPONIBLE');
  exige(c.tvdContratoCanal===anterior._id||c.tvdContratoCanal===oid,'REACTIVACION_NO_CONGRUENTE');
  const prev=(await ccPedidos(anterior.buyerMemberId,true)).find(o=>ccId(o)===anterior._id);
  exige(!ccActiva(prev),'CANAL_YA_REACTIVADO');
  if(c.tvdContratoCanal!==oid)c=await actualizar(c,COL.canales,{tvdContratoCanal:oid,activo:false});
  if(anterior.estado!=='REEMPLAZADO')await actualizar(anterior,CC_SUS,{estado:'REEMPLAZADO'});
 }else if(c.tvdContratoCanal!==oid){
  exige(c.tvdContratoCanal==='RESERVA:'+i._id&&!c.enteOperador&&!c.activo,'RESERVA_CANAL_INCONGRUENTE');
  c=await actualizar(c,COL.canales,{tvdContratoCanal:oid,enteOperador:i.contexto,eoTitular:i.eoId,activo:false,publicarHub:false});
 }
 exige(ccPropio(contrato,c)&&c.tvdContratoCanal===oid,'CANAL_CONTRATO_INCONGRUENTE');
 if(contrato.estado!=='VIGENTE')contrato=await actualizar(contrato,CC_SUS,{estado:'VIGENTE',fechaSuspension:null,error:''});
 if(!c.activo)await actualizar(c,COL.canales,{activo:true});
 return actualizar(i,CC_INT,{estado:'COMPLETA'});
}

// Sólo se invoca con un contexto EO autenticado por tvdPanel.
export async function tvdPrepararCompraCanal(c,anteriorId=''){
 const memberId=ccComprador(c);
 exige(!anteriorId||idOK(anteriorId),'CANALES_REACTIVACION_INVALIDA');
 return conBloqueo(async()=>{
  exige(await ccPrincipal(c.eo),'SUSCRIPCION_NO_VIGENTE');
  const pedidos=await ccPedidos(memberId,true);
  for(const i of await ccIntenciones(memberId))await ccConciliar(i,pedidos);
  const pendientes=await ccIntenciones(memberId);
  exige(pendientes.length<=1,'CANALES_COMPRA_AMBIGUA');
  const actual=pendientes[0];
  if(actual){
   exige(actual.eoId===c.eo._id&&(actual.anteriorId||'')===anteriorId,'CANALES_COMPRA_PENDIENTE_EN_OTRA_CUENTA');
   exige(actual.estado==='PENDIENTE'&&ccFecha(actual.vence)>Date.now(),'CANALES_COMPRA_EN_VERIFICACION');
   exige(!pedidos.some(o=>!(actual.previas||[]).includes(ccId(o))&&(ccActiva(o)||ccPendiente(o))),'CANALES_COMPRA_EN_VERIFICACION');
   await ccReservar(actual);
   return {planId:PLAN_CANAL};
  }
  for(const o of pedidos.filter(o=>ccActiva(o)||ccPendiente(o)))exige(await ccContrato(ccId(o)),'CANALES_ORDEN_SIN_ASIGNAR_CONTACTA_SOPORTE');
  let codigoCanal='',canalId='';
  if(anteriorId){
   const a=await ccContrato(anteriorId),canal=a&&await ccCanal(a.canalId);
   exige(a&&a.eoId===c.eo._id&&a.contexto===c.eo.codigoContexto&&a.estado==='SUSPENDIDO'&&ccPropio(a,canal)&&canal.tvdContratoCanal===a._id&&Date.now()-ccFecha(a.fechaSuspension)<CC_RESERVA,'CANALES_REACTIVACION_NO_DISPONIBLE');
   exige(!(await ccPedidos(a.buyerMemberId,true)).some(o=>ccId(o)===a._id&&ccActiva(o)),'CANAL_YA_REACTIVADO');
   codigoCanal=a.codigoCanal;canalId=a.canalId;
  }else{
   codigoCanal=await ccCodigoDisponible();exige(codigoCanal,'SIN_CANALES_DISPONIBLES');
   canalId=randomUUID();
  }
  const ahora=Date.now(),i=await wixData.insert(CC_INT,{_id:randomUUID(),title:c.eo.codigoEO+' · '+codigoCanal,buyerMemberId:memberId,eoId:c.eo._id,contexto:c.eo.codigoContexto,canalId,codigoCanal,anteriorId,estado:'PENDIENTE',desde:new Date(ahora),vence:new Date(ahora+CC_DIA),previas:pedidos.map(ccId)},WRITE);
  await ccReservar(i);
  return {planId:PLAN_CANAL};
 });
}

// Consulta para todos los puntos de entrada de señal y monitor. Un canal manual no cambia.
export async function tvdCanalComercialDisponible(c){
 if(!c?.tvdContratoCanal)return true;
 if(c.activo!==true||c.tvdContratoCanal.startsWith('RESERVA:'))return false;
 try{
  const r=await ccContrato(c.tvdContratoCanal);
  if(!ccPropio(r,c)||r.estado!=='VIGENTE'||r.planId!==PLAN_CANAL)return false;
  const eo=await ccEO(r);
  return !!eo&&await tvdVigenciaEO(eo)===true&&(await ccPedidos(r.buyerMemberId)).some(o=>ccId(o)===r._id&&ccActiva(o));
 }catch(e){console.warn('TVD Canales: vigencia no verificada',c.codigo,e?.message);return false;}
}

// Liberación estrictamente por identidad del registro y código de canal. Nunca elimina playlists,
 // catálogo ni recursos compartidos. Si hay cargas Drive, retiene la reserva para revisión.
async function ccLimpiarSuperposiciones(r){
 const col='TVD_SuperposicionesRevisiones';
 const a=await wixData.query(col).eq('eoId',r.eoId).eq('contexto',r.contexto).descending('revision').limit(1).find(READ);
 const row=a.items[0],s=row?.datos;if(!s)return;
 const p=s.publicaciones?.[r.codigoCanal],d=s.borrador?.asignaciones;
 if(!p&&!Object.prototype.hasOwnProperty.call(d||{},r.codigoCanal))return;
 exige(!p||p.canalRegistroId===r.canalId,'SUPERPOSICION_REQUIERE_REVISION');
 const asignaciones={...d},publicaciones={...s.publicaciones};
 delete asignaciones[r.codigoCanal];delete publicaciones[r.codigoCanal];
 const siguiente={...s,revision:s.revision+1,borrador:{...s.borrador,asignaciones},publicaciones};
 const _id=createHash('sha256').update(r.eoId+'|'+r.contexto+'|'+siguiente.revision).digest('hex').slice(0,36);
 await wixData.insert(col,{_id,eoId:r.eoId,contexto:r.contexto,revision:siguiente.revision,datos:siguiente},WRITE);
}
async function ccEliminarFilas(col,campo,valor){
 const rows=await todos(wixData.query(col).eq(campo,valor));
 for(const x of rows)await wixData.remove(col,x._id,WRITE);
}
async function ccLiberar(r,c){
 if(r.estado!=='LIBERANDO')r=await actualizar(r,CC_SUS,{estado:'LIBERANDO'});
 if(c){
  exige(ccPropio(r,c)&&c.tvdContratoCanal===r._id&&!c.activo,'LIBERACION_CANAL_INCONGRUENTE');
  await verificaCodigo(COL.canales,'codigo',c.codigo,c._id);
  exige(!(await todos(wixData.query('TVD_CargasDrive').eq('canal',c.codigo))).length,'LIBERACION_REQUIERE_REVISION_DRIVE');
  await ccLimpiarSuperposiciones(r);
  for(const col of ['TVD_Parrilla','TVD_EstadoCanal','TVD_ParrillaRevisiones','TVD_Salidas','TVD_AudienciaSesiones'])await ccEliminarFilas(col,'canalId',c.codigo);
  await ccEliminarFilas('TVD_ProgramacionConfig','_id',c._id);
  await ccEliminarFilas('TVD_Monitor_EO','canal',c._id);
  await wixData.remove(COL.canales,c._id,WRITE);
 }
 await actualizar(r,CC_SUS,{estado:'LIBERADO',error:''});
}
async function ccRevisarContrato(r,pedidos){
 if(!['VIGENTE','SUSPENDIDO','LIBERANDO'].includes(r.estado))return;
 const c=await ccCanal(r.canalId);
 if(r.estado==='LIBERANDO'){await ccLiberar(r,c);return;}
 exige(ccPropio(r,c)&&c.tvdContratoCanal===r._id,'CANAL_CONTRATO_INCONGRUENTE');
 const o=pedidos.find(o=>ccId(o)===r._id);
 // Ausencia de una orden conocida no demuestra vencimiento; no borrar/reescribir por una consulta incompleta.
 exige(o,'CANALES_ORDEN_NO_LOCALIZADA');
 const base=await ccPrincipal(await ccEO(r)),activa=ccActiva(o);
 if(activa&&base){
  if(r.estado!=='VIGENTE')await actualizar(r,CC_SUS,{estado:'VIGENTE',fechaSuspension:null,error:''});
  if(!c.activo)await actualizar(c,COL.canales,{activo:true});
  return;
 }
 if(c.activo)await actualizar(c,COL.canales,{activo:false});
 // Solo el cese de la suscripción secundaria inicia el plazo de liberación. Si la principal
 // deja de estar vigente, el canal pagado queda oculto sin liberar mientras siga contratado.
 const fechaSuspension=activa?null:(r.fechaSuspension||stamp());
 if(r.estado!=='SUSPENDIDO'||(!r.fechaSuspension&&fechaSuspension)||(r.fechaSuspension&&!fechaSuspension))r=await actualizar(r,CC_SUS,{estado:'SUSPENDIDO',fechaSuspension});
 if(!activa&&fechaSuspension&&Date.now()-ccFecha(fechaSuspension)>=CC_RESERVA){
  const reactivaciones=await todos(wixData.query(CC_INT).eq('anteriorId',r._id).hasSome('estado',['PENDIENTE','CONCILIANDO']));
  if(!reactivaciones.length)await ccLiberar(r,await ccCanal(c._id));
 }
}

export async function tvdCanalesCompraEstado(c){
 exige(c?.vigente&&c.eo?._id,'SUSCRIPCION_NO_VIGENTE');
 const admin=c.rol==='ADM_PRINCIPAL',memberId=c.admin?.memberId;
 let mensaje='',pendiente=false,disponible=false,puedeComprar=false,continuarAnterior='';
 if(admin){
  try{
   await conBloqueo(async()=>{
    const pedidos=await ccPedidos(memberId,true);
    for(const i of await ccIntenciones(memberId))await ccConciliar(i,pedidos);
    const pend=await ccIntenciones(memberId);
    pendiente=pend.length>0;
    const otra=pend.some(i=>i.eoId!==c.eo._id);
    const huerfana=(await Promise.all(pedidos.filter(o=>ccActiva(o)||ccPendiente(o)).map(o=>ccContrato(ccId(o))))).some(x=>!x);
    const estadoPendiente=pend[0];
    const nueva=estadoPendiente&&!estadoPendiente.anteriorId&&estadoPendiente.eoId===c.eo._id&&estadoPendiente.estado==='PENDIENTE'&&ccFecha(estadoPendiente.vence)>Date.now();
    const sinOrden=estadoPendiente&&!pedidos.some(o=>!(estadoPendiente.previas||[]).includes(ccId(o))&&(ccActiva(o)||ccPendiente(o)));
    const sinCompraNueva=nueva&&sinOrden;
    if(sinOrden&&estadoPendiente.eoId===c.eo._id&&estadoPendiente.estado==='PENDIENTE'&&ccFecha(estadoPendiente.vence)>Date.now())continuarAnterior=estadoPendiente.anteriorId||'';
    disponible=!!await ccCodigoDisponible();
    puedeComprar=(!pendiente&&!huerfana&&disponible)||!!sinCompraNueva;
    if(otra)mensaje='Existe una contratación en verificación en otra cuenta.';
    else if(pendiente)mensaje=(sinCompraNueva||continuarAnterior)?'Puedes continuar la contratación iniciada.':'Verificando la contratación. No vuelvas a pagar.';
    else if(huerfana)mensaje='Existe una orden sin asignar. Contacta a soporte antes de contratar otro canal.';
    else if(!disponible)mensaje='No hay códigos disponibles para nuevos canales.';
    for(const r of await todos(wixData.query(CC_SUS).eq('eoId',c.eo._id).hasSome('estado',['VIGENTE','SUSPENDIDO','LIBERANDO']))){
     try{await ccRevisarContrato(r,await ccPedidos(r.buyerMemberId,true));}catch(e){console.warn('TVD Canales: revisión pendiente',r.codigoCanal,e?.message);}
    }
   });
  }catch(e){mensaje='No se pudo verificar la contratación. Intenta nuevamente.';puedeComprar=false;console.warn('TVD Canales consulta',e?.message);}
 }
 const registros=await todos(wixData.query(CC_SUS).eq('eoId',c.eo._id).hasSome('estado',['VIGENTE','SUSPENDIDO','PENDIENTE','LIBERANDO']));
 const canales=[];
 for(const r of registros){
  const canal=await ccCanal(r.canalId);
  if(!ccPropio(r,canal)||canal.tvdContratoCanal!==r._id)continue;
  const vigente=r.estado==='VIGENTE'&&await tvdCanalComercialDisponible(canal);
  const vence=r.fechaSuspension?new Date(ccFecha(r.fechaSuspension)+CC_RESERVA).toISOString():null;
  canales.push({id:r._id,codigo:r.codigoCanal,nombre:canal.nombre||r.codigoCanal,estado:vigente?'Vigente':r.estado==='LIBERANDO'?'En liberación':r.estado==='PENDIENTE'?'En verificación':'Suspendido',vigente,vence,puedeReactivar:admin&&(!pendiente||continuarAnterior===r._id)&&r.estado==='SUSPENDIDO'&&!!vence&&Date.parse(vence)>Date.now()});
 }
 return {canales,puedeComprar,pendiente,mensaje};
}

// Job recuperable. Una caída no habilita una orden sin verificar. El mismo bloqueo serializa
// la reserva de un código con el alta de insignias y el retorno del checkout.
export async function tvdCanalesComercialesJob(){
 try{
  await conBloqueo(async()=>{
   const intentos=await todos(wixData.query(CC_INT).hasSome('estado',['PENDIENTE','CONCILIANDO']));
   for(const i of intentos)try{await ccConciliar(i,await ccPedidos(i.buyerMemberId,true));}catch(e){console.warn('TVD Canales conciliación',i.codigoCanal,e?.message);}
   const contratos=await todos(wixData.query(CC_SUS).hasSome('estado',['VIGENTE','SUSPENDIDO','LIBERANDO']));
   for(const r of contratos)try{await ccRevisarContrato(r,await ccPedidos(r.buyerMemberId,true));}catch(e){console.warn('TVD Canales vigencia/liberación',r.codigoCanal,e?.message);}
  });
 }catch(e){console.warn('TVD Canales job',e?.message);}
}
