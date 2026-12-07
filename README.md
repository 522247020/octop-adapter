# Octop 懒猫微服适配器

Octop 是一个开源、自托管的 AI 助手。它不仅是工具，更是可并行运作的数字生命体。通过多 Agent 架构，它为团队、家庭和个人构建了既独立又协作的智能环境。

本仓库为懒猫微服应用 `cloud.lazycat.app.octop1` 构建 Linux amd64 安装包。应用和容器镜像由 [TencentCloud/Octop](https://github.com/TencentCloud/Octop) 提供。

## 首次使用

1. 首次安装后，以微服管理员身份打开应用：设置向导会自动填入 Octop 生成的初始口令，点击「验证」后进入管理员账号表单；该表单会自动生成并填入用户名和密码，确认后提交。口令保存在容器的 `/data/octop-login.txt`（指向 `/data/.octop/octop-login.txt`），自动填充失败时可手动读取。
2. 使用 Octop 原生账号登录。微服会为当前微服用户记住首次创建、邀请注册或成功登录的账号和密码。下次打开登录页时会自动填入，不自动提交；完成滑块验证后点击登录。成功修改密码后也会更新记录。团队成员可以通过邀请链接注册，注册页也会自动填入生成的账号和密码，确认后提交。
3. 在 Octop 设置中配置模型供应商和该供应商所需的凭据，再创建 Agent 并开始对话。

网页选择附件时，可以从本机或懒猫网盘选取文件。

设置向导口令的自动填充由网关注入完成：`/api/setup/status` 的 request 阶段仅在 `X-HC-User-Role: ADMIN` 时读取容器内的口令文件，response 阶段确认设置仍未完成后按微服用户保存；`/setup` 页面的浏览器注入等待口令步骤出现后只填充、不提交。设置完成后保存的口令会被删除。

登录、首次创建管理员和邀请注册的账号密码由浏览器注入填充，均不自动提交。管理员或注册请求成功后，网关注入按微服用户记住账号和密码，改密成功后同步更新；登录页在客户端路由到 `/login` 后也能取到记录。

应用入口、首次设置向导、健康接口和网盘文件桥均使用微服鉴权。网盘操作沿用当前用户在网盘中的读写权限。

应用将 `/lzcapp/var/data` 挂载到容器的 `/data`。账户、工作区、密钥和模型配置保存在这里。桌面的 Desktop、Documents 和 Downloads 分别保存在 `/lzcapp/var/desktop` 下的同名目录。备份时请保留这两处数据。本包使用独立的应用 ID，在已有 `cloud.lazycat.app.octop` 的设备上安装时会创建独立实例。

### 可选远程桌面

在 Octop 的控制台进入远程桌面，点击安装并启动。容器重建后保留 Desktop、Documents、Downloads 中的文件，但官方镜像需要重新安装桌面系统组件；回到同一页面点击安装即可。如果提示 APT 正在被占用，等待容器的初始化任务完成后重试。安装需要能访问 Debian 软件源。

## 更新与送审

工作流每天北京时间 12:37 检查上游稳定标签 `vX.Y.Z`。发现新版本后，它会从 `ghcr.io/tencentcloud/octop:<版本>` 解析 Linux amd64 镜像摘要，转存到懒猫官方仓库，用转存返回的镜像地址构建 LPK，并使用对应 GitHub Release 的更新说明提交商店审核。打包后，统一工作流将版本与审核记录写回仓库，并在 GitHub Releases 中提供 LPK。

推送适配配置会运行测试和 dry-run。在 **Actions → Update Octop for LazyCat → Run workflow** 中，保留 `dry-run` 可检查候选版本；取消勾选可执行正式流程。修复曾被拒审的版本后，同时取消 `dry-run` 并勾选 `retry-rejected`，可为同一上游版本生成新的应用修订版。

正式流程通过 `secrets: inherit` 使用组织 Secret `LZC_API_TOKEN`。该 Secret 须授权给适配仓库，其开发者账号须有 `cloud.lazycat.app.octop1` 的权限。仓库需要允许 Actions 写入版本文件、状态锁及 Release。商店使用已有应用档案。

## 本地验证

在仓库根目录运行以下命令。Python 检查依赖 PyYAML，浏览器注入测试使用 Node.js。

```bash
/usr/bin/python3 -B -m unittest discover -s tests -p 'test_*.py'
node --test tests/*.test.*
lazycat-action run --operation check --config lazycat-action.yml --dry-run
```

使用已转存的镜像，可以运行 `python3 tests/runtime_smoke.py`，在临时 Docker 容器中验证向导建号、登录、改密及重建后读取账号和文件。加上 `--desktop` 会实际安装桌面组件，耗时取决于软件源下载速度。

正式打包时，lazycat-action 先更新 Manifest 中的镜像地址，再运行打包检查。检查会验证镜像来自 `registry.lazycat.cloud`，并逐个确认 Manifest 引用的注入脚本已打入 `content` 目录。已转存镜像的适配仓库也可以在本地执行 `lzc-cli project build`。
