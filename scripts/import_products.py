#!/usr/bin/env python3
"""把“企业主营产品挖掘”的结果表收录为“经营产品”。逐家打开官网核对，通过的才收录。

  py scripts/import_products.py                     读取 data/经营产品 里的全部 .csv 和 .xlsx
  py scripts/import_products.py --limit 500      每次核对多少条，0 表示全部
  py scripts/import_products.py --check          只统计，不联网

结果表可以随时更新：只核对新增和有变化的记录。
收录条件（全部满足）：来源是企业自己的官网；官网首页或“关于/联系我们”页写有企业全名；产品页上确有这个产品名。
来源只有首页时，会从导航里找到产品页再核对。
通过的写入 data/operating-auto.jsonl，其余写入 data/review-products.csv。读取 .xlsx 需要：pip install openpyxl
"""
import argparse, collections, csv, datetime as dt, hashlib, html, io, ipaddress, json, re, sys, threading, time, urllib.error, urllib.parse, urllib.request, urllib.robotparser
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT, REVIEW, STATE = ROOT / 'data/operating-auto.jsonl', ROOT / 'data/review-products.csv', ROOT / '.cache/products-state.json'
UA = 'qipin-importer/0.1 (open source; company product index)'
# 导航栏目、部门、口号：不是产品名
BAD = re.compile(r'板块|总览|概览|一览|部门|栏目|系统组成|产品矩阵|系统矩阵|^矩阵$|案例|解决方案$|新闻|联系我们|关于我们|首页|更多|管得住|看得准|算得清|心里有数|平台介绍|^(产品|平台|系统|设备|服务|实验室|先进|高性能|优势|其他)$')
PRODUCT_URL = re.compile(r'product|/pro([/_?.-]|$)|prod([/_?.]|$)|cpzx|cpzs|chanpin|goods|h-col-|col\.jsp|cate|/lists?/|[?&]p=', re.I)
OTHER_URL = re.compile(r'case|anli|news|article/detail|solution|jiejue|about|event|wenda|blog', re.I)
squash = lambda s: re.sub(r'[\s（）()\-—·・,，.。/®™]', '', html.unescape(s or '')).lower()


def product_names(raw):
    out = []
    for n in re.split(r'[、;；\n]', str(raw or '')):
        n = n.strip()
        if 2 <= len(n) <= 30 and not BAD.search(n) and re.search(r'[\u4e00-\u9fffA-Za-z]', n) and n not in out:
            out.append(n)
    return out


def legal(name):
    """分公司以总公司名称核对。"""
    return re.sub(r'(公司|厂|社|所|院)[^公司]{2,20}(分公司|分厂|分院|代表处)$', r'\1', name)


# 第三方平台：页面上也会同时出现企业名和产品名，但不是企业自己的网站
PLATFORM = re.compile(r'(^|\.)(qcc|tianyancha|qixin|qichacha|aiqicha\.baidu|baidu|11467|1688|alibaba|taobao|tmall|jd|made-in-china|hc360|huangye88|china|b2b168|zhaopin|51job|liepin|zhipin|sina|sohu|163|qq|toutiao|zhihu|bilibili|douyin|weibo|eastmoney|jrj|10jqka|cnpowder|gongchang|cn\.gongxiangcj|shunqi|atobo|makepolo|goepe|chinabidding|bidcenter|gc168|mwrf|yun88|chuandong|vdecgc|ccianet|jimeizhan|meiawards|gzy360|51spjx|119cp|yidaba|youtube|facebook|linkedin)\.(com|cn|net|com\.cn|org)$|\.gov\.cn$|\.edu\.cn$|\.ac\.cn$', re.I)
SLD = {'com', 'net', 'org', 'gov', 'edu', 'ac', 'co'}


def domain(url):
    """注册域名：shop.a.com.cn → a.com.cn"""
    h = (urllib.parse.urlsplit(url).hostname or '').lower().split('.')
    return '.'.join(h[-3:] if len(h) > 2 and h[-2] in SLD and len(h[-1]) == 2 else h[-2:])


