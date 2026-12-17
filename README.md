# 澄见 · CivicLens Studio

给自己做的一座小站。记录想法、安排一次出门拍摄，或用一组虚构城市诉件练习如何让 AI 给出有依据的回答。

- **个人主页与手记**。原生 HTML 和 CSS，首页不运行脚本。
- **随身工具**。灵感收藏、天气与拍摄时段、文字整理和模型结果比较。浏览器保存的资料可手动导出。
- **城市研判**。同一组样本分别在浏览器 SQLite 与 Python 后端查询。服务端用 LangGraph 管理暂停和审批，通过 MCP 查询分角色的指引。
- **实验室**。路灯异常检测、视频分镜和字幕、逐题分类评测。数据和流转规则均为虚构示例。

## 本地打开

下载源码，进入含 build_browser.py 的目录。只需 Python 3.12 和现代浏览器即可生成静态站。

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

访问 http://127.0.0.1:8765/ 。不配置密钥也能使用原有研判流程。云端文字处理需要在服务端配置 DEEPSEEK_KEY_FILE，并由使用者逐次确认。不要把密钥写进网页或提交到仓库。面向多人部署前需增加真实身份认证、权限与数据隔离，演示角色不能替代账号系统。

## 修改和验证

修改 web/ 和 frontend/src/ 中的源文件，生成目录可以重新构建。使用 Node.js 与 npm 修改 TypeScript 和 React 组件。

~~~bash
npm ci --prefix frontend
npm run check --prefix frontend
npm run build --prefix frontend
python -m pytest -q
python verify_restart.py
python verify_editions.py
node --test web/studio/test.cjs
~~~

## 数据与许可

本项目以 MIT 许可发布原创源代码与示例。第三方软件保留各自许可，浏览器依赖的许可文件在 frontend/vendor/licenses.txt。模型权重、私有存档和真实数据均不随源码分发。可选天气服务由 [Open-Meteo](https://open-meteo.com/) 提供，地名数据来自 [GeoNames](https://www.geonames.org/)，使用时请遵守服务条款与署名要求。
