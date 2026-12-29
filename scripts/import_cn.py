#!/usr/bin/env python3
"""批量收录 A 股：从巨潮资讯取年报，提取“分产品”收入，核对总额后入库。

  py scripts/import_cn.py --selftest      先用人工核对过的企业检验提取是否准确
  py scripts/import_cn.py --limit 300     处理 300 家；重复运行会接着上次继续
  py scripts/import_cn.py --codes 600276,002594

通过核对的写入 data/auto/，其余记入 data/review.csv 等人工处理。需要：pip install pdfplumber
"""
import argparse, csv, datetime as dt, hashlib, io, itertools, json, re, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
AUTO, CACHE, REVIEW = ROOT / 'data/auto', ROOT / '.cache', ROOT / 'data/review.csv'
API, FILES = 'https://www.cninfo.com.cn/new/fulltextSearch/full?', 'https://static.cninfo.com.cn/'
UNITS = {'元': 1, '千元': 1e3, '万元': 1e4, '百万元': 1e6, '亿元': 1e8}
NUM = re.compile(r'^[-(（]?\d[\d,]*(\.\d+)?[)）]?$')
STOP = re.compile(r'^(主营业务)?分(地区|销售|行业|业务模式|季度)|^(按)?销售模式')


class Review(Exception):
    """数字拿不准，转人工。"""


class Blocked(Exception):
    """对方网站拒绝访问，停止运行。"""


# ---------- 下载 ----------
last = 0.0
def fetch(url, pause):
    global last
    for n in range(4):
        time.sleep(max(0, last + pause - time.time()))
        last = time.time()
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'qipin-importer/0.1 (open source; annual report index)'})
            with urllib.request.urlopen(req, timeout=90) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (401, 403, 429) or e.code >= 520:   # 对方拒绝访问（巨潮用 555），就停，不换方式重试
                raise Blocked(f'网站返回 {e.code}，表示它暂时拒绝程序访问，已停止。请明天再运行，不要反复重试。')
            if e.code == 404 or n == 3:
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if n == 3:
                raise
        time.sleep(5 * (n + 1))


def cached(url, pause):
    """自检用的年报只下载一次，不反复占用对方网站。"""
    f = CACHE / 'pdf' / (hashlib.sha1(url.encode()).hexdigest()[:16] + '.pdf')
    if f.exists(): return f.read_bytes()
    b = fetch(url, pause)
    if b[:5] == b'%PDF-': f.parent.mkdir(parents=True, exist_ok=True); f.write_bytes(b)
    return b


def is_annual(title, year):
    t = re.sub(r'<[^>]+>|\s', '', title)
    t = t.split('：')[-1]
    return bool(re.search(rf'{year}年年度报告(全文)?([（(](更新后|修订版|修订后|更正后|更新版)[)）])?$', t)) and not re.search('摘要|英文|监管公告|半年', t)


def pick(items, year):
    """每家企业只留最新的一份年报全文。"""
    best = {}
    for a in items:
        code = a.get('secCode') or ''
        if not re.fullmatch(r'(00|30|60|68|43|83|87|92)\d{4}', code) or a.get('adjunctType') != 'PDF' or not is_annual(a['announcementTitle'], year):
            continue
        if code not in best or a['announcementTime'] > best[code]['time']:
            best[code] = {'code': code, 'name': re.sub(r'<[^>]+>|\s', '', a['secName']), 'time': a['announcementTime'], 'url': FILES + a['adjunctUrl']}
    return [best[c] for c in sorted(best)]


