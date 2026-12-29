// 浏览器和构建脚本共用：把数据变成 HTML。所有外部文本都要经过 esc()。
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const safeUrl = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
const CUR = { CNY: '元', USD: '美元', JPY: '日元', TWD: '新台币', HKD: '港元', EUR: '欧元', KRW: '韩元', GBP: '英镑' };

export function money(amount, scale, currency) {
  const v = amount * scale, cur = CUR[currency] || currency;
  const f = (n, d) => n.toLocaleString('en-US', { maximumFractionDigits: d });
  if (v >= 1e8) return `${f(v / 1e8, v >= 1e11 ? 0 : 1)} 亿${cur}`;
  if (v >= 1e4) return `${f(v / 1e4, 0)} 万${cur}`;
  return `${f(v, 0)} ${cur}`;
}
export function share(p, c) {
  const x = p.amount / c.total * 100;
  return x < 0.1 ? '<0.1%' : x.toFixed(1) + '%';
}
const host = u => new URL(u).hostname;
const on = (h, list) => list.some(d => h === d || h.endsWith('.' + d));
export function sourceLevel(url, hosts) {
  let h; try { h = host(url); } catch { return null; }
  return on(h, hosts.regulator) ? 'regulator' : on(h, hosts.company) ? 'company' : null;
}
const LEVEL = { regulator: '监管或交易所原文', company: '公司官方发布' };

export function strip(c, labels) {
  return `<div class="strip" role="img" aria-label="${esc(c.products.map(p => p.name + ' ' + share(p, c)).join('，'))}">` +
    c.products.map((p, i) => {
      const w = p.amount / c.total * 100;
      return `<i class="s${Math.min(i, 5)}" style="flex-grow:${w.toFixed(3)}" title="${esc(p.name)} ${share(p, c)}">${labels && w > 12 ? `<b>${share(p, c)}</b>` : ''}</i>`;
    }).join('') + '</div>';
}

