# 班屏

> 教室里的那块屏。

把班级大屏做成桌面壁纸一样的存在：老师手机上改一改作业和课表，教室电脑的屏上就变了。不用开机、不用切窗口、不用每天手动更新。

![班屏大屏界面](docs/images/board.webp)

## 它是什么

- **挂在壁纸层**：Windows 宿主把大屏挂到桌面壁纸层（WorkerW），开机自启、不占窗口、不挡桌面图标；右下角托盘里能打开老师端、重新配对或退出。
- **老师手机上改**：作业、课表、通知、待办、值日都在网页上填，点「保存并发布」，大屏几秒内同步。
- **自带服务端**：一个零依赖的 Node 进程同时发网页和接口，SQLite 存数据；一台小机器就能跑，也可以自建。

## 功能

### 大屏端

- **12×8 磁贴版面**：作业、课表、待办、值日、班级通知、倒计时、点名、寄语，每块一个内容。
- **版面随手摆**：拖位置、拉大小；装不下时先自动缩字，还不够就自己翻页。
- **逐块字号**：每块磁贴单独调 7 档（80%–150%），标题、翻页也能单独设。
- **三套配色**：墨绿 / 黛蓝 / 纸白，按班级选。
- **大喇叭**：老师发一句 15 字以内的话，大屏整屏盖住 5 秒，然后自己退回去。
- **没配对不给看**：一块大屏没绑班级时只显示配对码，不会露出别的班内容。

### 老师端

- **大屏页就是真实预览**：左边是 16:9 的真实渲染，点一块磁贴，右栏直接改它的内容、标题、字号、翻页，或把它从版面拿掉。
- **手机也能用**：窄屏下缩成单栏，检查器变底部抽屉；班主任电脑上默认落「大屏」页。
- **课表填一次**：一周七天的课表录进去，之后按日期自动取今天该上的课；周末、放假、调休（周六上周三的课）都能表达。
- **花名册与点名**：粘贴名单或传 CSV，值日按周/按天轮流；课堂上点「抽一个」，大屏立刻亮出名字。
- **分工清楚**：班主任管发布和版面；任课老师登进来只有「作业」和「大屏」两屏，各改各的那一科，改完由服务端合并。
- **后台**：`/admin` 独立管理员账号，能看班级、续期、重置班主任口令、解绑大屏、发开通密钥，写操作留审计。

![老师端大屏页](docs/images/teacher-board.webp)

![大喇叭](docs/images/megaphone.webp)

![任课老师看到的作业屏](docs/images/member-homework.webp)

## 三个部件

| 目录 | 是什么 |
| --- | --- |
| `board-web/` | 大屏渲染层，纯静态网页，按 `BoardState v3` 渲染成 12×8 磁贴 |
| `publish-api/` | 零依赖 Node 服务：接口 + 老师端网页（同一个进程） |
| `host-m0/` | Windows 宿主：把渲染层挂到桌面壁纸层（WorkerW）上，带托盘 |

## 装到教室电脑上