def urls(raw):
    """来源栏可能写多个网址，或只写域名。"""
    out = []
    for u in re.split(r'[；;，,、\s]+', raw or ''):
        if re.match(r'https?://', u, re.I): out.append(u)
        elif re.fullmatch(r'([a-z0-9-]+\.)+[a-z]{2,}(/\S*)?', u, re.I): out.append('http://' + u)
    return out


def valid(u):
    try: h = urllib.parse.urlsplit(u).hostname or ''
    except ValueError: return False
    try: return ipaddress.ip_address(h).is_global
    except ValueError: return '.' in h


def is_product_page(u):
    p = urllib.parse.urlsplit(u); rest = p.path + ('?' + p.query if p.query else '')
    return bool(PRODUCT_URL.search(rest)) and not (OTHER_URL.search(rest) and not re.search('product', rest, re.I))


def by_rules(r, shared=frozenset()):
    """不联网就能判断的问题；没有问题返回 ''。shared：多家企业共用的域名，按平台处理。"""
    raw = r['url'].strip()
    us = [u for u in urls(raw) if valid(u)]
    if not us:
        if raw.startswith('中标'): return '只有中标公告标题，没有链接'
        if not raw or raw.lower() in ('null', 'none', '-', '无'): return '没有写来源'
        if re.search('企查查|天眼查|启信|爱企查|顺企|百科', raw): return '来源是企查查等第三方平台，没有链接'
        if re.search('search|检索|搜索|公开', raw, re.I): return '来源只写了“网络搜索”'
        return '来源不是有效网址'
    if all(PLATFORM.search(urllib.parse.urlsplit(u).hostname or '') or domain(u) in shared for u in us): return '来源是第三方平台，不是企业官网'
    if not product_names(r['products']): return '产品名像栏目名或口号'
    return ''


def shared_domains(rows, n=3):
    """同一域名被 n 家以上企业使用，多半是平台、媒体或名录网站。"""
    c = collections.defaultdict(set)
    for r in rows:
        for u in urls(r['url']):
            if valid(u): c[domain(u)].add(legal(r['name']))
    return frozenset(d for d, names in c.items() if len(names) >= n)


_robots, _lock = {}, threading.Lock()
def allowed(url):
    p = urllib.parse.urlsplit(url); base = f'{p.scheme}://{p.netloc}'
    with _lock: rp = _robots.get(base)
    if rp is None:
        rp = urllib.robotparser.RobotFileParser()
        try:
            with urllib.request.urlopen(urllib.request.Request(base + '/robots.txt', headers={'User-Agent': UA}), timeout=10) as r:
                rp.parse(r.read(200000).decode('utf-8', 'ignore').splitlines())
        except urllib.error.HTTPError as e:
            rp.parse(['User-agent: *', 'Disallow: /'] if e.code in (401, 403, 429) else [])
        except Exception: rp.parse([])
        with _lock: _robots[base] = rp
    return rp.can_fetch(UA, url)


def fetch(url):
    """返回网页源码。"""
    if not allowed(url): raise PermissionError('网站不允许程序读取')
    p = urllib.parse.urlsplit(url)
    url = urllib.parse.urlunsplit((p.scheme, p.netloc.encode('idna').decode() if not p.netloc.isascii() else p.netloc, urllib.parse.quote(p.path, safe='/%:@!$&()*+,;=~-._'), urllib.parse.quote(p.query, safe='/%:@!$&()*+,;=?~-._'), ''))
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=20) as r:
        b, h = r.read(3_000_000), r.headers.get_content_charset()
    m = re.search(rb'charset=["\']?([\w-]+)', b[:3000])
    for enc in filter(None, [h, m and m.group(1).decode(), 'utf-8', 'gb18030']):
        try: return b.decode(enc)
        except (LookupError, UnicodeDecodeError): continue
    return b.decode('utf-8', 'ignore')