def listing(year, pause, refresh):
    f = CACHE / f'list-{year}.json'
    if f.exists() and not refresh:
        return json.loads(f.read_text('utf-8'))
    items, day, end = [], dt.date(year + 1, 1, 10), min(dt.date.today(), dt.date(year + 1, 12, 31))
    peak = dt.date(year + 1, 5, 5)
    while day <= end:
        to = day if dt.date(year + 1, 3, 1) <= day <= peak else min(day + dt.timedelta(days=13), end)
        page = 1
        while True:
            q = urllib.parse.urlencode({'searchkey': f'{year}年年度报告', 'sdate': day, 'edate': to, 'isfulltext': 'false', 'sortName': 'pubdate', 'sortType': 'desc', 'pageNum': page, 'pageSize': 30, 'type': ''})
            d = json.loads(fetch(API + q, pause))
            got = d.get('announcements') or []
            items += got
            if not got or not d.get('hasMore'):
                break
            page += 1
        print(f'\r正在取年报目录：到 {to}，已有 {len(pick(items, year))} 家', end='', flush=True)
        day = to + dt.timedelta(days=1)
    print()
    out = pick(items, year)
    CACHE.mkdir(exist_ok=True)
    f.write_text(json.dumps(out, ensure_ascii=False), 'utf-8')
    return out


# ---------- 提取 ----------
clean = lambda c: re.sub(r'\s', '', c or '')
def num(c):
    c = clean(c).replace('，', ',')
    if not NUM.match(c):
        return None
    v = float(re.sub(r'[(),（）]', '', c).lstrip('-'))
    return -v if c[0] in '-(（' else v


def unit_near(text, mark):
    """标题后面 300 字内的“单位：”优先；没有就取标题前最近的一个。"""
    pat = r'单位[:：]?(?:人民币)?(百万元|千元|万元|亿元|元)'
    i = max(text.find(mark), 0)
    after, before = re.search(pat, text[i:i + 300]), re.findall(pat, text[:i])
    return UNITS[after.group(1)] if after else UNITS[before[-1]] if before else None


def product_sections(tables):
    """tables 是连续几页的表格行。返回每个“分产品”部分的 [(名称, 金额)]，以及表内的营业收入合计。"""
    secs, on, total = [], False, None
    for r in tables:
        cells = [clean(c) for c in r]
        first = next((c for c in cells if c), '')
        if not first:
            continue
        nums = [v for v in map(num, cells[1:]) if v is not None]
        if re.fullmatch(r'营业收入合计|营业总收入合计', first) and nums and total is None:
            total = nums[0]
        elif re.match(r'^(主营业务)?分产品', first) or ''.join(cells).startswith('主营业务分产品'):
            on = True
            secs.append([])
        elif STOP.match(first):
            on = False
        elif on and nums and num(first) is None and not re.match(r'^(合计|小计|总计)[\d（(]*', first):
            secs[-1].append((first, nums[0]))
    return [x for x in secs if x], total


def split_subtotals(rows, tol):
    """小计行的金额等于紧接着几行之和时，去掉小计、保留明细。返回 (行, {小计金额: 明细})。"""
    out, parts, i = [], {}, 0
    while i < len(rows):
        s, end = 0, None
        for j in range(i + 1, len(rows)):
            s += rows[j][1]
            if j > i + 1 and abs(s - rows[i][1]) <= tol:
                end = j
                break
            if s > rows[i][1] + tol:
                break
        if end:
            kids = [(re.sub(r'^其中[:：]?', '', n), v) for n, v in rows[i + 1:end + 1]]
            parts[rows[i][1]] = kids
            out += kids
            i = end + 1
        else:
            out.append(rows[i])
            i += 1
    return out, parts


