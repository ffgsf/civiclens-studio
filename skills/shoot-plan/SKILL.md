---
name: shoot-plan
description: 根据天气挑选拍摄时段，或把旁白做成短片分镜、SRT 字幕。
allowed-tools: forecast_window make_story make_srt
---

# 拍摄与分镜

按用户要求选择时段、分镜或字幕。用户已给旁白时直接用它，需要选天气才取预报。天气获取失败先停下，别把演示天气当作真实预报。字幕必须来自本轮分镜，保留镜头顺序。

## 可用步骤

- `forecast_window` 从出门手帐选择拍摄时间，注明天气来源。
- `make_story` 用旁白、上一步的摘录或天气建议生成分镜。
- `make_srt` 从已生成的分镜计算时间码，输出 SRT 字幕。

## 示例

给厦门挑一个演示拍摄时段，再生成分镜和 SRT 字幕。
