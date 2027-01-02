// SCaD SYS · Métodos ADM Principal Mercado Pago · v0.1.0
import {webMethod,Permissions} from 'wix-web-module';
import {mercadoPagoServicio} from 'backend/sysPagosMercadoPagoServicio';
const allowed=new Set(['MP_CONTEXTO','MP_AUTORIZACION','MP_INTEGRIDAD','MP_CONFIG','MP_ENTORNO','MP_NO_DISPONIBLE','MP_CALLBACK','MP_REINTENTO','MP_RED','MP_PROVEEDOR','MP_PROTOCOLO']);
const call=async fn=>{try{return {ok:true,data:await fn()};}catch(e){return allowed.has(e?.code)?{ok:false,code:e.code,mensaje:e.message}:{ok:false,code:'ERROR',mensaje:'No se pudo completar la vinculación de Mercado Pago. Contacta a SCaD.'};}};
export const sysMPEstado=webMethod(Permissions.SiteMember,p=>call(()=>mercadoPagoServicio.estado(p)));
export const sysMPConectar=webMethod(Permissions.SiteMember,p=>call(()=>mercadoPagoServicio.conectar(p)));
export const sysMPFinalizar=webMethod(Permissions.SiteMember,p=>call(()=>mercadoPagoServicio.finalizar(p)));