def text(src):
    return squash(re.sub(r'<[^>]+>', ' ', re.sub(r'(?is)<(script|style)\b.*?</\1>|<!--.*?-->', ' ', src)))


NAV = re.compile(r'^(公司|企业|主营|全部|我们的)?产品(中心|展示|系列|介绍|分类|列表|大全|服务|与服务|及服务)?$|^products?(center|list)?$|^ourproducts$|^productcenter$', re.I)
ABOUT = re.compile(r'^(关于|走进|联系|认识)|^(公司|企业)(简介|介绍|概况)|^(about|contact)(us)?$', re.I)
def product_links(src, base, nav=NAV):
    """从导航里找“产品中心”之类的站内链接。"""
    out = []
    for href, label in re.findall(r'(?is)<a\b[^>]*?href=["\']([^"\'#]+)["\'][^>]*>(.*?)</a>', src):
        if nav.match(text(label)):
            u = urllib.parse.urljoin(base, html.unescape(href.strip())).split('#')[0]
            if u.startswith('http') and domain(u) == domain(base) and urllib.parse.urlsplit(u).path not in ('', '/') and u not in out: out.append(u)
    return out[:2]


def verify(r, shared=frozenset(), fetch=fetch):
    """返回 (确认的产品, 不通过的原因, 产品页网址)。"""
    why = by_rules(r, shared)
    if why: return [], why, ''
    us = [u for u in urls(r['url']) if valid(u) and not PLATFORM.search(urllib.parse.urlsplit(u).hostname or '') and domain(u) not in shared]
    first = next((u for u in us if is_product_page(u)), us[0]); p = urllib.parse.urlsplit(first); home = f'{p.scheme}://{p.netloc}/'
    pages, err = {}, ''
    def load(u):
        nonlocal err
        if u not in pages:
            try: pages[u] = fetch(u)
            except PermissionError as e: err = str(e); pages[u] = ''
            except Exception as e: err = err or f'官网打不开（{type(e).__name__}）'; pages[u] = ''
        return pages[u]
    if is_product_page(first): cand = [first]
    else: cand = product_links(load(first), first) or product_links(load(home), home)     # 来源是首页等：自己去找产品页
    if not cand: return [], err or '没有找到产品页', ''
    want, best, where = product_names(r['products']), [], ''
    for u in cand:
        t = text(load(u)); ok = [n for n in want if squash(n) in t]
        if len(ok) > len(best): best, where = ok, u
    if not any(pages.values()): return [], err or '官网返回空白页（可能需要浏览器才能显示）', ''
    if not best: return [], '产品页上没有找到这些产品名', ''
    name = squash(legal(r['name']))
    # 只在产品页上出现全名不算：协会、展会、名录网站的企业介绍页也会这样
    src = load(home)
    if not src: return [], err or '官网首页打不开，无法确认主体', ''
    if name not in text(src) and not any(name in text(load(u)) for u in product_links(src, home, ABOUT)): return [], '官网首页和“关于/联系我们”页没有企业全名，可能不是它自己的网站', ''
    if any(re.search('行业概念演示|非客户案例|演示站|示例数据', text(x)) for x in pages.values()): return [], '页面是演示内容', ''
    return best, '', where


COLS = {'name': r'^(公司|企业)(名称?|全称)?$|^company_?name$', 'code': r'信用代码|^uni_?code$', 'products': r'产品|^product_?names?$', 'url': r'网址|链接|来源|url|^info_?source$'}


