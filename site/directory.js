// 经营产品名录：按需下载分片。构建脚本也用这里的 grams 和 bucket。
import { norm } from './search.js';
export const BUCKETS = 1024;
export const grams = s => { const n = norm(s), out = []; for (let i = 0; i + 1 < n.length; i++) out.push(n.slice(i, i + 2)); return out; };
export const bucket = g => { let h = 2166136261; for (let i = 0; i < g.length; i++) h = Math.imul(h ^ g.charCodeAt(i), 16777619) >>> 0; return h % BUCKETS; };
const load = async u => { const r = await fetch(u); if (!r.ok) throw Error(r.status); return r.json(); };

export function open(get = load) {
  const memo = new Map(), once = u => { if (!memo.has(u)) { const p = get('dir/' + u + '.json'); memo.set(u, p); p.catch(() => memo.delete(u)); } return memo.get(u); };
  const meta = () => once('meta');
  const shard = i => once('d/' + i);
  // 返回序号列表；null 表示这些字太常见，没法用来筛选
  async function lookup(kind, n) {
    const gs = [...new Set(grams(n))], lists = await Promise.all(gs.map(async g => (await once(`${kind}/${bucket(g)}`))[g]));
    if (lists.some(l => l === undefined)) return [];
    const use = lists.filter(Boolean).map(l => { let x = 0; return l.map(v => x += v); }).sort((a, b) => a.length - b.length);
    if (!use.length) return null;
    return use.slice(1).reduce((a, b) => { const s = new Set(b); return a.filter(x => s.has(x)); }, use[0]);
  }
  async function at(ids) {
    const { starts } = await meta();
    return Promise.all(ids.map(async i => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; starts[m] <= i ? lo = m : hi = m - 1; } return (await shard(lo))[i - starts[lo]]; }));
  }
  const names = d => [d.name, d.short, d.ticker].filter(Boolean).map(norm);
  return {
    meta,
    page: (k, p) => once(`k/${k}-${p}`),
    async byId(id) { if (!/^w[0-9a-f]{12}$/.test(id)) return; return (await shard(parseInt(id.slice(1, 4), 16)).catch(() => [])).find(d => d.id === id); },
    // 企业名优先，其次产品名。next(n) 每次取回下一批
    async search(q, nameOnly = false) {
      const n = norm(q); if (n.length < 2) return { total: 0, exact: null, next: async () => [] };
      const [a, b] = await Promise.all([lookup('n', n), nameOnly ? [] : lookup('p', n)]), broad = !a || !b;
      const A = a || [], had = new Set(A), rest = (b || []).filter(x => !had.has(x));
      // 名称命中的先取前 60 家，把完全相同的、核对过的排前面
      const score = d => (names(d).includes(n) ? 0 : 10) + (d.review === 'list' ? 1 : 0) + (d.ticker ? 0 : .5);
      const head = (await at(A.slice(0, 60))).filter(d => names(d).some(x => x.includes(n))).sort((x, y) => score(x) - score(y));
      const queue = [...A.slice(60), ...rest], ready = [...head];
      const hit = d => names(d).some(x => x.includes(n)) || [...d.products, ...(d.extra || [])].some(p => norm(p).includes(n));
      return {
        total: head.length + queue.length, broad, exact: head[0] && names(head[0]).includes(n) ? head[0] : null,
        async next(k) { while (ready.length < k && queue.length) ready.push(...(await at(queue.splice(0, k))).filter(hit)); return ready.splice(0, k); },
        more: () => ready.length + queue.length > 0,
      };
    },
  };
}
