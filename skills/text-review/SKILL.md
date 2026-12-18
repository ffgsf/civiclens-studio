---
name: text-review
description: 从原文提取重点、核对摘要数字，或生成用于改写的提示词。
allowed-tools: extract_text compare_facts writing_prompt
---

# 写作核对

只使用当前材料。将原文与提取结果比较，提醒数字相同仍要核对单位。输出提示词时必须说明尚未发给模型。

## 可用步骤

- `extract_text` 从本次素材中提取原句作为后续输入。
- `compare_facts` 比对摘录和原文的数字，指出核对范围。
- `writing_prompt` 为摘录准备可复用的写作提示词。

## 示例

帮我提取原文重点，核对数字，再整理一个改写提示词。
