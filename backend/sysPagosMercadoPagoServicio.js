// SCaD SYS · Entorno Wix privado Mercado Pago · v0.1.0
import wixData from 'wix-data';
import {fetch} from 'wix-fetch';
import {getSecret} from 'wix-secrets-backend';
import {sysResolveEOAdminContext} from 'backend/sys.web';
import {crearMercadoPagoCore,crearCifradoMP} from 'backend/sysPagosMercadoPagoCore';
import {crearMercadoPagoOAuth} from 'backend/sysPagosMercadoPago';
const CON='SYS_PagosConexiones',OAUTH='SYS_PagosMPOAuth',READ={suppressAuth:true,consistentRead:true},WRITE={suppressAuth:true};
async function get(col,id){const rows=(await wixData.query(col).eq('_id',id).limit(2).find(READ)).items;if(rows.length>1)throw Error('Integridad');return rows[0]||null;}
const store={
  getConnection:id=>get(CON,id),insertConnection:row=>wixData.insert(CON,row,WRITE),updateConnection:row=>wixData.update(CON,row,WRITE),
  getOAuth:id=>get(OAUTH,id),insertOAuth:row=>wixData.insert(OAUTH,row,WRITE),updateOAuth:row=>wixData.update(OAUTH,row,WRITE),removeOAuth:id=>wixData.remove(OAUTH,id,WRITE)
};
export const mercadoPagoServicio=crearMercadoPagoCore({resolveAdmin:sysResolveEOAdminContext,store,oauth:crearMercadoPagoOAuth({fetch,getSecret}),cryptoBox:crearCifradoMP({getKey:()=>getSecret('SCAD_MP_TOKEN_KEY')})});
