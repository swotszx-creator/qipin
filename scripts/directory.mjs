// 把二十多万家企业的名录拆成小文件，网页只下载用得到的那几个。
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { KINDS, OTHER, inKind } from '../site/render.js';
import { grams, bucket, BUCKETS } from '../site/directory.js';
export const idOf = name => 'w' + createHash('sha1').update(name).digest('hex').slice(0, 12);
export const plain = s => s.replace(/\s/g, '').replace(/（/g, '(').replace(/）/g, ')');
export const ROWS = 50, PAGES = 40, COMMON = 40000;
const rank = o => (o.review === undefined ? 0 : o.review === 'auto' ? 1 : o.review === 'given' ? 2 : 3) + (o.ticker ? 0 : .5);

export function buildDirectory(all, write) {
  const docs = [...all].sort((a, b) => a.id < b.id ? -1 : 1);
  if (docs.some((d, i) => i && d.id === docs[i - 1].id)) throw Error('企业 id 重复');
  // 企业资料：按 id 前三位分成 4096 份
  const starts = [], shards = Array.from({ length: 4096 }, () => []);
  for (const d of docs) shards[parseInt(d.id.slice(1, 4), 16)].push(d);
  let n = 0; shards.forEach((s, i) => { starts.push(n); n += s.length; if (s.length) write(`dir/d/${i}.json`, JSON.stringify(s)); });
  // 搜索索引：相邻两字 → 企业序号（差值）
  for (const [k, text] of [['n', d => [d.name, d.short, d.ticker]], ['p', d => [...d.products, ...(d.extra || [])]]]) {
    const post = new Map();
    docs.forEach((d, i) => { for (const g of new Set(text(d).filter(Boolean).flatMap(grams))) post.has(g) ? post.get(g).push(i) : post.set(g, [i]); });
    const files = Array.from({ length: BUCKETS }, () => ({}));
    for (const [g, l] of post) files[bucket(g)][g] = l.length > COMMON ? 0 : l.map((x, i) => i ? x - l[i - 1] : x);
    files.forEach((f, i) => write(`dir/${k}/${i}.json`, JSON.stringify(f)));
  }
  // 分类列表：核对过的、上市公司排在前面
  const order = docs.map((d, i) => [rank(d), i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => docs[x[1]]), counts = {};
  ['', ...KINDS, OTHER].forEach((k, i) => {
    const l = order.filter(o => inKind(o, k)); counts[k] = l.length;
    for (let p = 0; p < PAGES && p * ROWS < l.length; p++) write(`dir/k/${i}-${p}.json`, JSON.stringify(l.slice(p * ROWS, (p + 1) * ROWS)));
  });
  write('dir/meta.json', JSON.stringify({ counts, checked: docs.filter(d => d.review !== 'list' && d.review !== 'given').length, given: docs.filter(d => d.review === 'given').length, rows: ROWS, pages: PAGES, starts }));
}
