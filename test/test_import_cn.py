"""用自制的年报样张检验提取逻辑。运行：python -m unittest discover -s test"""
import importlib.util, io, json, unittest
from pathlib import Path
s = importlib.util.spec_from_file_location('imp', Path(__file__).parent.parent / 'scripts/import_cn.py')
m = importlib.util.module_from_spec(s); s.loader.exec_module(m)
try:
    from reportlab.platypus import SimpleDocTemplate, Table, Paragraph, PageBreak, Spacer
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.cidfonts import UnicodeCIDFont
    pdfmetrics.registerFont(UnicodeCIDFont('STSong-Light')); PDF = True
except ImportError: PDF = False

def make(parts):
    b, st, out = io.BytesIO(), ParagraphStyle('x', fontName='STSong-Light', fontSize=9, wordWrap='CJK'), []
    for p in parts:
        if p == 'BREAK': out.append(PageBreak())
        elif isinstance(p, str): out.append(Paragraph(p, st))
        else: out.append(Table([[Paragraph(str(c), st) for c in r] for r in p], colWidths=[72] * len(p[0]), style=[('GRID', (0, 0), (-1, -1), .5, 'black')]))
        out.append(Spacer(1, 6))
    SimpleDocTemplate(b).build(out); return b.getvalue()
FILL = '示例电器股份有限公司2025年年度报告全文' + '本段是用于凑足正文长度的说明文字。' * 150

