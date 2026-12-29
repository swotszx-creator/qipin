export const norm = s => String(s).normalize('NFKC').toLowerCase().replace(/[\s·.,，。、\-()（）]/g, '');
// 返回 [{c, why}]：企业名和代码优先，其次是产品名（反查“谁在做这个产品”）。
export function search(list, q) {
  const n = norm(q);
  if (!n) return [];
  const out = [];
  for (const c of list) {
    let s = 0, why = '';
    for (const k of [c.name, c.nameEn, c.legalName, ...c.tickers, ...c.aliases]) {
      const x = norm(k), v = x === n ? 100 : x.startsWith(n) ? 80 : n.length > 1 && x.includes(n) ? 60 : 0;
      if (v > s) { s = v; why = [c.name, c.nameEn].includes(k) ? '' : k; }
    }
    if (s < 60 && n.length > 1) for (const p of c.products) {
      const v = norm(p.name).includes(n) ? 40 : norm(p.desc || '').includes(n) ? 30 : 0;
      if (v) { const w = v + 10 * p.amount / c.total; if (w > s) { s = w; why = '产品：' + p.name; } }
    }
    if (s < 30 && c.industry && norm(c.industry).includes(n)) { s = 20; why = '行业：' + c.industry; }
    if (!s && n.length > 1 && norm(c.summary).includes(n)) { s = 10; why = c.industry; }
    if (s) out.push({ c, why, s });
  }
  return out.sort((a, b) => b.s - a.s);
}
// 经营产品：企业名优先，其次产品名。首次搜索时把文字规整好并缓存。
export function searchOps(list, q, max = 200) {
  const n = norm(q), hit = [];
  if (n.length < 2) return [];
  for (const o of list) {
    o._n ??= norm(o.name); o._p ??= o.products.map(norm);
    const s = o._n === n ? 100 : o._n.includes(n) ? 60 : o._p.includes(n) ? 45 : o._p.some(p => p.includes(n)) ? 40 : 0;
    if (s) hit.push({ o, s });
  }
  return hit.sort((a, b) => b.s - a.s).slice(0, max).map(x => x.o);
}
