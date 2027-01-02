// SCaD SYS v0.1.0 · incorporar únicamente tras cotejar backend/http-functions.js en Wix.
// El archivo global ya importa response de wix-http-functions.
import {mercadoPagoServicio} from 'backend/sysPagosMercadoPagoServicio';
export async function get_sysMercadoPagoOAuth(request){
  try{
    const url=await mercadoPagoServicio.callback({state:request.query?.state,code:request.query?.code,error:request.query?.error});
    return response({status:303,headers:{Location:url,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
  }catch{
    return response({status:400,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'},body:'La autorización de Mercado Pago no es válida o venció. Regresa al panel de tu EO e inicia de nuevo.'});
  }
}
