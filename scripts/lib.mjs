import fs from 'node:fs';
import { idOf, plain } from './directory.mjs';
import { sourceLevel, KINDS } from '../site/render.js';
export const root = new URL('../', import.meta.url);
const read = p => JSON.parse(fs.readFileSync(new URL(p, root), 'utf8'));
export const hosts = read('data/source-hosts.json');
export const sponsors = read('data/sponsors.json');
const dir = d => fs.existsSync(new URL(d, root)) ? fs.readdirSync(new URL(d, root)).filter(f => f.endsWith('.json')).sort().map(f => ({ file: f, ...read(d + f) })) : [];
// 人工核对过的优先；同一代码的程序提取结果不再使用
const manual = dir('data/companies/'), known = new Set(manual.flatMap(c => c.tickers));
export const companies = [...manual, ...dir('data/auto/').filter(c => !c.tickers.some(t => known.has(t)))];

// 经营产品：官网写明、但没有收入数据。每行一家企业；人工核对的优先
const jsonl = p => fs.existsSync(new URL(p, root)) ? fs.readFileSync(new URL(p, root), 'utf8').split('\n').filter(l => l.trim()).map(l => JSON.parse(l)) : [];
const checked = jsonl('data/operating.jsonl'), seen = new Set(checked.map(o => o.name));
// 上市公司排在前面
export const operating = [...checked, ...jsonl('data/operating-auto.jsonl').filter(o => !seen.has(o.name))].sort((a, b) => !a.ticker - !b.ticker);
// 名录：由 import_products.py 从结果表合成，直接收录，未必核对过。核对过的企业以核对结果为准，只补上分类和代码
const raw = fs.existsSync(new URL('data/directory/', root)) ? fs.readdirSync(new URL('data/directory/', root)).filter(f => f.endsWith('.jsonl')).sort().flatMap(f => jsonl('data/directory/' + f)) : [];
const byName = new Map(operating.map(o => [plain(o.name), o]));
export const directory = [];
for (const { given, ...d } of raw) {
  const o = byName.get(plain(d.name));
  if (o) { for (const k of ['ticker', 'short', 'types']) if (d[k] && !o[k]) o[k] = d[k]; if (o.review === 'auto') { const m = d.products.filter(p => !o.products.includes(p)); if (m.length) o.extra = m; } }
  else directory.push({ id: idOf(d.name), ...d, review: given ? 'given' : 'list' });
}
export function directoryProblems(d) {
  const e = [];
  if (!d.name || !Array.isArray(d.products) || !d.products.length || d.products.some(p => typeof p !== 'string' || !p)) e.push('要有 name 和 products');
  if ([d.url, d.site].some(u => u !== undefined && !/^https?:\/\//i.test(u))) e.push('网址不对');
  if (d.types && !d.types.every(t => KINDS.includes(t))) e.push('types 不在分类名单内');
  if (Object.keys(d).some(k => !['id', 'name', 'products', 'url', 'site', 'third', 'ticker', 'short', 'types', 'review'].includes(k))) e.push('有不该公开的字段');
  return e;
}
export function operatingProblems(o) {
  const e = [];
  if (!/^w[0-9a-f]{12}$/.test(o.id || '')) e.push('id 不对');
  if (!o.name || !Array.isArray(o.products) || !o.products.length || o.products.some(p => typeof p !== 'string' || !p)) e.push('要有 name 和 products');
  if (!/^https?:\/\//.test(o.url || '') || !DAY.test(o.retrieved || '')) e.push('要有官网链接和核对日期');
  if (o.review !== undefined && o.review !== 'auto') e.push('review 只能是 auto 或不填');
  if (o.types !== undefined && !(Array.isArray(o.types) && o.types.every(t => KINDS.includes(t)))) e.push('types 不在分类名单内');
  if (o.ticker !== undefined && !/^\d{6}$/.test(o.ticker)) e.push('ticker 要是 6 位代码');
  return e;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export function problems(c, h = hosts) {
  const e = [];
  if (c.review !== undefined && c.review !== 'auto') e.push('review 只能是 auto 或不填');
  for (const k of ['id', 'name', ...(c.review ? [] : ['nameEn', 'industry']), 'legalName', 'country', 'summary', 'period', 'currency']) if (typeof c[k] !== 'string' || !c[k]) e.push(`缺少 ${k}`);
  if (!/^[a-z0-9-]+$/.test(c.id || '')) e.push('id 只能用小写字母、数字和连字符');
  if (c.file && c.file !== c.id + '.json') e.push('文件名要与 id 相同');
  for (const k of ['tickers', 'aliases', 'products', 'sources']) if (!Array.isArray(c[k])) return [...e, `${k} 要是数组`];
  if (!c.tickers.length) e.push('至少要有一个股票代码；未上市企业填 "未上市"');
  if (!(c.total > 0) || !(c.scale > 0)) e.push('total 和 scale 要大于 0');
  if (!c.products.length) e.push('至少要有一个产品');
  if (c.products.some(p => !p.name || !(p.amount > 0))) e.push('每个产品都要有 name 和大于 0 的 amount');
  if (c.products.some((p, i, a) => i && p.amount > a[i - 1].amount)) e.push('产品要按收入从高到低排列');
  const sum = c.products.reduce((s, p) => s + p.amount, 0);
  // 只容许四舍五入误差：每项最多差 1 个披露单位
  if (Math.abs(sum - c.total) > c.products.length) e.push(`产品合计 ${sum} 与总收入 ${c.total} 不符`);
  if (!c.sources.length) e.push('至少要有一个来源');
  for (const s of c.sources) {
    if (!s.title || !s.publisher || !DAY.test(s.retrieved || '')) e.push('来源要有 title、publisher 和 retrieved 日期');
    if (!sourceLevel(s.url, h)) e.push(`来源不在权威名单内：${s.url}`);
  }
  return e;
}
export function sponsorProblems(s, ids) {
  const e = [];
  if (!ids.includes(s.companyId)) e.push(`广告对应的企业不存在：${s.companyId}`);
  if (!s.title || !s.text || !/^https:\/\//.test(s.url || '')) e.push('广告要有 title、text 和 https 链接');
  if (!DAY.test(s.start || '') || !DAY.test(s.end || '') || s.start > s.end) e.push('广告起止日期不对');
  return e;
}
export function checkAll() {
  const e = companies.flatMap(c => problems(c).map(x => `${c.file}: ${x}`));
  const ids = [...companies, ...operating].map(c => c.id);
  const got = new Set(), twice = operating.map(o => o.id).filter(x => got.has(x) || !got.add(x));
  e.push(...operating.flatMap(o => operatingProblems(o).map(x => `经营产品 ${o.name}: ${x}`)), ...directory.flatMap(d => directoryProblems(d).map(x => `名录 ${d.name}: ${x}`)), ...twice.map(x => `经营产品 id 重复：${x}`));
  return e.concat(sponsors.flatMap((s, i) => sponsorProblems(s, ids).map(x => `sponsors[${i}]: ${x}`)));
}
