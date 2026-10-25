import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearComercial, ASISTENCIA_SYS } from '../backend/sysComercialCore.js';
import { fakeData, fakeOrders } from './fake-data.mjs';

const CFG = {
  APP: 'LOT',
  PLANES: [{ id: 'p-basico', nivel: 'BASICO' }, { id: 'p-estandar', nivel: 'ESTANDAR' }, { id: 'p-pro', nivel: 'PRO' }],
  NIVELES: ['BASICO', 'ESTANDAR', 'PRO'],
  NIVEL_CORTESIA: 'PRO'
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
  assert.equal(r.eo.accesoPricing, true);
  assert.deepEqual(r.eo.pricingPlanIds, ['p-basico', 'p-estandar', 'p-pro']);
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

test('vigencia: cortesía siempre vigente; comercial según el plan del titular, con caché de 10 min', async () => {
  const { C, ord, avanzar } = setup({ planes: { m1: ['p-pro'] } });
  assert.equal(await C.vigenciaEO({ _id: 'cortesia', activo: true }), true);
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

test('nivel de la EO: cortesía usa el nivel de cortesía; comercial el plan del titular', async () => {
  const { C, ord } = setup({ planes: { m1: ['p-basico'] } });
  assert.equal(await C.nivelEO({ _id: 'x' }), 'PRO');
  const { eo } = await C.registrarEO({ memberId: 'm1', loginEmail: 'a@b.mx' }, DATOS);
  assert.equal(await C.nivelEO(eo), 'BASICO');
  ord.set('m1', ['p-pro']);
  assert.equal(await C.nivelEO(eo), 'PRO');
});