def read_table(path):
    """读取 .csv（UTF-8 或 GBK）和 .xlsx。返回 [{name, code, products, url}]。"""
    if path.suffix.lower() == '.csv':
        b = path.read_bytes()
        try: t = b.decode('utf-8-sig')
        except UnicodeDecodeError: t = b.decode('gb18030', 'replace')
        sheets = [csv.reader(io.StringIO(t, newline=''))]
    else:
        import openpyxl
        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
        sheets = [ws.iter_rows(values_only=True) for ws in sorted(wb, key=lambda s: s.title != '结果')]
    for rows in sheets:
        rows = iter(rows); head = [str(c or '').strip() for c in next(rows, [])]
        col = {k: next((i for i, h in enumerate(head) if re.search(p, h, re.I) and not (k == 'products' and re.search('网址|链接|url|类型|数量', h, re.I))), None) for k, p in COLS.items()}
        if None in (col['name'], col['products'], col['url']): continue
        out = []
        for x in rows:
            v = lambda k: str(x[col[k]] or '').strip().lstrip("'") if col[k] is not None and col[k] < len(x) else ''
            if v('name') and v('products'): out.append({k: v(k) for k in COLS})
        return out
    raise ValueError(f'{path.name} 里没有找到公司名称、产品、网址三列')


def order(f):
    """从旧到新：先看文件名里的日期，再看版本号，最后看修改时间。"""
    d, v = re.search(r'20\d{6}', f.name), re.search(r'V(\d+)', f.name, re.I)
    return (d.group() if d else dt.date.fromtimestamp(f.stat().st_mtime).strftime('%Y%m%d'), int(v.group(1)) if v else 0, f.stat().st_mtime)


def sources():
    return sorted((f for d in (ROOT / 'data', ROOT / 'data/经营产品') for f in d.glob('*') if f.suffix.lower() in ('.csv', '.xlsx') and not f.name.startswith(('~$', 'review'))), key=order)


RULES = 2     # 核对规则的版本。改严后加 1，已收录的会按新规则重新核对
sha = lambda t, n: hashlib.sha1(t.encode()).hexdigest()[:n]
key = lambda r: sha(r['name'] + '|' + r['url'], 16)
def lines(p): return [json.loads(l) for l in p.read_text('utf-8').splitlines() if l.strip()] if p.exists() else []
def write(p, text, enc='utf-8'):
    """先写临时文件再替换，中途断电也不会损坏原文件。"""
    t = p.with_name(p.name + '.tmp'); t.write_text(text, enc, newline=''); t.replace(p)


def merge(files, read=read_table):
    """多份结果表合并：同一企业同一网址，以较新的文件为准。files 从旧到新。"""
    out = {}
    for f in files:
        for r in read(f): out[key(r)] = r
    return out


def pending(rows, state, known, retry=False, shared=frozenset()):
    """需要联网核对的：新增的、产品有变化的；retry 时再加上以前没通过的。来源就是产品页的排在前面。"""
    out = [r for k, r in rows.items() if r['name'] not in known and not by_rules(r, shared) and (k not in state or state[k]['h'] != sha(r['products'], 12) or (state[k]['ok'] and state[k].get('v') != RULES) or (retry and not state[k]['ok']))]
    return sorted(out, key=lambda r: (not state.get(key(r), {}).get('ok'), not any(map(is_product_page, urls(r['url'])))))


def withdraw(rows, state, shared=frozenset()):
    """已收录、但按现在的规则不能作依据的，撤下。返回撤下的条数。"""
    n = 0
    for k, r in rows.items():
        if state.get(k, {}).get('ok') and (why := by_rules(r, shared)):
            state[k].update(ok=[], why=why, raw=r['products'][:300]); n += 1
    return n


def build(state, old):
    """由每条记录的核对结果汇总成每家企业一行。没有核对记录的旧企业原样保留；按旧规则收录、还没重核的先不输出。"""
    touched, rec = {s['name'] for s in state.values()}, {}
    for s in sorted((s for s in state.values() if s['ok'] and s.get('v') == RULES), key=lambda s: (s['name'], s['url'])):
        x = rec.setdefault(s['name'], {'id': 'w' + sha(s['name'], 12), 'name': s['name'], 'products': [], 'url': s['url'], 'retrieved': s['day'], 'review': 'auto'})
        x['products'] = list(dict.fromkeys(x['products'] + s['ok']))
    for x in old:
        if x['name'] not in touched: rec[x['name']] = x
    return sorted(rec.values(), key=lambda x: x['id'])


