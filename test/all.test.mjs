import test from 'node:test';
import assert from 'node:assert/strict';
import { companies as all, checkAll, problems, hosts, sponsorProblems } from '../scripts/lib.mjs';
import { latestAnnual, draft } from '../scripts/draft-sec.mjs';
import { renderCompany, sourceLevel, money, share } from '../site/render.js';
import { search } from '../site/search.js';
import { lookup } from '../site/wikidata.js';
const companies = all.filter(c => !c.review);   // 批量收录的数据会变，测试只用人工核对过的
const by = id => companies.find(c => c.id === id), first = q => search(companies, q)[0]?.c.id;

test('现有数据全部通过检查', () => assert.deepEqual(checkAll(), []));
test('改错数字会被拦下', () => { const c = structuredClone(by('apple')); c.products[0].amount += 1000; assert.match(problems(c).join(), /不符/); });
test('非权威来源会被拦下', () => {
  const c = structuredClone(by('apple')); c.sources[0].url = 'https://news.example.com/a'; assert.match(problems(c).join(), /权威名单/);
  assert.equal(sourceLevel('https://sec.gov.evil.com/x', hosts), null);
  assert.equal(sourceLevel('https://www.sec.gov/x', hosts), 'regulator');
});
test('中英文名、代码、别名、产品都能搜到', () => {
  assert.equal(first('比亚迪'), 'byd'); assert.equal(first('nvidia'), 'nvidia'); assert.equal(first('600519'), 'moutai');
  assert.equal(first('トヨタ'), 'toyota'); assert.equal(first('动力电池'), 'catl'); assert.equal(first('酱油'), 'haitian'); assert.equal(first('格力'), 'gree'); assert.equal(first(' ＡＡＰＬ '), 'apple');
  assert.deepEqual(search(companies, '电池').map(x => x.c.id), ['longi', 'catl', 'byd']);
  assert.deepEqual(search(companies, '查无此企业'), []); assert.deepEqual(search(companies, '  '), []);
});
test('金额和占比', () => { assert.equal(money(209586, 1e6, 'USD'), '2,096 亿美元'); assert.equal(share(by('catl').products[0], by('catl')), '74.7%'); });
test('外部文本不会变成标签', () => { const c = structuredClone(by('byd')); c.name = '<img src=x onerror=1>'; c.sources[0].url = 'javascript:alert(1)'; const h = renderCompany(c); assert.ok(!h.includes('<img') && !h.includes('javascript:')); });
test('广告只在有效期内出现，且不改动产品数据', () => {
  const ad = { companyId: 'byd', title: '标题', text: '文案', url: 'https://example.com', start: '2027-01-01', end: '2027-01-31' }, c = by('byd');
  const on = renderCompany(c, { sponsors: [ad], today: '2027-01-15' }), off = renderCompany(c, { sponsors: [ad], today: '2027-02-01' });
  assert.match(on, /广告/); assert.doesNotMatch(off, /广告/);
  assert.equal(on.split('<aside')[0].trim(), off.split('</article>')[0].trim());
  assert.deepEqual(sponsorProblems(ad, ['byd']), []); assert.ok(sponsorProblems({ ...ad, companyId: 'x' }, ['byd']).length);
});
test('Wikidata 结果解析', async () => {
  const item = id => ({ snaktype: 'value', datavalue: { value: { id } } });
  const get = async u => u.includes('wbsearchentities') ? { search: [{ id: 'Q1' }, { id: 'Q2' }] }
    : u.includes('props=labels&') ? { entities: { Q9: { labels: { zh: { value: '洗碗机' } } } } }
    : { entities: { Q1: { id: 'Q1', labels: { zh: { value: '某公司' } }, claims: { P1056: [{ rank: 'normal', mainsnak: item('Q9'), references: [{ snaks: { P143: [item('Q8')] } }] }] } }, Q2: { id: 'Q2', labels: {}, claims: {} } } };
  const r = await lookup('某公司', get);
  assert.equal(r.length, 1); assert.deepEqual(r[0].products, [{ name: '洗碗机', ref: '' }]);
});
test('SEC 草稿取最新年报', () => {
  const sub = { cik: '0000320193', name: 'Apple Inc.', filings: { recent: { form: ['8-K', '10-K'], reportDate: ['', '2025-09-27'], accessionNumber: ['a', '0000320193-25-000079'], primaryDocument: ['x', 'aapl-20250927.htm'] } } };
  assert.equal(latestAnnual(sub).url, by('apple').sources[0].url);
  assert.ok(problems(draft(sub, 'AAPL', '2026-12-25')).length, '草稿未填完不能通过');
});
test('经营产品：可搜、可显示、不混入主营', async () => {
  const { operating: every, operatingProblems } = await import('../scripts/lib.mjs'), operating = every.filter(o => !o.review);
  const { renderOperating, renderOpRow } = await import('../site/render.js');
  const row = renderOpRow({ name: '甲', products: ['泵'], url: 'http://www.a.com/cpzx/?p=1' }, '#c-w1');
  assert.ok(row.includes('href="http://www.a.com/"') && row.includes('>a.com<') && row.includes('href="http://www.a.com/cpzx/?p=1"'));
  assert.ok(!renderOpRow({ name: '甲', products: ['泵'], url: 'javascript:1' }, '#').includes('javascript'));
  assert.ok(operating.length); assert.deepEqual(every.flatMap(operatingProblems), []);
  const h = renderOperating({ ...operating[0], name: '<b>x' }); assert.ok(h.includes('经营产品') && !h.includes('<b>x') && !h.includes('%'));
  const c = renderCompany({ ...by('byd'), operating: operating[0] }); assert.ok(c.indexOf('主营产品') < c.indexOf('经营产品'));
  assert.ok(operatingProblems({ id: 'x', name: 'a', products: [], url: 'javascript:1' }).length >= 3);
});
test('名录：分片搜索、分类和标记', async () => {
  const { buildDirectory, idOf } = await import('../scripts/directory.mjs'), { open } = await import('../site/directory.js'), { renderOpRow, renderOperating } = await import('../site/render.js');
  const mk = (name, products, x = {}) => ({ id: idOf(name), name, products, review: 'list', ...x }), files = {};
  const all = [mk('安徽森泰木塑集团股份有限公司', ['木塑地板'], { ticker: '301429', short: '森泰股份', types: ['A股上市企业', '高新技术企业'], site: 'http://www.a.com/x' }), mk('北京卷帘门厂', ['水泵'], { url: 'http://b.com/p', third: 1 }), mk('甲门窗公司', ['快速卷帘门'], { review: undefined, url: 'http://c.com/p' }), ...Array.from({ length: 300 }, (_, i) => mk(`测试${i}公司`, ['阀门' + i]))];
  buildDirectory(all, (p, s) => { files[p] = s; });
  const d = open(async u => { if (!files[u]) throw Error('404 ' + u); return JSON.parse(files[u]); });
  const names = async (q, n = 100) => { const h = await d.search(q); return (await h.next(n)).map(x => x.name); };
  assert.deepEqual(await names('卷帘门'), ['北京卷帘门厂', '甲门窗公司']);
  assert.equal((await d.search('301429')).exact.name, all[0].name); assert.equal((await d.search('森泰股份')).exact.name, all[0].name);
  assert.deepEqual(await names('查无此物'), []); assert.deepEqual(await names('x'), []);
  for (const o of all) { assert.equal((await d.byId(o.id)).name, o.name); assert.ok((await names(o.name)).includes(o.name)); }
  assert.equal((await names('阀门', 500)).length, 300);
  const m = await d.meta(); assert.equal(m.counts[''], 303); assert.equal(m.counts['高新技术企业'], 1); assert.equal(m.counts['其他企业'], 302); assert.equal((await d.page(0, 0))[0].name, '甲门窗公司');
  const a = renderOpRow(all[0], '#'), b = renderOpRow(all[1], '#');
  assert.ok(a.includes('未核对') && a.includes('>a.com<') && a.includes('未标注')); assert.ok(b.includes('暂无') && b.includes('第三方页面'));
  assert.match(renderOperating(all[0]), /可能有误/); assert.doesNotMatch(renderOperating(all[2]), /可能有误/);
});