从 [Releases](https://github.com/JinCV0/banping/releases) 下 `classboard-<版本>.msi` 双击装。自己打也行（Windows，要 .NET 8 SDK + WiX 5，`pwsh -File scripts\doctor.ps1` 先体检）：

```powershell
pwsh -File scripts\build-installer.ps1 -SkipIcons   # 产物在 dist\，附 build-info.json 与 sha256
```

装完桌面出现「班屏」，并且**开机自动启动**——教室电脑开机就该看到那块屏，不用人去点。

- 不需要管理员，不需要装 .NET（自包含单文件；WebView2 Runtime 用系统自带的）。
- 第一次装完打开：默认连 `https://board.hibot.ink`（**作者自己搭的官方实例**；开新班需要开通密钥，到小红书 26225307944 联系作者获取，见下节），右下角出 6 位配对码和二维码，老师手机扫码绑定。
- 服务架在内网：在 `%LOCALAPPDATA%\班屏\host.json` 写 `{"server": "http://10.0.0.5:8787"}`，或用 `BoardHost.exe --api http://10.0.0.5:8787`。
- 卸载走「设置 → 应用 → 班屏」。日志在 `%LOCALAPPDATA%\ClassBoard\logs\host.log`。

细节见 [installer/README.md](installer/README.md)。

## 别人用这套东西：两条路

`board.hibot.ink` 是**作者自己搭的一台服务器**，别人不能拿来用。接手的人只有两条路：

**A. 自己部署服务端（推荐，免费方案也有）**

一台能常驻 Node ≥22 的机器就够（旧电脑/树莓派/免费云主机都行），跟大屏无关。完整步骤、方案对比、必填环境变量见 **[docs/SELF-DEPLOY.md](docs/SELF-DEPLOY.md)**。部署完把大屏指过去：

```powershell
'{"server":"https://你的域名"}' | Set-Content "$env:LOCALAPPDATA\班屏\host.json" -Encoding utf8
```

（也可以 `BoardHost.exe --api https://你的域名`。`host.json` 放在 exe 旁边，也就是安装目录 `%LOCALAPPDATA%\班屏\`。查找顺序：`--url` > `--api` > exe 旁的 `host.json` > 本地 `board-web/` > 默认的官方实例。）

**B. 用作者自己搭的官方实例（有限体验）**

Releases 里的 msi 装好就默认连 `https://board.hibot.ink`——这是**作者自己搭的一台服务器**，不是公共免费服务。

- 大屏装好后打开，用这个域名在老师端创建班级账号，并把这块大屏绑定到班上；
- **创建账号要一把开通密钥**：到小红书 **26225307944** 联系作者获取（说明用途 + 要几个班）；
- 一把密钥只能建一个班（一钥一班），班的服务期 **90 天**（建班时写死，到期只拦"发布到大屏"，数据还在），续用找作者换新密钥；
- 官方实例的密钥在自建实例上无效，反之亦然（签名种子不同）。

想长期/多班用 → 走 A；只想先看看效果 → 走 B。

## 跑起来（开发）

```bash
cd publish-api && node main.js        # 老师端 → http://127.0.0.1:8787/
cd host-m0 && dotnet build            # 宿主 → bin/Debug/net8.0-windows/BoardHost.exe
```

部署、升级、备份见 [deploy/README.md](deploy/README.md)；接口与数据契约见 [publish-api/README.md](publish-api/README.md) 和 [docs/board-v3.md](docs/board-v3.md)；图标与命名见 [design/README.md](design/README.md)。

接手这个仓库（人或 AI）先读 [AGENTS.md](AGENTS.md)：改哪、怎么自检、怎么发版、什么不能动都在那里。CI 在 `.github/workflows/`：网页服务端每次 push 跑冒烟 + 容器端到端，安装包在 Windows runner 上打，推 `vX.Y.Z` tag 时自动建 Release（版本号唯一来源是 `version.json`）。

## 域名

线上跑在 `https://board.hibot.ink/`（大屏页 `/board/`）。

## 版权与许可

**AGPL-3.0**（见 [LICENSE](LICENSE)）。可以自由使用、修改、自建部署；如果你把改过的版本作为网络服务对外提供，需要一并开放对应的源码。

之所以选 AGPL 而不是 MIT：这个项目本身就靠"托管服务"活着，AGPL 能防住"拿走代码闭源做个同款收费"，又不妨碍学校和老师自己部署。

按 AGPL-3.0 第 7(b) 条，作者要求在分发或对外提供的版本里保留署名：「班屏 / ClassBoard」、作者「JinCV0」、仓库地址 https://github.com/JinCV0/banping，以及页面页脚里的版权行。完整条款见 [NOTICE](NOTICE)。要点：

- **自建实例**：班级、学校内部随便用；改了也可以，但别去掉署名，也别自称官方（官方实例是 https://board.hibot.ink ）。
- **商业使用**：AGPL 允许商业使用，但必须开源、保留署名、不得附加限制；要闭源商用，得先找作者单独取得商业许可。
- **名称与图标**：「班屏」「ClassBoard」和图标未经许可不得用于衍生产品的名称、图标、商店条目，也不得暗示官方关系。
- **内容与责任**：站点上的作业、通知、名单由使用者自己发布，作者不参与编辑、不审核、不背书；本项目按现状提供，不承担数据丢失或服务中断造成的损失。
