import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearComercial, ASISTENCIA_SYS } from '../backend/sysComercialCore.js';
import { fakeData, fakeOrders } from './fake-data.mjs';

const CFG = {
  APP: 'LOT',
  PLANES: [{ id: 'p-basico', nivel: 'BASICO' }, { id: 'p-estandar', nivel: 'ESTANDAR' }, { id: 'p-pro', nivel: 'PRO' }],
  NIVELES: ['BASICO', 'ESTANDAR', 'PRO']
};
const DATOS = { nombre: 'Salón Fiesta', nombrePersona: 'Ana', apellidoPaterno: 'Ruiz', apellidoMaterno: 'Paz', nombreVisible: 'Ana Ruiz', telefono: '442 123 4567' };

function setup({ planes = {}, seed = {}, reloj } = {}) {
  const data = fakeData({ SCaD_EO: [{ _id: 'eo-otro', app: 'REDES', codigoEO: 'EO007', codigoCliente: 'CFCX' }], SCaD_USR: [{ _id: 'u0', codigoUSR: 'USR0041' }], ...seed });
  const ord = fakeOrders(planes);
  let t = reloj || Date.parse('2026-10-25T18:00:00Z');
  const C = crearComercial({ cfg: CFG, data, listarOrdenes: ord.listarOrdenes, ahora: () => new Date(t) });
  return { C, data, ord, avanzar: ms => { t += ms; } };
}

test('nivel vigente: el más alto de los planes activos de la APP', async () => {
  const { C } = setup({ planes: { m1: ['p-basico', 'p-pro', 'plan-de-otra-app'] } });
  assert.equal(await C.nivelDeMiembro('m1'), 'PRO');
  assert.equal(await C.nivelDeMiembro('sin-plan'), '');
});

test('registro por autoservicio: USR titular, Asistencia SYS como admSys y EO comercial', async () => {
  const { C, data } = setup({ planes: { m1: ['p-estandar'] } });
  const r = await C.registrarEO({ memberId: 'm1', loginEmail: 'Ana@Correo.mx' }, DATOS);
  assert.equal(r.nivel, 'ESTANDAR');
  assert.equal(r.eo.codigoEO, 'EO008');
  assert.equal(r.eo.codigoContexto, 'EO008-LOT-SALONFIEST');
  assert.equal(r.eo.accesoPricing, false, 'los USR no pagan: política de SYS sin Pricing');
  assert.deepEqual(r.eo.pricingPlanIds, []);
  assert.match(r.eo.codigoAcceso, /^[A-HJ-NP-Z2-9]{8}$/, 'código de localización para que sus USR la encuentren');
  assert.equal(r.eo.modoAcceso, 'CONTROLADO'); assert.equal(r.eo.accesoCodigo, true); assert.equal(r.eo.accesoDirecto, true);
  assert.equal(r.eo.admPrincipal, r.usr._id);
  assert.equal(r.usr.codigoUSR, 'USR0042');
  assert.deepEqual(r.usr.roles, ['USU', 'ADM']);
  assert.equal(r.usr.email, 'ana@correo.mx');
  assert.equal(r.usr.telefono, '4421234567');
  const asistencia = await data.get('SCaD_USR', r.eo.admSys);
  assert.equal(asistencia.memberId, ASISTENCIA_SYS.memberId);
  assert.equal(asistencia.codigoUSR, 'USR0043');
  assert.equal(asistencia.enteOperador, r.eo.codigoContexto);
});

test('sin plan no se registra, y no se registra dos veces', async () => {
  const { C } = setup({ planes: { m1: ['p-basico'] } });
  await assert.rejects(C.registrarEO({ memberId: 'm2', loginEmail: 'x@y.mx' }, DATOS), /plan vigente/);
  await C.registrarEO({ memberId: 'm1', loginEmail: 'a@b.mx' }, DATOS);
  await assert.rejects(C.registrarEO({ memberId: 'm1', loginEmail: 'a@b.mx' }, { ...DATOS, nombre: 'Otra' }), /ya tiene una empresa/);
});

test('datos incompletos', async () => {
  const { C } = setup({ planes: { m1: ['p-basico'] } });
  await assert.rejects(C.registrarEO({ memberId: 'm1' }, { ...DATOS, apellidoMaterno: '' }), /apellidos/);
  await assert.rejects(C.registrarEO({ memberId: 'm1' }, { ...DATOS, nombre: 'X' }), /nombre de la empresa/);
});

test('vigencia: según el plan del titular, con caché de 10 min; una EO sin titular no opera', async () => {
  const { C, ord, avanzar } = setup({ planes: { m1: ['p-pro'] } });
  assert.equal(await C.vigenciaEO({ _id: 'sin-titular', activo: true }), false);
  const { eo } = await C.registrarEO({ memberId: 'm1', loginEmail: 'a@b.mx' }, DATOS);
  assert.equal(await C.vigenciaEO(eo), true);
  ord.set('m1', []); // el plan se canceló
  const consultas = ord.calls.length;
  assert.equal(await C.vigenciaEO(eo), true, 'dentro de los 10 minutos vale lo guardado');
  assert.equal(ord.calls.length, consultas, 'sin consultar Pricing');
  avanzar(10 * 60000 + 1);
  assert.equal(await C.vigenciaEO(eo), false, 'después se vuelve a consultar y queda suspendida');
  assert.equal(await C.vigenciaEO({ ...eo, activo: false }), false);
});

