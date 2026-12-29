import { config } from './config.js';
import { renderCompany, renderOperating, renderRow, renderOpRow, opHead, kindBar, KINDS, OTHER, esc, safeUrl } from './render.js';
import { search } from './search.js';
import { open } from './directory.js';
import { lookup } from './wikidata.js';

const $ = i => document.getElementById(i), main = $('main'), q = $('q'), sug = $('sug');
const d = new Date(), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
let db = { companies: [], sponsors: [] }, view = '', sel = -1, token = 0;
const dir = open();

$('brand').textContent = config.name;
if (config.repo) { $('repo').href = config.repo; $('repo').hidden = false; }

const band = (h, c = '') => `<div class="band ${c}"><div>${h}</div></div>`;
const company = c => renderCompany(c, { sponsors: db.sponsors, today, repo: config.repo, permalink: config.siteUrl && `company/${c.id}/` });
const rows = l => `<div class="rows">${l.map(c => renderRow(c, '#c-' + c.id)).join('')}</div>`;
const operating = o => renderOperating(o, { sponsors: db.sponsors, today, repo: config.repo, permalink: config.siteUrl && (o.review === undefined || o.review === 'auto') && `company/${o.id}/` });
const opRowsOnly = l => l.map(o => renderOpRow(o, '#c-' + o.id)).join('');
const opRows = l => `<div class="rows">${opHead}${opRowsOnly(l)}</div>`;
const market = c => c.tickers.some(t => /\.(SZ|SS|BJ)$/.test(t)) ? 'A 股' : c.tickers.some(t => /\.HK$/.test(t)) ? '港股' : '海外';
const PAGE = 30;
const directory = () => band(`<h2>主营产品：${db.companies.length} 家</h2><p class="note">企业披露了各产品的收入，可以确定主次。</p>${['A 股', '港股', '海外'].map(m => { const l = db.companies.filter(c => market(c) === m); return l.length ? `<h3 class="mk">${m}，${l.length} 家</h3>${rows(l.slice(0, PAGE))}${l.length > PAGE ? `<p style="margin-top:16px"><button type="button" data-more="${m}">再显示 ${Math.min(PAGE, l.length - PAGE)} 家</button></p>` : ''}` : ''; }).join('')}`, 'soft') + band('<div id="ops"><h2>经营产品</h2><p>正在载入…</p></div>');
// 经营产品列表：按分类分页读取
let kind = '', shown = 0;
const count = n => n.toLocaleString('en-US');
const moreBtn = (id, n) => `<p style="margin-top:16px"><button type="button" id="${id}">再显示 ${n} 家</button></p>`;
async function opPanel() {
  const box = $('ops'), k = ['', ...KINDS, OTHER].indexOf(kind), want = kind;
  if (!box) return;
  try {
    const m = await dir.meta(), l = m.counts[kind] ? await dir.page(k, 0) : [];
    if ($('ops') !== box || want !== kind) return;
    shown = l.length;
    box.innerHTML = `<h2>经营产品：${count(m.counts[''])} 家</h2><p class="note">能查到企业在经营、但没有收入数据的产品。${count(m.checked)} 家由本站对照官网核对过，${count(m.given)} 家在整理时对照过官网，其余来自企业名录，标为“未核对”。一家企业可以同时属于几类。</p>
      ${kindBar(m.counts, kind)}${kind ? `<h3 class="mk">${kind}，${count(m.counts[kind])} 家</h3>` : ''}${opRows(l)}<div id="opmore"></div>`;
    opMore(m, k);
  } catch { if ($('ops') === box) box.innerHTML = '<h2>经营产品</h2><p>名录没有载入，请刷新页面重试。</p>'; }
}
function opMore(m, k) {
  const total = m.counts[kind], most = Math.min(total, m.rows * m.pages), now = kind;
  $('opmore').innerHTML = shown < most ? moreBtn('opnext', Math.min(m.rows, most - shown)) : total > most ? `<p class="note" style="margin-top:16px">这里只列前 ${count(most)} 家，其余请用上方搜索。</p>` : '';
  if ($('opnext')) $('opnext').onclick = async e => {
    e.target.disabled = true;
    try { const l = await dir.page(k, shown / m.rows); if (now !== kind || !$('opmore')) return; $('opmore').previousElementSibling.insertAdjacentHTML('beforeend', opRowsOnly(l)); shown += l.length; opMore(m, k); } catch { e.target.disabled = false; }
  };
}
const show = html => { main.innerHTML = html; opPanel(); };
const top = () => main.scrollIntoView({ block: 'start' });