class T(unittest.TestCase):
    def test_refused(self):
        import tempfile, urllib.error
        from unittest import mock
        calls = []
        def deny(req, timeout): calls.append(1); raise urllib.error.HTTPError('u', 555, '', {}, None)
        with mock.patch.object(m.urllib.request, 'urlopen', deny), self.assertRaises(m.Blocked): m.fetch('https://x.cn/a.PDF', 0)
        self.assertEqual(len(calls), 1)          # 被拒绝后不重试
        with tempfile.TemporaryDirectory() as d, mock.patch.object(m, 'CACHE', Path(d)), mock.patch.object(m, 'fetch', side_effect=[b'%PDF-1']) as f:
            self.assertEqual([m.cached('u', 0), m.cached('u', 0)], [b'%PDF-1'] * 2); self.assertEqual(f.call_count, 1)
    def test_title(self):
        for t in ['格力电器： <em>2025年</em><em>年度报告</em>', '海天味业2025年年度报告', '某某：2025年年度报告全文（更新后）']: self.assertTrue(m.is_annual(t, 2025), t)
        for t in ['格力电器：2025年年度报告摘要', '格力电器：2025年半年度报告', '2025年年度报告（英文版）', '海外监管公告 - 海天味业2025年年度报告（A股）', '关于2025年年度报告的更正公告', '2024年年度报告']: self.assertFalse(m.is_annual(t, 2025), t)
    def test_pick(self):
        a = lambda c, t, n='2025年年度报告': dict(secCode=c, secName='甲', announcementTitle=n, announcementTime=t, adjunctUrl=f'{t}.PDF', adjunctType='PDF')
        r = m.pick([a('000001', 1), a('000001', 2, '2025年年度报告（更新后）'), a('03398', 3), a('600000', 1, '2025年年度报告摘要')], 2025)
        self.assertEqual([(x['code'], x['time']) for x in r], [('000001', 2)])
    def test_doubt_goes_to_review(self):
        for rows, total in [([], 100), ([('甲', 50.)], None), ([('甲', 90.), ('退货', -10.)], 80), ([('甲', 100.), ('其中：a', 30.), ('乙', 50.)], 170), ([('甲', 90.), ('乙', 30.)], 100), ([('甲', 50.)], 100), ([('甲', 50.), ('甲', 50.)], 100)]:
            with self.assertRaises(m.Review): m.assemble([rows] if rows else [], total, 1)
    def test_matches_manual(self):
        c = next(x for x in m.manual() if x['id'] == 'gree')
        self.assertEqual(m.differs(c, c), ([], []))
        d = json.loads(json.dumps(c)); d['products'][0]['amount'] *= 1.01
        self.assertTrue(m.differs(d, c)[0])
    def check(self, cid, secs, total, scale, complete):
        c = next(x for x in m.manual() if x['id'] == cid)
        ps = m.assemble(secs, total, 1 if scale == 1 else 8, complete)
        self.assertEqual(m.differs({'products': ps, 'total': total, 'scale': scale}, c), ([], []))
        return ps
    def test_real_tables(self):
        """按年报原表的行序录入：小计、“其中”、更细的第二张表、内部抵销。"""
        self.check('midea', [[('智能家居业务', 299927239), ('商业及工业解决方案', 122752958), ('其中：楼宇科技', 35790825), ('机器人与自动化', 31010933), ('工业技术', 27232432), ('其他业务', 28718768), ('其他', 33771534)]], 456451731, 1000, True)
        ps = self.check('wuliangye', [[('酒类产品', 37103992232.59), ('非酒类产品', 3424517537.64)], [('酒类', 37103992232.59), ('其中：五粮液产品', 27936099726.56), ('其他酒产品', 9167892506.03)]], 40528509770.23, 1, True)
        self.assertEqual(ps[0]['name'], '五粮液产品')
        self.check('hikvision', [[('主业产品及服务', 65012347191.96), ('主业建造工程', 2049207766.03), ('创新业务', 25446241111.95), ('机器人业务', 6451513663.26), ('智能家居业务', 5683867278.78), ('热成像业务', 4442928348.49), ('汽车电子业务', 5289209200.80), ('存储业务', 2380400859.63), ('其他创新业务', 1198321760.99)]], 92507796069.94, 1, True)
        ps = self.check('wanhua', [[('聚氨酯系列', 75058224395.81), ('石化系列', 84203810499.10), ('精细化学品及新材料系列', 33189129642.70), ('其他', 26217908965.20), ('抵销', -16286561500.90)]], 203234573814.42, 1, False)
        self.assertEqual(ps[-1]['amount'], 10783409276.81)
    def test_trailing_subtotals_and_derived(self):
        g = [['分产品', ''], ['主业产品及服务', '65,012,347,191.96'], ['主业建造工程', '2,049,207,766.03'], ['小计', '67,061,554,957.99'], ['创新业务合并', '25,446,241,111.95'], ['小计3', '25,446,241,111.95'], ['分地区', '']]
        self.assertEqual([len(x) for x in m.product_sections(g)[0]], [3])
        c = next(x for x in m.manual() if x['id'] == 'moutai')
        ps = [dict(p, **({'derived': True} if p['name'] == '其他业务' else {})) for p in c['products']]
        self.assertEqual(m.differs({'products': ps, 'total': c['total'], 'scale': 1}, c), ([], []))
    def test_coarse_is_not_error(self):
        c = next(x for x in m.manual() if x['id'] == 'wuliangye')
        e, n = m.differs({'products': [{'name': '酒类产品', 'amount': 37103992232.59}, {'name': '非酒类产品', 'amount': 3424517537.64}], 'total': c['total'], 'scale': 1}, c)
        self.assertEqual(e, []); self.assertTrue(n)
    @unittest.skipUnless(PDF, '需要 reportlab')
    def test_shenzhen_layout(self):
        head = ['', '2025年', '', '2024年', '', '同比增减']
        r = m.parse(make([FILL, 'BREAK', '（1）营业收入构成', '单位：元', [head, ['', '金额', '占营业收入比重', '金额', '占营业收入比重', ''], ['营业收入合计', '170,447,058,533.57', '100%', '190,000,000,000.00', '100%', '-1%'], ['分行业', '', '', '', '', ''], ['制造业', '153,781,972,343.46', '90%', '1.00', '1%', '1%'], ['其他业务', '16,665,086,190.11', '9.78%', '1.00', '1%', '1%'], ['分产品', '', '', '', '', '']],
            'BREAK', [['消费电器', '133,055,208,627.13', '78.06%', '148,000,000,000.00', '78%', '-1%'], ['工业制品及绿色能源', '17,380,701,260.95', '10.2%', '1.00', '1%', '1%'], ['智能装备', '680,790,474.57', '0.4%', '1.00', '1%', '1%'], ['其他主营', '2,665,271,980.81', '1.56%', '1.00', '1%', '1%'], ['其他业务', '16,665,086,190.11', '9.78%', '1.00', '1%', '1%'], ['分地区', '', '', '', '', ''], ['内销', '1.00', '1%', '1.00', '1%', '1%']]]))
        self.assertEqual(m.differs(r, next(x for x in m.manual() if x['id'] == 'gree')), ([], [])); self.assertEqual(r['page'], 2); self.assertEqual(len(r['products']), 5)
    @unittest.skipUnless(PDF, '需要 reportlab')
    def test_shanghai_layout(self):
        h = ['营业收入', '营业成本', '毛利率（%）']
        r = m.parse(make([FILL, '(一) 主要会计数据', '单位：元 币种：人民币', [['主要会计数据', '2025年', '2024年'], ['营业收入', '28,873,380,466.76', '26,900,000,000.00']], 'BREAK', '(1). 主营业务分行业、分产品、分地区、分销售模式情况', '单位：万元 币种：人民币',
            [['主营业务分行业情况', '', '', ''], ['分行业', *h], ['食品制造业', '2,739,931.45', '1.00', '40'], ['主营业务分产品情况', '', '', ''], ['分产品', *h], ['酱油', '1,493,372.33', '1.00', '45'], ['蚝油', '486,820.37', '1.00', '30'], ['调味酱', '291,701.05', '1.00', '35'], ['其他', '468,037.70', '1.00', '20'], ['主营业务分地区情况', '', '', ''], ['分地区', *h], ['东部', '1.00', '1.00', '1']]]))
        self.assertEqual(m.differs(r, next(x for x in m.manual() if x['id'] == 'haitian')), ([], [])); self.assertEqual(r['scale'], 10000)
        self.assertTrue(r['products'][-1].get('derived') or any(p.get('derived') for p in r['products']))
if __name__ == '__main__': unittest.main()
