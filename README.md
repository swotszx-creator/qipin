# 企品源

查一家企业靠什么产品赚钱。每个数字都附官方披露原文。开源、免费。

- 按企业名、英文名、股票代码搜索，也可以用产品名反查企业
- 显示每个产品的收入、占比和原文出处
- 没收录的企业实时查询 Wikidata，并标明未经核验
- 每家企业有一张静态页，方便搜索引擎收录
- 没有数据库，也没有运行时依赖

## 运行

需要 Node.js 20 或更高版本，不用安装依赖。

```bash
npm run dev     # 构建并打开 http://localhost:4173
npm test        # 测试
npm run check   # 只检查数据
```

## 上线

1. 在 GitHub 仓库的 Settings → Pages，把 Source 设为 GitHub Actions。
2. 双击 `publish.bat`，它会检查数据并上传。以后更新了数据，再双击一次即可。
3. 每次上传后，`.github/workflows/deploy.yml` 会自动测试并发布网站。

换仓库或域名时，修改 `site/config.js` 和 `publish.bat` 里的地址。

`dist/` 是纯静态文件，也可以放到 Cloudflare Pages、Nginx 或对象存储。

## 目录

| 路径 | 内容 |
| --- | --- |
| `data/companies/` | 每家企业一个 JSON 文件 |
| `data/auto/` | 程序提取、尚未人工复核的企业 |
| `data/operating.jsonl` | 经营产品，已对照官网核对 |
| `data/source-hosts.json` | 权威来源域名名单 |
| `data/sponsors.json` | 广告，默认为空 |
| `site/` | 网页 |
| `scripts/` | 检查、构建和 SEC 草稿工具 |

## 批量收录 A 股

需要 Python 3.9 或更高版本。Windows 上双击 `import-cn.bat` 即可，或运行：

```bash
pip install pdfplumber
python scripts/import_cn.py --selftest     # 先和人工核对过的企业比对
python scripts/import_cn.py --limit 300    # 再批量处理，可随时中断，重复运行会接着做
```

- 通过总额核对的写入 `data/auto/`，网页标明“尚未人工复核”。
- 拿不准的记入 `data/review.csv`，不会发布。
- 人工核对后，补全英文名、行业和简介，删掉 `review` 字段，移到 `data/companies/`。
- 程序每 5 秒最多请求一次；巨潮拒绝访问（包括返回 555）时会自动停止，请隔天再运行。

## 收录经营产品

`data/A股企业明细/` 里的企业明细表（.xlsx）用来给没写来源的上市公司补上官网地址、股票代码和简称，再到官网核对产品。表里的联系方式不读取，文件也不会上传。

把 .csv 或 .xlsx 结果表放进 `data/经营产品/`，双击 `import-products.bat`。更新时放入新文件或覆盖旧文件都可以，程序只核对新增和有变化的记录。原始结果表不会提交到代码仓库。

结果表里的企业全部直接收录，写入 `data/directory/`（16 个文件，每行一家）。网页上按核对程度标明：本站核对过、整理时已对照官网、未核对。只更新名录、不联网核对：`python scripts/import_products.py --directory`。

企业分类取自结果表的 `company_type` 一栏，一家企业可以同时属于几类。

核对时，程序逐家打开官网，三项都满足才标为“已核对”：来源是企业自己的官网、网站首页或“关于/联系我们”页写有企业全名、产品页上有这个产品名。只写了首页的，会从导航里找到产品页再核对。来源是第三方平台、网络搜索或空白的，不核对，仍标“未核对”。通过的写入 `data/operating-auto.jsonl`，其余写入 `data/review-products.csv`。程序遵守网站的 robots.txt。

人工核对过的放在 `data/operating.jsonl`，每行一家，`agent: true` 表示代理或经销。

## 数据口径

- 数字按披露原值录入，`scale` 是披露单位（百万填 `1000000`）。
- 占比由金额除以总收入算出。
- `derived: true` 表示该项由总收入减去其他各项得出。

## 广告

在 `data/sponsors.json` 加一条即可。它只显示在对应企业页的来源之后，标注“广告”，到期自动消失。

```json
[{ "companyId": "byd", "title": "标题", "text": "文案", "url": "https://example.com", "start": "2027-01-01", "end": "2027-01-31" }]
```

广告不能影响搜索排序、产品数据和来源等级。

## 许可证

代码采用 [MIT](LICENSE)，数据采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.zh-hans)。