const pages = {
  method: () => band(`<section class="prose"><h2>数据怎么来</h2><p>产品分成两类，页面上分开显示。主营产品不采用媒体报道和券商研报。</p>
  <h3>主营产品</h3><p>企业自己披露了产品收入，并且能打开原文核对。按收入从高到低排列，显示占比。</p>
  <h3>经营产品</h3><p>没有收入数据，因此不排主次。按核对程度分三种，页面上会写明：</p><p><b>已核对</b>：在企业自己的网站上找到了企业全名和这个产品名。代理或经销的产品会注明。</p><p><b>整理时已对照官网</b>：整理名录时在官网看到了企业全名和产品，本站没有重新核对。</p><p><b>未核对</b>：来自整理的企业名录，可能有误。没有出处的会写“未标注”，出处不是企业官网的会写“第三方页面”。</p><p>高新技术企业、单项冠军等企业分类按整理时的名录标注，没有逐家核对最新的官方公示，请以主管部门公布的名单为准。</p>
  <h3>来源等级</h3><div class="cols"><div><h3>监管或交易所原文</h3><p>SEC、巨潮资讯、上交所、深交所、港交所披露易等平台上的年报和公告，优先采用。</p></div><div><h3>公司官方发布</h3><p>公司官网或投资者关系网站上的年报和业绩公告。</p></div><div><h3>社区数据</h3><p>没收录的企业会实时查询 Wikidata。结果单独显示，并标明未经核验。</p></div></div>
  <h3>入库检查</h3><p>每条数据提交后，程序会检查来源域名是否在权威名单内、各产品收入相加是否等于总收入。任何一项不通过，就不能发布。批量收录的企业由程序从年报提取，页面会标明“尚未人工复核”。</p>
  <h3>口径差异</h3><p>各家披露的分类方式不同。台积电按芯片用途拆分，比亚迪把汽车和电池等合并披露，因此跨企业比较时请先看原文说明。</p>
  ${config.repo ? `<h3>参与补充</h3><p><a href="${esc(config.repo)}" target="_blank" rel="noopener">在代码仓库提交一家企业</a>，格式见 CONTRIBUTING.md。</p>` : ''}</section>`),
  business: () => band(`<section class="prose"><h2>企业合作</h2><p>查询永远免费。网站以后靠帮企业宣传产品获得收入，但付费不会改变任何数据。</p>
  <div class="cols"><div><h3>产品推广位</h3><p>显示在本企业页面的数据来源之后，始终标注“广告”，有明确的起止日期。</p></div><div><h3>企业资料更新</h3><p>企业可以提交官方披露文件来更正或补充数据。这项服务免费，审核标准与其他投稿相同。</p></div><div><h3>数据接口</h3><p>全部数据可以整份下载：<a href="data.json" target="_blank">主营产品</a>、<a href="operating.json" target="_blank">核对过的经营产品</a>。需要定制整理或稳定接口的企业，可以选择付费支持。</p></div></div>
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
async function results(text) {
  view = 'search'; close();
  const t = ++token, r = search(db.companies, text);
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);   // 清掉旧企业，之后再点同一家仍会跳转
  if (r.length === 1 && !r[0].why.startsWith('产品') && !r[0].why.startsWith('行业') && r[0].s >= 80) { location.hash = 'c-' + r[0].c.id; return; }
  show(band(`<h2>“${esc(text)}”的查询结果</h2><p>正在查询…</p>`)); top();
  let hit = null, p = [], broken = false;
  try { hit = await dir.search(text); p = await hit.next(PAGE); } catch { broken = true; }
  if (t !== token) return;
  if (hit?.exact && !r.length) { location.hash = 'c-' + hit.exact.id; return; }
  if (r.length || p.length) {
    show(band(`<h2>“${esc(text)}”的查询结果</h2>${r.length ? `<h3 class="mk">主营产品，${r.length} 家</h3>${rows(r.slice(0, 100).map(x => x.c))}` : ''}${p.length ? `<h3 class="mk">经营产品，${hit.more() ? '约 ' + count(hit.total) : p.length} 家</h3>${opRows(p)}<div id="hits"></div>` : ''}${broken ? '<p class="note">企业名录没有载入，结果可能不全。</p>' : ''}${hit?.broad ? '<p class="note">这个词太常见，结果不全，请输入更具体的名称。</p>' : ''}<p style="margin-top:20px"><button id="more" type="button">在 Wikidata 查更多</button></p><div id="live"></div>`));
    $('more').onclick = () => live(text); if (p.length) hitMore(hit, t);
  }
  else { show(band(`<h2>还没有收录“${esc(text)}”</h2>${broken ? '<p class="note">企业名录没有载入，请稍后重试。</p>' : hit?.broad ? '<p class="note">这个词太常见，请输入更具体的名称。</p>' : ''}<div id="live"></div><div style="margin-top:24px">${official(text)}</div>`)); live(text); }
}
function hitMore(hit, t) {
  $('hits').innerHTML = hit.more() ? moreBtn('hitnext', PAGE).replace(`${PAGE} 家`, '一些') : '';
  if ($('hitnext')) $('hitnext').onclick = async e => {
    e.target.disabled = true;
    try { const l = await hit.next(PAGE); if (!$('hits')) return; $('hits').previousElementSibling.insertAdjacentHTML('beforeend', opRowsOnly(l)); hitMore(hit, t); } catch { e.target.disabled = false; }
  };
}
function route() {
  view = 'page';
  token++; close();
  const h = location.hash.slice(1), c = h.startsWith('c-') && db.companies.find(x => x.id === h.slice(2));
  if (c) { show(band(company(c)) + directory()); q.value = c.name; document.title = c.name + '主营产品'; top(); }
  else if (/^c-w[0-9a-f]{12}$/.test(h)) {
    const t = token; show(band('<p>正在载入企业数据…</p>')); top();
    dir.byId(h.slice(2)).then(o => {
      if (t !== token) return;
      show(band(o ? operating(o) : '<h2>没有找到这家企业</h2><p>链接可能已经失效，请重新搜索。</p>') + (o ? directory() : ''));
      if (o) { q.value = o.name; document.title = o.name + '经营产品'; } top();
    });
  }
  else if (pages[h]) { show(pages[h]()); document.title = h === 'method' ? '数据怎么来' : '企业合作'; top(); }
  else { view = 'home'; const f = db.companies.find(x => x.id === 'catl') || db.companies[0]; show((f ? band(company(f)) : '') + directory()); document.title = '企业主营产品查询'; }
}
function close() { sug.hidden = true; sel = -1; }
let typing;
q.addEventListener('input', () => {
  const text = q.value, r = search(db.companies, text).slice(0, 6), a = r.map(x => `<a href="#c-${esc(x.c.id)}">${esc(x.c.name)}<small>${esc(x.why || x.c.tickers[0])}</small></a>`).join('');
  sel = -1; sug.innerHTML = a; sug.hidden = !a; clearTimeout(typing);
  if (r.length < 6 && text.trim().length > 1) typing = setTimeout(async () => {
    try {
      const l = await (await dir.search(text, true)).next(6 - r.length);
      if (q.value !== text || document.activeElement !== q || view === 'search' && sug.dataset.done === text) return;
      sug.innerHTML = a + l.map(o => `<a href="#c-${esc(o.id)}">${esc(o.name)}<small>${esc([o.ticker, o.products[0]].filter(Boolean).join('　'))}</small></a>`).join(''); sug.hidden = !sug.children.length; sel = -1;
    } catch { /* 没有名录也能搜索主营产品 */ }
  }, 180);
});
q.addEventListener('keydown', e => {
  const a = [...sug.children];
  if (e.key === 'Escape') close();
  if (sug.hidden || !/^Arrow(Up|Down)$/.test(e.key)) return;
  e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : a.length)) % a.length; if (sel < 0) sel = a.length - 1;
  a.forEach((x, i) => x.classList.toggle('on', i === sel));
});
$('f').addEventListener('submit', e => { e.preventDefault(); clearTimeout(typing); sug.dataset.done = q.value; if (!sug.hidden && sel >= 0) return sug.children[sel].click(); if (q.value.trim()) results(q.value.trim()); });
document.addEventListener('click', e => {
  const g = e.target.closest('[data-kind]');
  if (g) { kind = g.dataset.kind; opPanel().then(() => [...document.querySelectorAll('[data-kind]')].find(x => x.dataset.kind === kind)?.focus({ preventScroll: true })); return; }
  const b = e.target.closest('[data-more]');
  if (b) {
    const l = db.companies.filter(c => market(c) === b.dataset.more), box = b.parentElement.previousElementSibling, n = box.querySelectorAll('.row:not(.hd)').length;
    box.insertAdjacentHTML('beforeend', l.slice(n, n + PAGE).map(c => renderRow(c, '#c-' + c.id)).join(''));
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
