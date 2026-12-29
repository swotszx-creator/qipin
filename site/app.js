import { config } from './config.js';
import { renderCompany, renderOperating, renderRow, renderOpRow, opHead, esc, safeUrl } from './render.js';
import { search, searchOps, norm } from './search.js';
import { lookup } from './wikidata.js';

const $ = i => document.getElementById(i), main = $('main'), q = $('q'), sug = $('sug');
const d = new Date(), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
let db = { companies: [], sponsors: [] }, ops = [], opsLoaded = false, view = '', asked = '', sel = -1, token = 0;

$('brand').textContent = config.name;
if (config.repo) { $('repo').href = config.repo; $('repo').hidden = false; }

const band = (h, c = '') => `<div class="band ${c}"><div>${h}</div></div>`;
const company = c => renderCompany(c, { sponsors: db.sponsors, today, repo: config.repo, permalink: config.siteUrl && `company/${c.id}/` });
const rows = l => `<div class="rows">${l.map(c => renderRow(c, '#c-' + c.id)).join('')}</div>`;
const operating = o => renderOperating(o, { sponsors: db.sponsors, today, repo: config.repo, permalink: config.siteUrl && `company/${o.id}/` });
const opRows = l => `<div class="rows">${opHead}${l.map(o => renderOpRow(o, '#c-' + o.id)).join('')}</div>`;
const market = c => c.tickers.some(t => /\.(SZ|SS|BJ)$/.test(t)) ? 'A 股' : c.tickers.some(t => /\.HK$/.test(t)) ? '港股' : '海外';
const PAGE = 30;
const directory = () => band(`<h2>主营产品：${db.companies.length} 家</h2><p class="note">企业披露了各产品的收入，可以确定主次。</p>${['A 股', '港股', '海外'].map(m => { const l = db.companies.filter(c => market(c) === m); return l.length ? `<h3 class="mk">${m}，${l.length} 家</h3>${rows(l.slice(0, PAGE))}${l.length > PAGE ? `<p style="margin-top:16px"><button type="button" data-more="${m}">再显示 ${Math.min(PAGE, l.length - PAGE)} 家</button></p>` : ''}` : ''; }).join('')}`, 'soft') + (ops.length ? band(`<h2>经营产品：${ops.length} 家</h2><p class="note">企业官网列出、能确认在经营的产品，没有收入数据。</p>${opRows(ops.slice(0, PAGE))}${ops.length > PAGE ? `<p style="margin-top:16px"><button type="button" data-more="ops">再显示 ${Math.min(PAGE, ops.length - PAGE)} 家</button></p>` : ''}`) : '');
const show = html => { main.innerHTML = html; };
const top = () => main.scrollIntoView({ block: 'start' });

const pages = {
  method: () => band(`<section class="prose"><h2>数据怎么来</h2><p>产品分成两类，页面上分开显示。媒体报道和券商研报都不作为来源。</p>
  <h3>主营产品</h3><p>企业自己披露了产品收入，并且能打开原文核对。按收入从高到低排列，显示占比。</p>
  <h3>经营产品</h3><p>企业官网列出、能确认它在经营的产品。没有收入数据，因此不排主次。来源必须是企业自己的网站，网站上要写有企业全名，产品页上要有这个产品名；代理或经销的产品会注明。</p>
  <h3>来源等级</h3><div class="cols"><div><h3>监管或交易所原文</h3><p>SEC、巨潮资讯、上交所、深交所、港交所披露易等平台上的年报和公告，优先采用。</p></div><div><h3>公司官方发布</h3><p>公司官网或投资者关系网站上的年报和业绩公告。</p></div><div><h3>社区数据</h3><p>没收录的企业会实时查询 Wikidata。结果单独显示，并标明未经核验。</p></div></div>
  <h3>入库检查</h3><p>每条数据提交后，程序会检查来源域名是否在权威名单内、各产品收入相加是否等于总收入。任何一项不通过，就不能发布。批量收录的企业由程序从年报提取，页面会标明“尚未人工复核”。</p>
  <h3>口径差异</h3><p>各家披露的分类方式不同。台积电按芯片用途拆分，比亚迪把汽车和电池等合并披露，因此跨企业比较时请先看原文说明。</p>
  ${config.repo ? `<h3>参与补充</h3><p><a href="${esc(config.repo)}" target="_blank" rel="noopener">在代码仓库提交一家企业</a>，格式见 CONTRIBUTING.md。</p>` : ''}</section>`),
  business: () => band(`<section class="prose"><h2>企业合作</h2><p>查询永远免费。网站以后靠帮企业宣传产品获得收入，但付费不会改变任何数据。</p>
  <div class="cols"><div><h3>产品推广位</h3><p>显示在本企业页面的数据来源之后，始终标注“广告”，有明确的起止日期。</p></div><div><h3>企业资料更新</h3><p>企业可以提交官方披露文件来更正或补充数据。这项服务免费，审核标准与其他投稿相同。</p></div><div><h3>数据接口</h3><p>全部数据可以整份下载：<a href="data.json" target="_blank">主营产品</a>、<a href="operating.json" target="_blank">经营产品</a>。需要定制整理或稳定接口的企业，可以选择付费支持。</p></div></div>
  <h3>不会出售的内容</h3><p>搜索排序、产品占比、来源等级和负面信息的删除都不出售。</p>
  <p>${config.contact ? `联系：<a href="mailto:${esc(config.contact)}">${esc(config.contact)}</a>` : '合作尚未开放。'}</p></section>`),
};