OTHER = re.compile(r'^其他(业务|产品|收入|主营业务)?$')
def assemble(secs, total, tol, complete=False):
    """核对并整理成 products。拿不准就抛 Review。complete：表格本身应当等于总收入（深市格式）。"""
    if not secs:
        raise Review('没有找到分产品收入表')
    if not total or total <= 0:
        raise Review('没有找到总收入')
    neg = [(n, v) for n, v in secs[0] if v < 0]
    if any(not re.search('抵销|抵消', n) for n, _ in neg):
        raise Review('表内有负数')
    rows, _ = split_subtotals([(n, v) for n, v in secs[0] if v > 0], tol)
    # 后面的“占收入 10% 以上的产品”表有时拆得更细，金额对得上就用明细
    for sec in secs[1:]:
        _, parts = split_subtotals([(n, v) for n, v in sec if v > 0], tol)
        rows = [k for n, v in rows for k in next((kids for t, kids in parts.items() if abs(t - v) <= tol), [(n, v)])]
    if any(n.startswith('其中') for n, _ in rows):
        raise Review('“其中”项与小计对不上')
    note = ''
    if neg:     # 抵销数不属于某个产品，与“其他”合并成净额
        rows = [(n, v) for n, v in rows if not OTHER.match(n)]
        note = '年报另列内部抵销，本项为扣除抵销后的净额'
    merged = {}
    for n, v in rows:
        if n in merged and not OTHER.match(n):
            raise Review('产品名称重复')
        merged[n] = merged.get(n, 0) + v
    if any(len(n) > 40 or not re.search(r'[\u4e00-\u9fffA-Za-z]', n) for n in merged):
        raise Review('产品名称读取异常')
    rest = total - sum(merged.values())
    if rest < -tol:
        raise Review(f'产品合计比总收入多 {-rest / total:.1%}')
    if rest / total > (0.005 if complete and not neg else 0.2):
        raise Review(f'有 {rest / total:.1%} 的收入没有对应产品')
    ps = [{'name': n, 'amount': round(v, 2)} for n, v in merged.items()]
    if rest > tol:
        name = '其他（已扣除内部抵销）' if neg else '其他业务' if '其他业务' not in merged else '未列明部分'
        ps.append({'name': name, 'amount': round(rest, 2), **({'desc': note} if note else {}), 'derived': True})
    return sorted(ps, key=lambda p: -p['amount'])


def parse(pdf_bytes):
    import pdfplumber, pypdfium2
    doc = pypdfium2.PdfDocument(pdf_bytes)
    texts = []
    for i in range(min(len(doc), 160)):
        p = doc[i]; t = p.get_textpage()
        texts.append(t.get_text_range()); t.close(); p.close()
    doc.close()
    flat = [re.sub(r'\s', '', t) for t in texts]
    if sum(map(len, flat)) < 2000:
        raise Review('PDF 是扫描件，读不出文字')
    # 深市格式：营业收入构成；沪市和北交所格式：主营业务分产品情况
    sz = next((i for i, t in enumerate(flat) if '营业收入构成' in t and '营业收入合计' in t + ''.join(flat[i + 1:i + 2])), None)
    sh = next((i for i, t in enumerate(flat) if re.search('主营业务分产品情况|主营业务分行业、分产品', t)), None)
    at, mark = (sz, '营业收入构成') if sz is not None else (sh, '主营业务分')
    if at is None:
        raise Review('年报里没有分产品收入表（银行、保险等常见）')
    with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
        grab = lambda a, b: [r for p in pdf.pages[a:b] for t in p.extract_tables() for r in t]
        secs, total = product_sections(grab(at, at + 4))
        scale = unit_near(flat[at], mark) or (unit_near(flat[at - 1][-200:], '单位') if at else None)   # 标题可能在上一页末尾
        if scale is None:
            raise Review('没有找到金额单位')
        if sz is None:
            k = next((i for i, t in enumerate(flat[:at + 1]) if '主要会计数据' in t and '营业收入' in t), None)
            total = None
            if k is not None:
                for r in grab(k, k + 2):
                    c = [clean(x) for x in r]; ns = [v for v in map(num, c[1:]) if v is not None]
                    if c and re.fullmatch('营业收入', next((x for x in c if x), '')) and ns:
                        u = unit_near(flat[k], '主要会计数据') or (unit_near(flat[k - 1][-200:], '单位') if k else None)
                        if u is None:
                            raise Review('没有找到总收入的单位')
                        total = ns[0] * u / scale
                        break
    m = re.search(r'([\u4e00-\u9fff（）()]{4,30}股份有限公司|[\u4e00-\u9fff（）()]{4,30}有限公司)', re.sub(r'.*公司代码[^\n]*|\s', '', ''.join(texts[:1])))
    return {'products': assemble(secs, total, max(1.0, len(secs[0]) if secs else 1) if scale > 1 else 1.0, sz is not None), 'total': round(total, 2), 'scale': int(scale), 'page': at + 1, 'legal': m.group(1) if m else ''}


