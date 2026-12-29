// 未收录企业的实时补查。Wikidata 由社区编辑，页面上必须标明“未经核验”。
const API = 'https://www.wikidata.org/w/api.php?origin=*&format=json&';
const LANG = 'zh-cn|zh-hans|zh|zh-hant|en';
const text = m => { for (const l of LANG.split('|')) if (m?.[l]) return m[l].value; return ''; };
const vals = (e, p) => (e.claims?.[p] || []).filter(x => x.rank !== 'deprecated' && x.mainsnak?.snaktype === 'value');
const ids = (e, p) => vals(e, p).map(x => x.mainsnak.datavalue.value.id).filter(Boolean);
// 产品、行业、交易所、法律形式、CEO：至少有一项才当作企业
const COMPANY = ['P1056', 'P452', 'P414', 'P1454', 'P169'];

export async function lookup(q, get = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(9000) }); if (!r.ok) throw Error('HTTP ' + r.status); return r.json(); }) {
  const lang = /[\u3400-\u9fff]/.test(q) ? 'zh' : 'en';
  const found = await get(`${API}action=wbsearchentities&type=item&limit=10&language=${lang}&uselang=zh&search=${encodeURIComponent(q)}`);
  const qids = (found.search || []).map(x => x.id);
  if (!qids.length) return [];
  const { entities = {} } = await get(`${API}action=wbgetentities&props=labels|descriptions|claims&languages=${LANG}&ids=${qids.join('|')}`);
  const hits = qids.map(i => entities[i]).filter(e => e && COMPANY.some(p => vals(e, p).length)).slice(0, 5);
  const need = [...new Set(hits.flatMap(e => [...ids(e, 'P1056'), ...ids(e, 'P452')]))].slice(0, 50);
  const names = need.length ? (await get(`${API}action=wbgetentities&props=labels&languages=${LANG}&ids=${need.join('|')}`)).entities || {} : {};
  const list = (e, p) => vals(e, p).map(x => ({
    name: text(names[x.mainsnak.datavalue.value.id]?.labels),
    ref: (x.references || []).flatMap(r => r.snaks?.P854 || []).map(s => s.datavalue?.value).find(Boolean) || '',
  })).filter(x => x.name);
  return hits.map(e => ({
    id: e.id, name: text(e.labels) || e.id, desc: text(e.descriptions),
    products: list(e, 'P1056'), industries: list(e, 'P452').map(x => x.name),
    website: vals(e, 'P856')[0]?.mainsnak.datavalue.value || '',
    url: 'https://www.wikidata.org/wiki/' + e.id,
  }));
}
