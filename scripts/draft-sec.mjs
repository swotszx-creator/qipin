// 用法：SEC_CONTACT=you@example.com npm run draft:sec -- AMZN
// 从 SEC 取企业名称和最新年报链接，生成草稿。产品收入需要人工对照原文填写。
import fs from 'node:fs';
import { root } from './lib.mjs';
export function latestAnnual(sub) {
  const r = sub.filings.recent, i = r.form.findIndex(f => f === '10-K' || f === '20-F');
  if (i < 0) return null;
  return { form: r.form[i], period: r.reportDate[i], url: `https://www.sec.gov/Archives/edgar/data/${Number(sub.cik)}/${r.accessionNumber[i].replaceAll('-', '')}/${r.primaryDocument[i]}` };
}
export function draft(sub, ticker, today) {
  const a = latestAnnual(sub);
  if (!a) throw Error('没有找到 10-K 或 20-F');
  return { id: ticker.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name: '', nameEn: sub.name, legalName: sub.name, tickers: [ticker], aliases: [], country: '', industry: sub.sicDescription || '', summary: '', period: `截至 ${a.period}`, currency: 'USD', scale: 1e6, total: 0, products: [],
    sources: [{ title: `${sub.name} Form ${a.form}`, publisher: '美国证券交易委员会 SEC', url: a.url, retrieved: today }] };
}
if (process.argv[1]?.endsWith('draft-sec.mjs')) {
  const t = (process.argv[2] || '').toUpperCase(), who = process.env.SEC_CONTACT;
  if (!t || !who) { console.error('用法：SEC_CONTACT=邮箱 npm run draft:sec -- 股票代码（SEC 要求注明联系方式）'); process.exit(1); }
  const get = async u => { const r = await fetch(u, { headers: { 'user-agent': `qipin ${who}` } }); if (!r.ok) throw Error(`${u} 返回 ${r.status}`); return r.json(); };
  const hit = Object.values(await get('https://www.sec.gov/files/company_tickers.json')).find(x => x.ticker === t);
  if (!hit) { console.error(`SEC 没有代码 ${t}`); process.exit(1); }
  const sub = await get(`https://data.sec.gov/submissions/CIK${String(hit.cik_str).padStart(10, '0')}.json`);
  const c = draft(sub, t, new Date().toISOString().slice(0, 10)), p = `data/drafts/${c.id}.json`;
  fs.mkdirSync(new URL('data/drafts/', root), { recursive: true });
  fs.writeFileSync(new URL(p, root), JSON.stringify(c, null, 2) + '\n');
  console.log(`草稿在 ${p}。对照 ${c.sources[0].url} 填完后移到 data/companies/`);
}