function official(name) {
  const e = encodeURIComponent(name);
  return `<h3>直接查官方披露</h3><p class="off"><a href="https://www.cninfo.com.cn/new/fulltextSearch?notautosubmit=&keyWord=${e}" target="_blank" rel="noopener">巨潮资讯（A 股）</a><a href="https://www.sec.gov/edgar/search/#/q=${e}" target="_blank" rel="noopener">SEC EDGAR（美股）</a><a href="https://www.hkexnews.hk/index_c.htm" target="_blank" rel="noopener">披露易（港股）</a><a href="https://disclosure2.edinet-fsa.go.jp/" target="_blank" rel="noopener">EDINET（日股）</a></p>`;
}
const liveCard = e => `<div class="live"><h3>${esc(e.name)}</h3>${e.desc ? `<p>${esc(e.desc)}</p>` : ''}
  <p>${e.products.length ? '产品：' + e.products.map(p => safeUrl(p.ref) ? `<a href="${esc(safeUrl(p.ref))}" target="_blank" rel="noopener nofollow">${esc(p.name)}</a>` : esc(p.name)).join('、') : 'Wikidata 没有登记它的产品。'}</p>
  ${e.industries.length ? `<p>行业：${e.industries.map(esc).join('、')}</p>` : ''}
  <p class="off"><a href="${esc(e.url)}" target="_blank" rel="noopener">Wikidata 条目</a>${safeUrl(e.website) ? `<a href="${esc(safeUrl(e.website))}" target="_blank" rel="noopener nofollow">官网</a>` : ''}</p></div>`;