test('nivel de la EO: el plan del titular', async () => {
  const { C, ord } = setup({ planes: { m1: ['p-basico'] } });
  assert.equal(await C.nivelEO({ _id: 'x' }), '');
  const { eo } = await C.registrarEO({ memberId: 'm1', loginEmail: 'a@b.mx' }, DATOS);
  assert.equal(await C.nivelEO(eo), 'BASICO');
  ord.set('m1', ['p-pro']);
  assert.equal(await C.nivelEO(eo), 'PRO');
});

const DIA = 24 * 3600000;

test('EO vencidas: titular sin plan 30 días después del fin de su última orden', async () => {
  const { C, ord, avanzar } = setup({ planes: { m1: ['p-basico'], m2: ['p-pro'] } });
  const a = await C.registrarEO({ memberId: 'm1', loginEmail: 'a@b.mx' }, DATOS);
  await C.registrarEO({ memberId: 'm2', loginEmail: 'c@d.mx' }, { ...DATOS, nombre: 'Otra Sala' });
  ord.set('m1', [{ planId: 'p-basico', status: 'CANCELED', endDate: '2026-10-25T18:00:00Z' }]);
  avanzar(29 * DIA);
  assert.deepEqual(await C.eosVencidas(30), [], 'aún dentro de los 30 días');
  avanzar(1 * DIA);
  const v = await C.eosVencidas(30);
  assert.deepEqual(v.map(e => e._id), [a.eo._id], 'sólo la EO sin plan; la cortesía y la vigente no');
});

test('sin respuesta de Pricing no se declara vencida ninguna EO', async () => {
  const data = fakeData({});
  const ok = fakeOrders({ m1: ['p-basico'] });
  const C1 = crearComercial({ cfg: CFG, data, listarOrdenes: ok.listarOrdenes, ahora: () => new Date('2026-10-25T18:00:00Z') });
  await C1.registrarEO({ memberId: 'm1', loginEmail: 'a@b.mx' }, DATOS);
  const C2 = crearComercial({ cfg: CFG, data, listarOrdenes: async () => { throw new Error('caída'); }, ahora: () => new Date('2027-12-01T00:00:00Z') });
  assert.deepEqual(await C2.eosVencidas(30), []);
});

test('desactivar EO: la EO y todos sus usuarios quedan inactivos, sin borrarse; al volver a comprar se reactiva la misma', async () => {
  const { C, data, ord } = setup({ planes: { m1: ['p-estandar'] } });
  const { eo, usr } = await C.registrarEO({ memberId: 'm1', loginEmail: 'a@b.mx' }, DATOS);
  await data.insert('SCaD_USR', { _id: 'jug', app: 'LOT', enteOperador: eo.codigoContexto, activo: true, roles: ['USU'] });
  await C.desactivarEO(eo);
  const e = await data.get('SCaD_EO', eo._id);
  assert.equal(e.activo, false);
  assert.equal(e.motivoBaja, 'PLAN_VENCIDO');
  const usrs = [...data.tables.get('SCaD_USR')].filter(u => u.enteOperador === eo.codigoContexto);
  assert.equal(usrs.length, 3);
  assert.ok(usrs.every(u => u.activo === false));
  assert.equal(await C.vigenciaEO(e), false);

  ord.set('m1', ['p-pro']);
  const r = await C.registrarEO({ memberId: 'm1', loginEmail: 'a@b.mx' }, DATOS);
  assert.equal(r.reactivada, true);
  assert.equal(r.eo._id, eo._id, 'misma EO, mismo código');
  assert.equal(r.usr._id, usr._id);
  assert.equal(r.nivel, 'PRO');
  assert.equal((await data.get('SCaD_EO', eo._id)).activo, true);
  assert.equal((await data.get('SCaD_USR', 'jug')).activo, true, 'los jugadores dados de baja con la EO vuelven');
  assert.equal(await C.vigenciaEO(r.eo, { forzar: true }), true);
});

test('la política de acceso de USR (accesoPricing) no afecta la vigencia de la EO', async () => {
  const { C, data } = setup({ planes: { m1: ['p-basico'] } });
  const { eo } = await C.registrarEO({ memberId: 'm1', loginEmail: 'a@b.mx' }, DATOS);
  const conPricing = await data.update('SCaD_EO', { ...eo, accesoPricing: true, modoAcceso: 'CONTROLADO' });
  assert.equal(await C.vigenciaEO(conPricing, { forzar: true }), true);
  const sinCodigo = await data.update('SCaD_EO', { ...eo, accesoPricing: false, accesoCodigo: false, modoAcceso: 'SIN_CONFIGURAR' });
  assert.equal(await C.vigenciaEO(sinCodigo, { forzar: true }), true);
});

test('límites por nivel: se aplican al registrar y se sincronizan al cambiar de plan', async () => {
  const LIM = { BASICO: { limiteUsuarios: 20, limiteDocumentos: 0 }, PRO: { limiteUsuarios: 100, limiteDocumentos: 999 } };
  const data = fakeData({}); const ord = fakeOrders({ m1: ['p-basico'] });
  let t = Date.parse('2026-10-25T18:00:00Z');
  const C = crearComercial({ cfg: { ...CFG, LIMITES_NIVEL: LIM }, data, listarOrdenes: ord.listarOrdenes, ahora: () => new Date(t) });
  const { eo } = await C.registrarEO({ memberId: 'm1', loginEmail: 'a@b.mx' }, DATOS);
  assert.equal(eo.limiteUsuarios, 20); assert.equal(eo.limiteDocumentos, 0); assert.equal(eo.limiteRoles, 2);
  ord.set('m1', ['p-pro']); t += 10 * 60000 + 1;
  assert.equal(await C.vigenciaEO(eo), true);
  const e = await data.get('SCaD_EO', eo._id);
  assert.equal(e.limiteUsuarios, 100); assert.equal(e.limiteDocumentos, 999);
});
