# 把小站里的功能交给一个助手

当前有 9 项技能与 18 个工具。先看[可靠性练习](web/agent/RELIABILITY.md)，再到[爪印小店](petshop/README.md)试一次日结。默认按需选路。文章下方描述的模型选步骤实验请切到“对比千问建议”。

先看[有交互例子的图文课](web/agent/guide.html)。在 [助手](web/agent/index.html) 里先用默认任务，只走一步，确认拿到了明确的时间。再走一步，查看分镜第一行有没有这个时间。最后一步的 SRT 是否连贯？换一个目标，试着用同一份旁白生成分镜与字幕。这次不需要天气工具。

## 一次调用经过哪些文件

| 环节 | 代码 | 你能验证什么 |
|---|---|---|
| 识别目的 | [core.js](web/agent/core.js) 的 infer、plan | 自动识别或用 /shoot-plan 这样的前缀手动选技能；材料与目标分开 |
| 读技能 | [技能源目录](skills)、[编译器](build_skills.py) | 每个 SKILL.md 有 name、description、allowed-tools 和步骤说明，编译结果进入 catalog.js |
| 选动作 | [desk_api.py](desk_api.py)、[desk_model.py](desk_model.py)、[local_llm.py](local_llm.py) | 千问看目标、可用候选与简短执行记录，受限生成一个编号。程序核对编号和技能权限 |
| 执行 | [desk.js](web/agent/desk.js)、[tools.js](web/agent/tools.js)、[brief.js](web/create/brief.js) | 每个工具返回标题、文字和可选的结构化数据。网页把先前结果放入 results，后续函数读取对应字段 |
| 只读查询 | [tools_server.py](tools_server.py)、[浏览器内核](frontend/src/browser.ts) | 本地通过 MCP 调用合成数据统计和受理员可见的知识库。静态站只在遇到这两项任务时才载入 SQLite 与公开样本 |
| 暂停、重试、存读档 | [core.js](web/agent/core.js) 的 tick、pack、unpack | 一次只跑一个就绪动作，失败保留上游结果。手动保存最后一个任务，读档重新核对依赖并清除联网授权 |

浏览器版运行规则。个人 Linux 版具备可选本地千问。匹配多个明确意图时组合不超过三项技能。只有多个同技能的就绪步骤可以并行选择时，模型才参与决定先后。用户目标提出的明确领域优先，素材只进入相关的浏览器函数。每轮重算下一个可执行动作，依赖未满足时禁止跳步。单任务最多八步。浏览器关闭、任务失败或者用户按暂停都可能中断任务，未手动保存的结果会丢失。

这里采用固定工具集合和带依赖的任务规划。模型没有文件读写、终端或任意网络调用权限。通用助手没有接入云模型，网页上的联网天气要勾选，目标是厦门固定位置。写作台原有的可选 DeepSeek 入口独立保留。授权检查在受信的后端完成，浏览器的角色切换只能演示。若要对外提供付费模型或真实数据，须单独实现身份、租户隔离和费用治理。

## 看看每份技能做什么

| 技能 | 原子工具 | 试一句 |
|---|---|---|
| [拍摄](skills/shoot-plan/SKILL.md) | forecast_window、make_story、make_srt | 给厦门挑一个演示拍摄时段，再生成分镜和字幕 |
| [日结](skills/shop-close/SKILL.md) | shop_check、shop_report | 选择“收银日结”示例，验证钱箱差额 |
| [诉件](skills/city-brief/SKILL.md) | query_tickets、search_guides | 江湾街道近7天夜间施工噪声投诉比上期多多少，转给谁 |
| [写作](skills/text-review/SKILL.md) | extract_text、compare_facts、writing_prompt | 摘录重点，检查数字，再给改写提示词 |
| [学习](skills/study/SKILL.md) | drill_card、bench_result | 考考我，再看分类评测报告 |
| [配色](skills/color-check/SKILL.md) | palette_check | 比较 #123F34 与 #FBFAF6 |
| [夜巡](skills/night-watch/SKILL.md) | lamp_check | 把路灯 L07 阈值调到 4.5 |
| [笔记](skills/journal/SKILL.md) | pocket_prompt | 把下面的笔记整理成周报提示词 |
| [创作](skills/harbor-create/SKILL.md) | image_brief、video_brief、game_guide | 给灯塔邮差写插画和视频提示词 |

## 自己改一次

第一步，编辑 skills/shoot-plan/SKILL.md，把第一步说明写得具体些。运行 python build_skills.py，查看 web/agent/catalog.js 变化。网页从这份目录读显示文字，服务端从磁盘读已注册的技能。重启后端才会重新载入。这里刻意只支持简单、单行的元数据以及固定格式的工具步骤，面向本应用，未声称兼容所有生态的技能包。

第二步，在 web/agent/tools.js 的 makeStory 函数里找到 ratio，改变默认值。给横屏、竖屏和不写画幅三种输入各加一个断言。真实行为由代码决定，仅修改说明文字不会改变计算。若要增加新工具，先在 build_skills.py 的 GRANTS 中给指定技能登记，再添加实现、路由和依赖、结果展示与测试。不要自动执行下载的脚本。

第三步，运行回归。用前两行检查技能与选路。用第三行实际执行本地函数、失败与读档。最后一行检查后端，使用临时目录与合成数据。可选的 node web/agent/model-eval.cjs 需要已启动本机千问，逐条测单技能问题。未安装模型可以跳过。

~~~sh
python build_skills.py --check
node web/agent/eval.cjs --strict
node --test web/agent/core.test.cjs web/agent/tools.test.cjs
python -m pytest -q test_desk_api.py test_desk_model.py
~~~

## 两次值得讲的失误

- 初版规则对“明天在厦门，几点出去拍照比较合适”没有候选，随后把拍照与时段的口语表达加入了规则。24 条固定样本的严格匹配由 21 条提高到 24 条，包含追问和拒绝。见 [固定题和初始错误](web/agent/eval.cjs)。这套题覆盖最早七项技能，新增创作功能有单独测试。
- 另取其中 13 个单技能正向样本，一次本地 Qwen2.5-1.5B 选择命中 12 个。它被“摘要”一词带偏，把“想练练判断摘要是否有原文依据，考考我”分到写作。程序依据“考考我”校正为学习。实际耗时、分类可能受环境影响。两组都属于开发集，不能替代独立测试和真实使用数据。

## 设计参考

[海尔招聘原文](https://maker.haier.net/client/job/detail/id/10232638/recommend_record/1)提到了业务工具封装与链路追踪。[立邦的岗位](https://www.liepin.com/job/1982484575.shtml)强调技能、工具调用和执行链路的开发测试。这些是定向样本。这里参考 [Deep Agents 的技能与工具划分](https://github.com/langchain-ai/deepagents)、[Agent Skills 规范](https://agentskills.io/specification)与[公开技能示例](https://github.com/anthropics/skills)，沿用网站已有的 Python、MCP 和浏览器函数。
