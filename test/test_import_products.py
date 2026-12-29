import importlib.util, tempfile, unittest
from pathlib import Path
s = importlib.util.spec_from_file_location('imp2', Path(__file__).parent.parent / 'scripts/import_products.py')
m = importlib.util.module_from_spec(s); s.loader.exec_module(m)
R = lambda name='甲科技（北京）有限公司', url='https://a.com/product.html', products='卷帘门、车库门、产品总览': {'name': name, 'url': url, 'products': products}
class T(unittest.TestCase):
    def test_names(self):
        self.assertEqual(m.product_names('卷帘门、管理部门、战略板块、看得准、卷帘门、设备'), ['卷帘门'])
    def test_rules(self):
        self.assertEqual(m.by_rules(R()), '')
        for u, why in [('', '没有写来源'), ('null', '没有写来源'), ('websearch', '网络搜索'), ('企查查企业简介', '第三方'), ('中标信息提取：某采购', '中标'), ('http://127.0.0.1/product', '有效网址'),
                       ('https://m.qcc.com/firm/1.html', '第三方平台'), ('https://a.1688.com/product', '第三方平台'), ('https://x.gov.cn/product', '第三方平台')]: self.assertIn(why, m.by_rules(R(url=u)), u)
        for u in ['www.a.com', 'https://a.com/', 'https://a.com/；https://a.com/pd.jsp?id=2', 'https://www.china-pump.com/']: self.assertEqual(m.by_rules(R(url=u)), '', u)
        self.assertIn('栏目', m.by_rules(R(products='系统组成')))
        self.assertTrue(m.is_product_page('https://a.com/cpzx/')); self.assertFalse(m.is_product_page('https://a.com/cases/list/')); self.assertFalse(m.is_product_page('https://a.com/'))
    def test_shared(self):
        self.assertEqual(m.domain('https://shop.a.com.cn/x'), 'a.com.cn')
        rows = [R(name=f'{c}有限公司', url=f'https://{c}.dir.com/product') for c in 'abc'] + [R()]
        sh = m.shared_domains(rows); self.assertEqual(sh, {'dir.com'}); self.assertIn('第三方', m.by_rules(rows[0], sh))
    def test_verify(self):
        co = '<p>版权所有 甲科技(北京)有限公司</p>'; page = '<h1>产品中心</h1><li>卷帘门</li>' + co
        self.assertEqual(m.verify(R(), fetch=lambda u: page), (['卷帘门'], '', 'https://a.com/product.html'))
        self.assertEqual(m.verify(R(name='甲科技（北京）有限公司上海分公司'), fetch=lambda u: page)[0], ['卷帘门'])
        self.assertIn('没有企业全名', m.verify(R(name='乙有限公司'), fetch=lambda u: page)[1])
        self.assertIn('产品名', m.verify(R(products='水泵'), fetch=lambda u: page)[1])
        def boom(u): raise OSError()
        self.assertIn('打不开', m.verify(R(), fetch=boom)[1])
        # 首页列了客户案例；只认产品页上的产品
        site = {'https://a.com/': '<a href="/cp/"><span>产品中心</span></a><a href="https://b.com/cp">产品</a> 客户案例：车库门' + co, 'https://a.com/cp/': '<li>卷帘门</li>'}
        self.assertEqual(m.verify(R(url='https://a.com/'), fetch=site.__getitem__), (['卷帘门'], '', 'https://a.com/cp/'))
        self.assertIn('没有找到产品页', m.verify(R(url='https://a.com/'), fetch=lambda u: co)[1])
        # 协会网站的企业介绍页写了全名和产品，但首页不是这家企业
        self.assertIn('没有企业全名', m.verify(R(), fetch=lambda u: page if 'product' in u else '某某协会')[1])
        site = {'https://a.com/': '<a href="/lx">联系我们</a>', 'https://a.com/lx': co, 'https://a.com/product.html': '<li>卷帘门</li>'}
        self.assertEqual(m.verify(R(), fetch=site.__getitem__)[0], ['卷帘门'])
    def test_update(self):
        a, b = R(products='水泵'), R(name='乙有限公司', url='https://b.com/product', products='电机')
        rows = m.merge(['旧', '新'], lambda f: [a, b] if f == '旧' else [dict(a, products='水泵、阀门')])
        self.assertEqual(rows[m.key(a)]['products'], '水泵、阀门'); self.assertEqual(len(rows), 2)
        st = lambda r, ok: {'h': m.sha(r['products'], 12), 'name': r['name'], 'url': r['url'], 'ok': ok, 'day': '2026-12-29', 'v': m.RULES}
        state = {m.key(a): st(a, ['水泵']), m.key(b): st(b, [])}
        self.assertEqual([r['name'] for r in m.pending(rows, state, set())], [a['name']])            # 只有产品变了的
        self.assertEqual(len(m.pending(rows, state, set(), retry=True)), 2)
        self.assertEqual(m.pending({m.key(a): a}, {m.key(a): dict(st(a, ['水泵']), v=1)}, set()), [a])   # 旧规则收录的重核
        self.assertEqual(m.pending(rows, state, {a['name']}), [])                                    # 人工核对过的不重复
        c = R(name='丁有限公司', url='https://www.yun88.com/product/1.html'); sc = {m.key(c): st(c, ['卷帘门']), m.key(a): st(a, ['水泵'])}
        self.assertEqual(m.withdraw({m.key(c): c, m.key(a): a}, sc), 1); self.assertEqual([x['name'] for x in m.build(sc, [])], [a['name']])   # 来源变为平台的撤下
        old = [{'id': 'w1', 'name': b['name'], 'products': ['旧产品']}, {'id': 'w2', 'name': '丙', 'products': ['x']}]
        self.assertEqual({x['name'] for x in m.build(state, old)}, {a['name'], '丙'})                 # 变为不通过的撤下，没核对过的保留
    def test_listed(self):
        try: import openpyxl
        except ImportError: return
        with tempfile.TemporaryDirectory() as d:
            wb = openpyxl.Workbook(); wb.active.append(['说明']); ws = wb.create_sheet('总表'); ws.append(['A股上市板块', '企业名称', '企业简介', '有效手机号', '官网网址'])
            ws.append(['[A股深交所创业板]', '甲科技（北京）股份有限公司', '股票代码为301429.SZ。\n甲科股份（301429.SZ）近年来', '13800000000', 'www.a.com'])
            ws.append(['[A股深交所创业板]', '乙股份有限公司', '代码600001', '-', '-']); wb.save(d + '/x.xlsx')
            info = m.listed([Path(d + '/x.xlsx')])
        self.assertEqual(info, {'甲科技(北京)股份有限公司': {'url': 'www.a.com', 'ticker': '301429', 'short': '甲科股份'}, '乙股份有限公司': {'url': '-'}})   # 不带出手机号；代码与板块不符不采用
        n = '甲科技(北京)股份有限公司'; rows = {'1': R(name=n, url='null', products='水泵'), '2': R(name='乙股份有限公司', url='null'), '3': R(name='丙有限公司', url='null'), '4': R(name=n, url='https://a.com/product', products='阀门')}
        out = m.attach(rows, info); self.assertEqual([r['url'] for r in out.values()], ['www.a.com', 'null', 'null', 'https://a.com/product'])
        w = m.pending(out, {}, set()); self.assertEqual({r['name'] for r in w}, {n})
        k = m.key(w[0]); st = {k: {'name': n, 'url': 'http://a.com/p', 'ok': ['水泵'], 'day': '2026-12-29', 'v': m.RULES}}
        x = m.build(st, [], info); self.assertEqual((x[0]['ticker'], x[0]['short']), ('301429', '甲科股份')); self.assertEqual(m.build(st, x)[0]['ticker'], '301429')
    def test_kinds(self):
        for a, b in [('民营501强企业', '民营500强企业'), ('独角兽', '独角兽企业'), ('A股上市企业', 'A股上市企业'), ('中标企业', ''), ('有公司官网企业', ''), (None, '')]: self.assertEqual(m.kind(a), b)
        st = {'k': {'name': '甲(北京)公司', 'url': 'u', 'ok': ['水泵'], 'day': '2026-12-29', 'v': m.RULES}}
        x = m.build(st, [], {'甲(北京)公司': {'ticker': '301429'}}, {'甲(北京)公司': {'瞪羚企业', '高新技术企业'}}); self.assertEqual(x[0]['types'], ['A股上市企业', '高新技术企业', '瞪羚企业'])
        self.assertEqual(m.build(st, x)[0]['types'], x[0]['types'])
        js = (Path(__file__).parent.parent / 'site/render.js').read_text('utf-8'); self.assertIn('KINDS = [' + ', '.join(f"'{k}'" for k in m.KINDS) + ']', js)
    def test_directory(self):
        rows = {str(i): r for i, r in enumerate([R(name='甲有限公司', url='null', products='水泵、产品总览'), dict(R(name='甲有限公司', url='https://a.com/product', products='阀门'), status='已提取', basis='官网出现公司全称和产品名'),
            R(name='乙有限公司', url='https://www.yun88.com/product/1.html', products='电机'), R(name='丙有限公司', url='https://c.com/p', products='灯具'), dict(R(name='丁有限公司', url='www.d.com', products='轴承'), site_only=True), R(name='91330110MADBECPB9M', products='x泵')])}
        out = {x['name']: x for x in m.directory(rows, {'丁有限公司': {'url': 'www.d.com', 'ticker': '301429'}}, {'甲有限公司': {'瞪羚企业'}}, {'3': {'why': '官网上没有找到企业全名，主体可能不符'}})}
        self.assertEqual(out['甲有限公司'], {'name': '甲有限公司', 'products': ['水泵', '阀门'], 'given': 1, 'url': 'https://a.com/product', 'types': ['瞪羚企业']})
        self.assertEqual(out['乙有限公司'], {'name': '乙有限公司', 'products': ['电机'], 'url': 'https://www.yun88.com/product/1.html', 'third': 1})
        self.assertNotIn('url', out['丙有限公司']); self.assertEqual((out['丁有限公司']['site'], out['丁有限公司'].get('url'), out['丁有限公司']['types']), ('http://www.d.com', None, ['A股上市企业'])); self.assertEqual(len(out), 4)
        with tempfile.TemporaryDirectory() as d: m.write_directory(list(out.values()), Path(d)); self.assertEqual(sum(len(m.lines(f)) for f in Path(d).glob('*.jsonl')), 4)
    def test_https(self):
        co = '甲科技(北京)有限公司'
        def f(u):
            if u.startswith('http://'): raise OSError()
            return {'https://a.com/': co + '<a href="/cp">主营业务</a>', 'https://a.com': co + '<a href="/cp">主营业务</a>', 'https://a.com/cp': '卷帘门'}[u]
        self.assertEqual(m.verify(R(url='a.com'), fetch=f)[0], ['卷帘门'])
    def test_old_rules_hidden(self):
        self.assertEqual(m.build({'k': {'name': '甲', 'url': 'u', 'ok': ['水泵'], 'day': '2026-12-29'}}, [{'id': 'w1', 'name': '甲', 'products': ['水泵']}]), [])
    def test_tables(self):
        want = [{'name': '甲有限公司', 'code': '911', 'products': '水泵', 'url': 'https://a.com/product'}]
        with tempfile.TemporaryDirectory() as d:
            for enc in ('utf-8-sig', 'gb18030'):
                f = Path(d) / '甲-V1-20261228.csv'; f.write_text('company_type,company_name,uni_code,product_names,info_source\n有官网,甲有限公司,911,水泵,https://a.com/product\n', enc)
                self.assertEqual([{k: r[k] for k in want[0]} for r in m.read_table(f)], want)
            a = Path(d) / '甲-V2-20261222.csv'; a.write_text('x')
            self.assertEqual([x.name for x in sorted([f, a], key=m.order)], [a.name, f.name])
            with self.assertRaises(ValueError): m.read_table(a)
            try: import openpyxl
            except ImportError: return
            wb = openpyxl.Workbook(); ws = wb.active; ws.title = '结果'
            ws.append(['公司名称', '统一社会信用代码', '产品名', '来源网址']); ws.append(['甲有限公司', "'911", '水泵', 'https://a.com/product']); wb.save(d + '/a.xlsx')
            self.assertEqual([{k: r[k] for k in want[0]} for r in m.read_table(Path(d + '/a.xlsx'))], want)
if __name__ == '__main__': unittest.main()
