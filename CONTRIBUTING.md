# 添加一家企业

1. 复制 `data/companies/apple.json`，文件名改成企业的英文短名。美股企业可以先生成草稿：

   ```bash
   SEC_CONTACT=you@example.com npm run draft:sec -- AMZN
   ```

2. 打开最新年报，找到按产品划分的收入表，照原值填写 `products` 和 `total`，从高到低排列。
3. 在 `sources` 填原文链接、页码或表名，以及核对日期。
4. 运行 `npm run check`，通过后提交 PR。

## 来源要求

- 优先用监管机构或交易所平台上的原文，其次用公司官网或投资者关系网站。
- 不接受媒体报道、券商研报和百科。
- 新增公司官网域名时，在 PR 里一并修改 `data/source-hosts.json`，并说明它确实属于该公司。

## 复核

由另一个人打开原文，逐项核对数字后合并。
