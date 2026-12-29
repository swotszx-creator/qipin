import fs from 'node:fs';
import { root, companies, operating, directory, sponsors, hosts, checkAll } from './lib.mjs';
import { config } from '../site/config.js';
import { renderCompany, renderOperating, sourceLevel, esc } from '../site/render.js';

import { buildDirectory, plain } from './directory.mjs';
const bad = checkAll();
if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
const out = new URL('dist/', root), w = (p, s) => { const u = new URL(p, out); fs.mkdirSync(new URL('.', u), { recursive: true }); fs.writeFileSync(u, s); };
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(new URL('site/', root), out, { recursive: true });

// 同一家企业两类数据都有时，合并到一页
const own = new Map([...directory, ...operating].map(o => [plain(o.name), o])), legal = new Set(companies.map(c => plain(c.legalName)));
const ops = operating.filter(o => !legal.has(plain(o.name)));
const list = companies.map(({ file, ...c }) => ({ ...c, ...(own.has(plain(c.legalName)) ? { operating: own.get(plain(c.legalName)) } : {}), sources: c.sources.map(s => ({ ...s, level: sourceLevel(s.url, hosts) })) }));
w('data.json', JSON.stringify({ license: 'CC BY 4.0', companies: list, sponsors }));

w('operating.json', JSON.stringify({ license: 'CC BY 4.0', companies: ops }));   // 供整份下载，只含核对过的
buildDirectory([...ops, ...directory.filter(d => !legal.has(plain(d.name)))], w);

const site = config.siteUrl.replace(/\/$/, '');
let home = fs.readFileSync(new URL('site/index.html', root), 'utf8');
home = home.replace('<!--HEAD-->', site ? `<link rel="canonical" href="${esc(site)}/">` : '')
  .replace('<!--NOSCRIPT-->', `<noscript><div class="band"><p><a href="company/">全部企业</a></p></div></noscript>`);
w('company/index.html', `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>全部企业 - ${esc(config.name)}</title><link rel="stylesheet" href="../style.css"></head><body><main class="band"><h1>全部企业</h1>${list.map(c => `<p><a href="${c.id}/">${esc(c.name)}主营产品</a></p>`).join('')}${ops.map(o => `<p><a href="${o.id}/">${esc(o.name)}经营产品</a></p>`).join('')}</main></body></html>`);
w('index.html', home);

// 每家企业一张不依赖脚本的静态页，供搜索引擎收录。广告按日期显示，所以只在动态页展示。
for (const c of list) {
  const ld = { '@context': 'https://schema.org', '@type': 'Corporation', name: c.name, alternateName: c.nameEn, legalName: c.legalName, tickerSymbol: c.tickers[0], description: c.summary, makesOffer: c.products.map(p => ({ '@type': 'Offer', itemOffered: { '@type': 'Product', name: p.name } })) };
  w(`company/${c.id}/index.html`, `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(c.name)}主营产品与收入构成 - ${esc(config.name)}</title>
<meta name="description" content="${esc(c.summary + '数据来自' + c.sources[0].title + '。')}">
${site ? `<link rel="canonical" href="${esc(site)}/company/${c.id}/">` : ''}
<link rel="stylesheet" href="../../style.css"><script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script></head>
<body><div class="band sky"><nav><a href="../../index.html">${esc(config.name)}</a><a href="../../index.html">查询其他企业</a></nav></div>
<main class="band">${renderCompany(c, { repo: config.repo, level: 1 })}</main></body></html>`);
}
for (const o of ops) w(`company/${o.id}/index.html`, `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(o.name)}经营产品 - ${esc(config.name)}</title>
<meta name="description" content="${esc(`${o.name}经营的产品：${o.products.slice(0, 8).join('、')}。来源为企业官网。`)}">
${site ? `<link rel="canonical" href="${esc(site)}/company/${o.id}/">` : ''}
<link rel="stylesheet" href="../../style.css"></head>
<body><div class="band sky"><nav><a href="../../index.html">${esc(config.name)}</a><a href="../../index.html">查询其他企业</a></nav></div>
<main class="band">${renderOperating(o, { repo: config.repo, level: 1 })}</main></body></html>`);
if (site) {
  w('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['', ...[...list, ...ops].map(c => `company/${c.id}/`)].map(p => `<url><loc>${esc(site + '/' + p)}</loc></url>`).join('')}</urlset>`);
  w('robots.txt', `User-agent: *\nAllow: /\nSitemap: ${site}/sitemap.xml\n`);
}
console.log(`已生成 dist/，主营产品 ${list.length} 家，经营产品 ${operating.length + directory.length} 家（其中核对过 ${operating.length} 家）`);