def main():
    a = argparse.ArgumentParser(); a.add_argument('file', nargs='?'); a.add_argument('--limit', type=int, default=500, help='0 表示全部'); a.add_argument('--workers', type=int, default=16)
    a.add_argument('--check', action='store_true', help='只统计，不联网'); a.add_argument('--retry', action='store_true', help='重新核对以前没通过的')
    o = a.parse_args()
    files = [Path(o.file)] if o.file else sources()
    if not files or not files[-1].exists(): sys.exit('data/经营产品 文件夹里没有 .csv 或 .xlsx 结果表。请放进去后再运行一次。')
    STATE.parent.mkdir(exist_ok=True)
    state = json.loads(STATE.read_text('utf-8')) if STATE.exists() else {}
    keep, known = lines(OUT), {x['name'] for x in lines(ROOT / 'data/operating.jsonl')}
    rows = merge(files); shared = shared_domains(rows.values()); wait = pending(rows, state, known, o.retry, shared); todo = wait[:o.limit or None]
    print(f'{len(files)} 份结果表，{len(rows)} 条，{len({r["name"] for r in rows.values()})} 家企业。')
    print('不能作为“确定”依据、不联网核对的：')
    for k, n in collections.Counter(filter(None, (by_rules(r, shared) for r in rows.values()))).most_common(): print(f'{n:>8}  {k}')
    print(f'可以联网核对、还没核对的：{len(wait)} 条' + ('' if o.check else f'，本次 {len(todo)} 条'))
    if o.check: return
    n = withdraw(rows, state, shared)
    if n: print(f'按现在的规则撤下 {n} 条已收录的记录。')
    n = sum(1 for r in todo if state.get(key(r), {}).get('ok'))
    if n: print(f'其中 {n} 条是已收录、需要重新核对的。')
    gone = sum(1 for k, s in state.items() if s['ok'] and k not in rows)
    if gone: print(f'有 {gone} 条已收录的记录不在现有结果表里，仍然保留。')
    ok, begin, day = 0, time.time(), dt.date.today().isoformat()

    def save():
        write(STATE, json.dumps(state, ensure_ascii=False))
        write(OUT, ''.join(json.dumps(x, ensure_ascii=False) + '\n' for x in build(state, keep)))
        b = io.StringIO(); w = csv.writer(b); w.writerow(['公司名称', '产品', '未通过原因', '来源网址'])
        w.writerows([s['name'], s['raw'], s['why'], s['url']] for s in state.values() if not s['ok'])
        try: write(REVIEW, b.getvalue(), 'utf-8-sig')
        except PermissionError: print('写不进 review-products.csv，请关闭正在打开它的 Excel。')
    try:
        with ThreadPoolExecutor(max(1, min(o.workers, 32))) as ex:
            jobs = {ex.submit(verify, r, shared): r for r in todo}
            try:
                for i, j in enumerate(as_completed(jobs), 1):
                    r = jobs[j]
                    try: ps, why, page = j.result()
                    except Exception as e: ps, why, page = [], f'出错：{type(e).__name__}', ''
                    ok += bool(ps)
                    state[key(r)] = {'h': sha(r['products'], 12), 'name': r['name'], 'url': page or r['url'], 'ok': ps, 'day': day, 'v': RULES, **({} if ps else {'why': why, 'raw': r['products'][:300]})}
                    if i % 200 == 0: save()
                    if i % 50 == 0 or i == len(todo): print(f'{i}/{len(todo)}，通过 {ok}，已用 {(time.time() - begin) / 60:.0f} 分钟', flush=True)
            except KeyboardInterrupt:
                ex.shutdown(wait=False, cancel_futures=True); raise
    except KeyboardInterrupt: print('已停止，下次接着做。')
    save(); print(f'本次通过 {ok} 条，未通过 {len(todo) - ok} 条（原因见 data/review-products.csv）。')


if __name__ == '__main__':
    if hasattr(sys.stdout, 'reconfigure'): sys.stdout.reconfigure(encoding='utf-8')
    main()
