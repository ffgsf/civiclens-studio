# 爪印小店

给一家宠物用品与洗护门店的试用版。先看[开店与微信清单](../web/shop/guide.html)、[小程序工程](miniprogram/README.md)。网页作品集只使用十项合成样品。正式门店程序与个人站的 AI 服务分开运行，使用现金记账，无微信支付或电子发票。

## 在电脑上试

已有 Windows x64 版时，双击“爪印小店.exe”，保持控制台开启。第一次在柜台电脑设置店名和管理员密码。练习时保留样品，正式录入时使用独立的 Windows 用户并取消勾选样品。通过“门店设置”添加店员密码。在工作台的“顾客页”取六码，回到店员页取单。结账结果不明时保留原标签页，点“核实上一笔收银”使用原请求号核实。关掉窗口再开，账本保留。请勿向顾客开放已登录店员或店主账号的浏览器。

- 工作台在 http://127.0.0.1:18766/desk.html ，顾客体验在 http://127.0.0.1:18766/index.html 。地址仅本机可见。程序运行期间不要关闭启动窗口。
- SQLite 库默认在 %LOCALAPPDATA%\PawDesk\store.sqlite3 或非 Windows 主目录的 PawDesk 下。PAW_DATA 可指向专用数据目录。升级时不要覆盖数据库。关服务后再做数据维护，数据永不提交代码仓库。
- 不同机器的 EXE 各自保存。多台收银机和微信端要用同一个线上服务。顾客只读上架商品，看到的是刷新时的价格，取单和成交时各重新核价。

## 从源码启动

在 petshop 下使用独立的 Python 3.12 环境。以下为 Windows PowerShell，项目也能在 Linux 上使用。

~~~powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -B check_store.py
.\.venv\Scripts\python.exe server.py
~~~

在 Windows 上构建单文件，包含网页和嵌入式 Python 运行环境，目标电脑无需再安装 Python。打包前确认 ui 目录中只有本项目的六个静态文件。可执行文件未做代码签名。请从可信源构建并校验来源。

~~~powershell
.\.venv\Scripts\python.exe -m pip install pyinstaller==6.22.3
.\.venv\Scripts\python.exe -m PyInstaller --onefile --noupx --name 爪印小店 --add-data "ui;ui" server.py
~~~

## 让微信和店里共用一个后台

店方选好域名和部署地区，按托管商及微信后台要求办理相关手续。以下是供开发人员预演的全新 Linux 单店方案。不要用个人网站代替接口，不要把电脑的 18766 端口直接暴露给公网。在线店默认从空目录开始，现有本机数据不会自动复制。使用有 Docker Compose、DNS 已解析、允许 HTTPS 和证书签发所需端口的服务器。复制源码到服务器后进入本目录，将示例值替换为自有域名，不含 https 和路径。

~~~sh
printf 'SHOP_DOMAIN=%s\n' 'store.example.org' > .env
docker compose config --quiet
docker compose build store
docker compose run --rm store --init
docker compose up -d
docker compose ps
~~~

初始化命令在服务器终端询问店名与密码。店主本人输入，不把密码写在命令行。网关用 Caddy 提供 TLS，store 和网关共用网络命名空间，服务只监听容器内部回环地址，账本保存在 ledger 卷。不得删除数据卷。线上禁止从网页抢先注册管理员。若更换网关容器，应同步重新创建 store，使二者仍共用一个网络。正式使用前需在测试域名验收证书、网关限流、访问边界、卷持久性、恢复和监控。

1. 从移动网络访问真实域名下的 /api/catalog，核对店名。管理员登录 /desk.html 录入一款商品、一项洗护，在顾客页刷新核对。
2. 在微信公众平台配置 request 合法域名，开发者工具填入正确的 AppID 与 HTTPS 源地址。照[小程序说明](miniprogram/README.md)真机测试。取单码不包含手机号或微信身份。
3. 店员使用相同域名下的 /desk.html 取单，确认商品和实收。手机只获得临时选购码，不会扣钱。验收后再走审核和发布。

## 一单怎样落库

[服务入口](server.py)控制登录、角色、CSRF、会话时限和写事务。[业务逻辑](store.py)用整数分计算。顾客提交货号、数量、观察到的标价与版本。服务器重算价格。十五分钟内的取单码不锁库存。若期间价格或资料已改，需重新选购。其他顾客购买同款时，只要库存仍足且资料没改，原码仍可用。结账在同一写事务里检查取单码、库存、现金，标记取单码已用，保存订单和库存变化。客户端丢失响应时，同一请求号和相同内容可取回原单。另一个编号不能重复消费同一码。冲销按原单明细恢复实物库存，原单保留，冲销金额计入冲销发生日。日结以中国标准时间为界。

[自动测试](check_store.py)覆盖最后一件的并发争抢、价格变化、重试、权限、跨日冲销及重启。运行 node --test miniprogram/test.cjs 检查顾客逻辑。python build_demo.py 只从初始样品和 ui 目录生成个人站的浏览器演示，不打开账本。流程参考[宠物店按体型管理服务](https://cueepet.com/services/local/)与 [Odoo 门店工作流](https://www.odoo.com/documentation/19.0/applications/sales/point_of_sale/use.html)。

单店单进程试用范围。店员共享一个角色，订单页展示最近 100 笔，暂无个人审计账号、密码找回、部分退货、线上收款、跨店同步或正式财务报表。顾客页面不应录入私人信息。没有实店、扫码枪、打印机或公网压测数据。