def record(item, d, year):
    code = item['code']
    ex = 'SS' if code[0] == '6' else 'SZ' if code[0] in '03' else 'BJ'
    top = d['products'][0]
    return {'id': code, 'review': 'auto', 'name': item['name'], 'nameEn': '', 'legalName': d['legal'] or item['name'],
            'tickers': [f'{code}.{ex}'], 'aliases': [f'{code}.SH'] if ex == 'SS' else [], 'country': '中国', 'industry': '',
            'summary': f'按年报的分产品口径，收入最高的是“{top["name"]}”，占 {top["amount"] / d["total"]:.1%}。',
            'period': f'{year} 年度（截至 {year}-12-31）', 'currency': 'CNY', 'scale': d['scale'], 'total': d['total'], 'products': d['products'],
            'sources': [{'title': f'{item["name"]} {year} 年年度报告', 'publisher': '巨潮资讯网', 'url': item['url'], 'page': f'PDF 第 {d["page"]} 页起', 'retrieved': dt.date.today().isoformat()}]}


# ---------- 运行 ----------
def manual():
    return [json.loads(p.read_text('utf-8')) for p in sorted((ROOT / 'data/companies').glob('*.json'))]


def differs(got, want):
    """程序结果与人工结果的差异，返回 (错误, 说明)。人工推算的“其他”项不参与比较。"""
    val = lambda c: [(p['name'], p['amount'] * c['scale']) for p in c['products'] if not p.get('derived')]
    same = lambda a, b: abs(a - b) <= max(1e-4 * abs(b), 1)
    g, w = val(got), val(want)
    every = [p['amount'] * want['scale'] for p in want['products']]
    bad = [x for x in g if not any(same(x[1], e) for e in every)]
    have = [p['amount'] * got['scale'] for p in got['products']]     # 程序推算出的“其他”项金额对得上，也算找到
    miss = [x for x in w if not any(same(x[1], y) for y in have)]
    note = []
    for b in list(bad):         # 程序只取到大类、人工拆得更细：数字没错，不算错误
        for k in range(2, min(len(miss), 6) + 1):
            hit = next((h for h in itertools.combinations(miss, k) if same(sum(v for _, v in h), b[1])), None)
            if hit:
                note.append(f'“{b[0]}”分得较粗'); bad.remove(b); miss = [m for m in miss if m not in hit]
                break
    a, b = got['total'] * got['scale'], want['total'] * want['scale']
    return [f'多出或不同：{x}' for x, _ in bad] + [f'缺少：{x}' for x, _ in miss] + (['总收入不同'] if abs(a - b) > 5e-3 * b else []), note


def selftest(pause):
    ok = wrong = later = 0
    for c in manual():
        url = c['sources'][0]['url']
        if not re.search(r'\.(SZ|SS|BJ)$', c['tickers'][0]) or 'pdf' not in url.lower():
            continue
        try:
            d, note = differs(parse(cached(url, pause)), c)
            if d: wrong += 1; print(f'✗ {c["name"]}：{"；".join(d)}')
            else: ok += 1; print(f'✓ {c["name"]}：与人工核对一致' + (f'（{"；".join(note)}）' if note else ''))
        except Review as e:
            later += 1; print(f'– {c["name"]}：转人工（{e}）')
        except (urllib.error.URLError, OSError) as e:
            later += 1; print(f'– {c["name"]}：下载失败（{e}）')
    print(f'\n一致 {ok} 家，转人工或未下载 {later} 家，错误 {wrong} 家')
    if wrong: print('有错误，先不要批量运行。把上面的结果发给 Claude 修正。')
    elif ok < 5: print('成功的太少，还不能说明提取可靠。把上面的结果发给 Claude 查看。')
    return 0 if not wrong and ok >= 5 else 1


