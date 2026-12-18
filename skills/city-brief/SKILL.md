---
name: city-brief
description: 统计街道诉件、比较前后两期、查找分派指引和首次反馈时限。
allowed-tools: query_tickets search_guides
---

# 诉件研判

区分统计和指引。只读查询合成数据，只查受理员可见的指引。没有匹配的主题就追问，不能自动批准、写工单或把首次反馈解释为办结。

## 可用步骤

- `query_tickets` 按街道、主题和天数查询受理统计，对比相邻两期。
- `search_guides` 找派给谁、多久反馈的现行指引并引用原文。

## 示例

江湾街道近7天夜间施工噪声投诉比上期多多少，转给谁？
