// Simulación mínima de wix-data para pruebas (query encadenable, insert, update, get).
export function fakeData(seed = {}) {
  const tables = new Map(Object.entries(seed).map(([k, rows]) => [k, rows.map(r => ({ ...r }))]));
  let n = 0;
  const rows = col => { if (!tables.has(col)) tables.set(col, []); return tables.get(col); };
  function query(col) {
    const filters = [];
    let limit = 1000;
    const q = {
      eq(f, v) { filters.push(r => r[f] === v); return q; },
      hasSome(f, vs) { filters.push(r => vs.includes(r[f])); return q; },
      isNotEmpty(f) { filters.push(r => r[f] !== undefined && r[f] !== null && r[f] !== ''); return q; },
      limit(x) { limit = x; return q; },
      async find() {
        const all = rows(col).filter(r => filters.every(f => f(r)));
        const page = (start) => ({
          items: all.slice(start, start + limit).map(r => ({ ...r })),
          hasNext: () => start + limit < all.length,
          next: async () => page(start + limit)
        });
        return page(0);
      }
    };
    return q;
  }
  return {
    tables,
    query,
    async insert(col, item) { const saved = { _id: item._id || `${col}-${++n}`, ...item }; rows(col).push(saved); return { ...saved }; },
    async update(col, item) { const list = rows(col); const i = list.findIndex(r => r._id === item._id); if (i < 0) throw new Error('no existe'); list[i] = { ...item }; return { ...item }; },
    async get(col, id) { const r = rows(col).find(x => x._id === id); return r ? { ...r } : null; }
  };
}

export function fakeOrders(byMember = {}) {
  const calls = [];
  async function listarOrdenes(o) {
    calls.push(o);
    const out = [];
    // Cada entrada: 'planId' (orden activa) u { planId, status, endDate }.
    for (const m of o.buyerIds) for (const e of byMember[m] || []) {
      const ord = typeof e === 'string' ? { planId: e, status: 'ACTIVE' } : { ...e };
      if (!o.planIds.includes(ord.planId)) continue;
      if (o.orderStatuses && !o.orderStatuses.includes(ord.status)) continue;
      out.push({ ...ord, buyer: { memberId: m } });
    }
    return { orders: out };
  }
  return { listarOrdenes, calls, set(member, plans) { byMember[member] = plans; } };
}