// 广告永远在来源之后单独成块，不参与搜索排序，也不能改动产品数据。
export function sponsorFor(sponsors, id, today) {
  return (sponsors || []).filter(s => s.companyId === id && s.start <= today && today <= s.end && safeUrl(s.url));
}
const acts = (repo, permalink, name) => repo || permalink ? `<p class="acts">${permalink ? `<a href="${esc(permalink)}">固定链接</a>` : ''}${repo ? `<a href="${esc(repo)}/issues/new?template=correction.yml&title=${encodeURIComponent('纠错：' + name)}" target="_blank" rel="noopener">数据有误？提交纠错</a>` : ''}</p>` : '';
const adsHtml = ads => ads.map(a => `<aside class="ad"><span>广告</span><a href="${esc(safeUrl(a.url))}" target="_blank" rel="sponsored nofollow noopener"><b>${esc(a.title)}</b> ${esc(a.text)}</a></aside>`).join('');
export function renderCompany(c, { sponsors = [], today = '', repo = '', permalink = '', level = 2 } = {}) {
  const ads = sponsorFor(sponsors, c.id, today), H = 'h' + level, h = 'h' + (level + 1);
  return `<article class="co">
  <header><div><${H}>${esc(c.name)}</${H}><p class="sub">${esc(c.legalName)}　${esc(c.tickers[0])}　${esc(c.country)}${c.industry ? '　' + esc(c.industry) : ''}</p></div>
  <p class="tot"><strong>${money(c.total, c.scale, c.currency)}</strong><span>总收入，${esc(c.period)}</span></p></header>
  <p class="sum">${esc(c.summary)}</p>
  <${h} class="kind">主营产品</${h}>
  ${strip(c, true)}
  <ol class="prods">${c.products.map((p, i) => `<li><i class="dot s${Math.min(i, 5)}"></i><div><b>${esc(p.name)}</b>${p.desc ? `<p>${esc(p.desc)}</p>` : ''}${p.derived ? '<p>由总收入减去其他各项得出</p>' : ''}</div><span class="amt">${money(p.amount, c.scale, c.currency)}</span><span class="pct">${share(p, c)}</span></li>`).join('')}</ol>
  <section class="src"><${h}>数据来源</${h}><ul>${c.sources.map(s => `<li><a href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener">${esc(s.title)}</a><span>${LEVEL[s.level] || ''}　${esc(s.publisher)}${s.page ? '　' + esc(s.page) : ''}　${c.review === 'auto' ? '提取于' : '核对于'} ${esc(s.retrieved)}</span></li>`).join('')}</ul>
  ${c.review === 'auto' ? '<p class="warn">由程序从年报提取，产品收入合计已与总收入核对，尚未人工复核。</p>' : ''}
${acts(repo, permalink, c.name)}</section>
  ${c.operating ? `<section class="src"><${h}>经营产品</${h}><p class="note">企业官网上列出的产品，没有单独的收入数据。</p>${opBody(c.operating)}</section>` : ''}
  ${adsHtml(ads)}
</article>`;
}
// 官网首页取自来源网址的域名；来源就是首页时，两个链接相同
const siteOf = u => { const s = safeUrl(u); return s && new URL(s).origin + '/'; };
const siteName = u => { const h = new URL(u).hostname.replace(/^www\./, ''); return h.includes('xn--') ? '打开官网' : h; };
const ext = (u, text, label = '') => u ? `<a href="${esc(u)}" target="_blank" rel="noopener nofollow"${label ? ` aria-label="${esc(label)}"` : ''}>${esc(text)}</a>` : '';
// 经营产品：能确认企业在经营，但没有收入数据，不判断主次
const opBody = (o, h) => `<ul class="tags">${o.products.map(p => `<li>${esc(p)}</li>`).join('')}</ul>
  <p class="opsrc">${ext(siteOf(o.url), '企业官网')}${ext(safeUrl(o.url), '产品来源页')}<span>${o.review === 'auto' ? '程序核对于' : '对照官网核对于'} ${esc(o.retrieved)}${o.agent ? '　代理或经销的产品' : ''}</span></p>`;
export function renderOperating(o, { sponsors = [], today = '', repo = '', permalink = '', level = 2 } = {}) {
  const H = 'h' + level, h = 'h' + (level + 1);
  return `<article class="co"><header><div><${H}>${esc(o.name)}</${H}></div></header>
  <section class="src"><${h}>经营产品</${h}><p class="note">企业官网上列出的产品。没有收入数据，因此不判断哪个是主营。</p>${opBody(o)}
  ${o.review === 'auto' ? '<p class="warn">程序已确认官网写有该企业全名和这些产品，尚未人工复核。</p>' : ''}
  ${acts(repo, permalink, o.name)}</section>${adsHtml(sponsorFor(sponsors, o.id, today))}</article>`;
}
export const opHead = '<div class="row op hd" aria-hidden="true"><span>企业</span><span>经营产品</span><span>公司官网</span><span>产品来源页</span></div>';
export function renderOpRow(o, href) {
  const site = siteOf(o.url);
  return `<div class="row op"><a class="nm" href="${esc(href)}"><b>${esc(o.name)}</b></a><span class="top">${esc(o.products.slice(0, 5).join('、'))}${o.products.length > 5 ? ' 等' : ''}</span>${ext(site, site ? siteName(site) : '', `${o.name}官网`)}${ext(safeUrl(o.url), '查看来源', `${o.name}产品来源页`)}</div>`;
}
export const renderRow = (c, href) => `<a class="row" href="${esc(href)}"><span class="nm"><b>${esc(c.name)}</b><small>${esc([c.nameEn || c.tickers[0], c.industry, c.review === 'auto' && '未人工复核'].filter(Boolean).join('　'))}</small></span><span class="top">${esc(c.products[0].name)}<em>${share(c.products[0], c)}</em></span>${strip(c)}</a>`;