def load_review():
    if not REVIEW.exists(): return {}
    with REVIEW.open(encoding='utf-8-sig', newline='') as f:
        return {r['code']: r for r in csv.DictReader(f)}


class Tee:
    """屏幕输出同时存一份，方便事后查看。"""
    def __init__(self, a, b): self.a, self.b = a, b
    def write(self, s): self.a.write(s); self.b.write(s); self.b.flush()
    def flush(self): self.a.flush(); self.b.flush()


def save_review(d):
    try: _save_review(d)
    except PermissionError: print('写不进 data/review.csv，请关闭正在打开它的 Excel；下一家处理完会再试。')


def _save_review(d):
    with REVIEW.open('w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, ['code', 'name', 'reason', 'url']); w.writeheader(); w.writerows(d[k] for k in sorted(d))


def main():
    a = argparse.ArgumentParser(description='批量收录 A 股年报的分产品收入')
    a.add_argument('--selftest', action='store_true'); a.add_argument('--limit', type=int, default=50)
    a.add_argument('--codes', default=''); a.add_argument('--year', type=int, default=2025)
    a.add_argument('--pause', type=float, default=5.0, help='两次请求之间的秒数，最少 2')
    a.add_argument('--retry', action='store_true', help='重新处理 review.csv 里的企业'); a.add_argument('--refresh', action='store_true', help='重新取年报目录')
    o = a.parse_args(); o.pause = max(2.0, o.pause)
    CACHE.mkdir(exist_ok=True)
    sys.stdout = Tee(sys.stdout, open(CACHE / ('selftest.txt' if o.selftest else 'last-run.txt'), 'w', encoding='utf-8'))
    try: import pdfplumber  # noqa
    except ImportError: sys.exit('缺少 pdfplumber。先运行：py -m pip install pdfplumber')
    try:
        if o.selftest: return selftest(o.pause)
        have = {t.split('.')[0] for c in manual() for t in c['tickers'] if re.search(r'\.(SZ|SS|BJ)$', t)}
        todo, rev = listing(o.year, o.pause, o.refresh), load_review()
        want = set(filter(None, o.codes.split(',')))
        todo = [x for x in todo if x['code'] not in have and (x['code'] in want if want else not (AUTO / f'{x["code"]}.json').exists() and (o.retry or x['code'] not in rev))]
        if want - {x['code'] for x in todo} - have: print('目录里没有：' + ','.join(sorted(want - {x['code'] for x in todo} - have)))
        todo = todo[:o.limit]; AUTO.mkdir(exist_ok=True); ok = 0
        for i, x in enumerate(todo, 1):
            try:
                r = record(x, parse(fetch(x['url'], o.pause)), o.year)
                (AUTO / f'{x["code"]}.json').write_text(json.dumps(r, ensure_ascii=False, indent=2) + '\n', 'utf-8')
                rev.pop(x['code'], None); ok += 1; msg = '✓ ' + r['products'][0]['name']
            except Blocked: raise
            except Exception as e:      # 单家出错不影响其他企业
                msg = str(e) if isinstance(e, Review) else f'出错：{type(e).__name__} {e}'
                rev[x['code']] = {'code': x['code'], 'name': x['name'], 'reason': msg, 'url': x['url']}; msg = '– 转人工：' + msg
            save_review(rev)
            print(f'[{i}/{len(todo)}] {x["code"]} {x["name"]} {msg}', flush=True)
        print(f'\n本次收录 {ok} 家，转人工 {len(todo) - ok} 家。')
    except Blocked as e: sys.exit(str(e))
    except KeyboardInterrupt: sys.exit('\n已停止。再次运行会接着做。')
    return 0


if __name__ == '__main__':
    if hasattr(sys.stdout, 'reconfigure'): sys.stdout.reconfigure(encoding='utf-8')
    sys.exit(main())