async function live(text) {
  const t = ++token;
  $('live').innerHTML = '<p>正在查询 Wikidata…</p>';
  let html;
  try {
    const r = await lookup(text);
    html = r.length ? `<p class="warn">以下来自 Wikidata，由社区编辑，本站未核验。</p>${r.map(liveCard).join('')}` : `<p>Wikidata 里也没有找到“${esc(text)}”。试试企业全称或英文名。</p>`;
  } catch { html = '<p>暂时连不上 Wikidata。可以稍后重试，或用下面的官方渠道查询。</p>'; }
  if (t === token && $('live')) $('live').innerHTML = html;
}
function results(text) {
  view = 'search'; asked = text;
  token++; close();
  const r = search(db.companies, text), p = searchOps(ops, text);
  if (r.length + p.length === 1 && p.length && p[0]._n === norm(text)) { location.hash = 'c-' + p[0].id; return route(); }
  if (r.length === 1 && !p.length && !r[0].why.startsWith('产品') && !r[0].why.startsWith('行业')) { location.hash = 'c-' + r[0].c.id; return route(); }
  // 清掉地址里的旧企业，之后再点同一家仍会触发跳转
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  if (r.length || p.length) { show(band(`<h2>“${esc(text)}”的查询结果</h2>${r.length ? `<h3 class="mk">主营产品，${r.length} 家</h3>${rows(r.slice(0, 100).map(x => x.c))}` : ''}${p.length ? `<h3 class="mk">经营产品，${p.length === 200 ? '200 家以上' : p.length + ' 家'}</h3>${opRows(p.slice(0, 100))}` : ''}${r.length > 100 || p.length > 100 ? '<p>每类只显示前 100 家，请输入更具体的名称。</p>' : ''}<p style="margin-top:20px"><button id="more" type="button">在 Wikidata 查更多</button></p><div id="live"></div>`)); $('more').onclick = () => live(text); }
  else { show(band(`<h2>还没有收录“${esc(text)}”</h2><div id="live"></div><div style="margin-top:24px">${official(text)}</div>`)); live(text); }
  top();
}
function route() {
  view = 'page';
  token++; close();
  const h = location.hash.slice(1), c = h.startsWith('c-') && db.companies.find(x => x.id === h.slice(2));
  if (c) { show(band(company(c)) + directory()); q.value = c.name; document.title = c.name + '主营产品'; top(); }
  else if (h.startsWith('c-w')) {
    const o = ops.find(x => x.id === h.slice(2));
    if (!o && !opsLoaded) view = 'wait';
    show(band(o ? operating(o) : opsLoaded ? '<h2>没有找到这家企业</h2><p>链接可能已经失效，请重新搜索。</p>' : '<p>正在载入企业数据…</p>') + (o ? directory() : ''));
    if (o) { q.value = o.name; document.title = o.name + '经营产品'; } top();
  }
  else if (pages[h]) { show(pages[h]()); document.title = h === 'method' ? '数据怎么来' : '企业合作'; top(); }
  else { view = 'home'; const f = db.companies.find(x => x.id === 'catl') || db.companies[0]; show((f ? band(company(f)) : '') + directory()); document.title = '企业主营产品查询'; }
}
function close() { sug.hidden = true; sel = -1; }
q.addEventListener('input', () => {
  const r = search(db.companies, q.value).slice(0, 6); sel = -1;
  const p = searchOps(ops, q.value, 6 - r.length > 0 ? 6 - r.length : 0);
  sug.hidden = !r.length && !p.length;
  sug.innerHTML = r.map(x => `<a href="#c-${esc(x.c.id)}">${esc(x.c.name)}<small>${esc(x.why || x.c.tickers[0])}</small></a>`).join('') + p.map(o => `<a href="#c-${esc(o.id)}">${esc(o.name)}<small>${esc(o.products[0])}</small></a>`).join('');
});
q.addEventListener('keydown', e => {
  const a = [...sug.children];
  if (e.key === 'Escape') close();
  if (sug.hidden || !/^Arrow(Up|Down)$/.test(e.key)) return;
  e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : a.length)) % a.length; if (sel < 0) sel = a.length - 1;
  a.forEach((x, i) => x.classList.toggle('on', i === sel));
});
$('f').addEventListener('submit', e => { e.preventDefault(); if (!sug.hidden && sel >= 0) return sug.children[sel].click(); if (q.value.trim()) results(q.value.trim()); });
document.addEventListener('click', e => {
  const b = e.target.closest('[data-more]');
  if (b) {
    const op = b.dataset.more === 'ops', l = op ? ops : db.companies.filter(c => market(c) === b.dataset.more), box = b.parentElement.previousElementSibling, n = box.children.length;
    box.insertAdjacentHTML('beforeend', l.slice(n, n + PAGE).map(c => (op ? renderOpRow : renderRow)(c, '#c-' + c.id)).join(''));
    const left = l.length - n - PAGE;
    if (left > 0) b.textContent = `再显示 ${Math.min(PAGE, left)} 家`; else b.parentElement.remove();
    return;
  }
  const a = e.target.closest('a');
  if (a?.dataset.q) { e.preventDefault(); q.value = a.dataset.q; return results(q.value); }
  if (a?.getAttribute('href')?.startsWith('#') && a.hash === location.hash) route();   // 重复点同一链接
  if (!e.target.closest('#f') || a) close();
});
addEventListener('hashchange', route);
try {
  const r = await fetch('data.json'); if (!r.ok) throw Error(r.status);
  db = await r.json(); route();
} catch { show(band('<h2>企业数据没有载入</h2><p>请刷新页面重试。</p>')); }
// 经营产品数据较大，页面显示后再载入
try { const r = await fetch('operating.json'); if (r.ok) ops = (await r.json()).companies; } catch { /* 主营产品仍可使用 */ }
opsLoaded = true;
if (view === 'home') { const y = scrollY; route(); scrollTo(0, y); } else if (view === 'wait') route(); else if (view === 'search') results(asked);
