# 澄见 · CivicLens Studio

给自己做的一座小站。记录想法、安排一次出门拍摄，或用一组虚构城市诉件练习如何让 AI 给出有依据的回答。

- **个人主页与手记**。原生 HTML 和 CSS，首页不运行脚本。
- **[澄见助手](AGENT.md)**。9 项技能、18 个操作，支持按需选路、按步执行、失败重试和存档恢复。浏览器内有规则选路，可选本机千问。学习课在 docs/agent/guide.html。
- **[爪印小店](petshop/README.md)**。独立的 Python 和 SQLite 门店程序、顾客端、收银台、店主改价与[微信小程序](petshop/miniprogram/README.md)。公开作品页只演示选购，不连接账本。
- **[码头吊车](web/crane/README.md)**。六次装船挑战、调参练习、按原时刻重放和本地续局。
- **灯塔邮差创作工坊**。原创插画、12 秒动画、两款小游戏，见 docs/create/index.html。包含[渲染脚本教程](web/create/film/README.md)、[接信游戏教程](web/play/README.md)与[记忆游戏教程](web/signal/README.md)。
- **[回答找错](web/drill/README.md)**。用八道小题练习核对摘要里的数字、单位和前提。在写作台对照同一段原文，看看程序漏掉了什么。
- **随身工具**。灵感收藏、天气与拍摄时段、文字整理和模型结果比较。浏览器保存的资料可手动导出。
- **城市研判**。同一组样本分别在浏览器 SQLite 与 Python 后端查询。服务端用 LangGraph 管理暂停和审批，通过 MCP 查询分角色的指引。
- **实验室**。路灯异常检测、视频分镜和字幕、逐题分类评测。数据和流转规则均为虚构示例。

## 本地打开

下载源码，可直接用浏览器打开 [docs/index.html](docs/index.html)。想自己重建时进入含 build_browser.py 的目录，只需 Python 3.12 和现代浏览器。

~~~bash
python build_browser.py dist
python -m http.server 8080 --bind 127.0.0.1 --directory dist
~~~

打开 http://127.0.0.1:8080/ 。也可以直接打开 dist/index.html，文件模式的本地存储和跨域请求可能受浏览器限制。页面按需载入。内置的是示例资料和编译产物，没有模型权重或密钥。

## 可选的 Python 服务

~~~bash
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements-lock.txt
.venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8765 --workers 1
~~~

访问 http://127.0.0.1:8765/ 。不配置密钥也能使用原有研判流程。可选云端文字处理需要在启动前将服务端环境变量 DEEPSEEK_KEY_FILE 设为仓库外、仅自己可读的密钥文件路径，并由使用者逐次确认。不要把密钥写进网页或提交到仓库。面向多人部署前需增加真实身份认证、权限与数据隔离，演示角色不能替代账号系统。

## 顺着一次请求读代码

先打开「城市研判」，载入示例，查看统计口径与引用。保存待确认任务，刷新后恢复，再重复确认，观察回执编号。浏览器版和后端各自保存进度，换设备前先从对应页面导出 JSON。打开 [样本与查询口径](DATA.md)、[知识库与检索](KNOWLEDGE.md) 和 [AI 写作台](AI_WORKBENCH.md) 查看实验过程。浏览器版使用本地数据，无法调用后端模型。

## 修改和验证

修改 web/ 和 frontend/src/ 中的源文件，生成目录可以重新构建。使用 Node.js 与 npm 修改 TypeScript 和 React 组件。

~~~bash
npm ci --prefix frontend
npm run check --prefix frontend
npm run build --prefix frontend
python -m pytest -q
python verify_restart.py
python build_skills.py --check
node web/agent/eval.cjs --strict
node --test web/agent/core.test.cjs web/agent/tools.test.cjs web/play/test.cjs web/signal/test.cjs
python verify_editions.py
node --test web/studio/test.cjs web/write/test.cjs web/pocket/book.test.cjs web/palette/test.cjs web/outside/test.cjs web/drill/test.cjs
python build_browser.py docs
~~~

## 数据与许可

本项目以 MIT 许可发布原创源代码与示例。第三方软件保留各自许可，浏览器依赖的许可文件在 frontend/vendor/licenses.txt。模型权重、私有存档和真实数据均不随源码分发。可选天气服务由 [Open-Meteo](https://open-meteo.com/) 提供，地名数据来自 [GeoNames](https://www.geonames.org/)，使用时请遵守服务条款与署名要求。
