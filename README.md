<div align="center">

# Sub-Store CFWorks

**Sub-Store 前后端合并的 Cloudflare Workers 一体化部署方案**

后端 API + 前端页面，一个 Worker 全搞定，全程浏览器操作即可部署，跟随上游无痛更新。

<img src="https://img.shields.io/badge/部署-浏览器操作-brightgreen" alt="零命令行部署">
<img src="https://img.shields.io/badge/上游-每日自动同步-blue" alt="自动同步">
<img src="https://img.shields.io/badge/免费-零服务器-orange" alt="零服务器">

</div>

---

## 🙏 致敬

本项目是在 [**ios151**（本名 **baby**）](https://github.com/ios151) 的开创性工作 [sub-store-workers](https://github.com/ios151/sub-store-workers) 基础上发展而来。baby 是 Sub-Store 部署到 Cloudflare Workers 这条路的开拓者，正是他率先把 Sub-Store 后端移植到了 Workers 运行时，并摸索出一套完整的构建、KV 持久化、Cron 定时同步方案，为无数用户省下了服务器成本。

遗憾的是，baby 的 GitHub 账号已因故被封禁，原仓库也随之无法访问。为了让这套方案能够延续下去、并且**更易于新手部署**，本项目在它的基础上做了两件事：

1. **前后端合并**——把原来需要分别部署的 Workers（后端）和 Pages（前端）合并成一个 Worker，绑定单一域名即可使用；
2. **零命令行部署**——把原来"本地 clone + npm 构建 + wrangler 登录"的繁琐流程，简化为全程浏览器操作，构建产物由 GitHub Actions 自动产出，部署只需在 Cloudflare 控制台粘贴代码，跟随上游无痛更新。

**向 baby 致敬。** 如果没有他的开拓，就不会有这个项目。

---

## 这是什么？

[Sub-Store](https://github.com/sub-store-org/Sub-Store) 是一个强大的订阅管理工具（订阅转换、格式转换、下载、分享等）。本项目把它**后端**和**前端**合并部署到一个 Cloudflare Worker 里：

- **后端**：复用 Sub-Store 原始后端全部业务逻辑，跑在 Cloudflare 边缘网络
- **前端**：Sub-Store 官方 Web 界面，直接托管在同一个 Worker 上
- **安全鉴权**：采用 Sub-Store 官方标准的 `?api=` 连接方式，密码路径（如 `/你的密码`）即鉴权手段，前端**不会**自动连接后端
- **数据持久化**：订阅数据存在 Cloudflare KV

> **为什么合并？** 原方案要分别部署 Workers + Pages 两个项目、手动填后端地址、本地 clone + npm 构建，极其繁琐。本项目合并后，**前端 + 后端一个 Worker 全搞定，单域名即可使用**，同时保留官方 `?api=` 的安全连接方式。

---

## 部署思路（先看明白）

本项目采用**「手动部署一次，之后全自动更新」**的模式：

1. **首次手动部署**：你在 Cloudflare 控制台手动创建 Worker、粘贴代码、绑定 KV、设置密码。这一步一次性完成，之后不再重复。
2. **之后全自动更新**：上游 Sub-Store 前后端一更新，GitHub Actions 自动重新构建并自动部署到你的 Worker，你**无需任何操作**。KV 数据、鉴权密码（Secret）都不受影响。
3. **域名自助可选**：绑定自定义域名是可选步骤，由你自行决定绑不绑，自动更新流程不会碰你的域名。

> **自动更新需要什么？** 自动部署需要你把 Cloudflare 的 API Token 配置到 GitHub 仓库的 Secrets 中（仅用于你自己 fork 的仓库，见下文「配置自动更新」）。**本仓库源代码里不包含任何 Token、KV ID、密码等敏感信息，全部通过 Secrets 注入，安全可控。** 如果你不想启用自动更新，也可以只用「下载产物 + 手动粘贴」的方式，详见「手动更新（备选）」章节。

---

## 部署步骤（全程浏览器操作，约 10 分钟）

### 前置准备（一次性）

1. 一个 [GitHub](https://github.com) 账号
2. 一个 [Cloudflare](https://dash.cloudflare.com) 账号（免费即可）

### 第一步：Fork 本仓库

点击右上角 **Fork** 按钮，把本仓库复制到你的账号下。

### 第二步：触发构建，下载产物

1. 进入你的 fork 仓库 → **Actions** 标签页
2. 左侧找到 **Build Worker** 工作流 → 点 **Run workflow** → **Run workflow**
3. 等待约 3-5 分钟，构建完成（绿色 ✅）
4. 点进这次运行，滚动到页面底部 **Artifacts** 区域，下载 **sub-store-cfworks-worker**
5. 解压，得到 `worker.js`（和 `quickjs.wasm`、`worker.js.map`）

> `worker.js` 是核心产物，已包含前后端全部代码。`quickjs.wasm` 是脚本引擎的依赖文件，需一并上传。

### 第三步：在 Cloudflare 创建 Worker

1. 打开 <https://dash.cloudflare.com>，登录你的 Cloudflare 账号
2. 左侧导航栏点击 **Workers & Pages**，进入后点击右上角 **创建** → **创建 Worker**
3. 名称按你喜好填写（如 `sub-store`），点击底部的 **部署** 按钮（这一步会先部署一个默认的 Hello World 模板，稍后再替换成我们的代码）
4. 部署完成后，点击页面右上角的 **编辑代码** 按钮，进入在线代码编辑器
5. 在编辑器里 **全选（Ctrl+A）删除** 默认的示例代码
6. 打开你刚解压得到的 `worker.js` 文件，**全选复制**其全部内容，粘贴到编辑器中
7. 点击右上角 **部署** 按钮保存

> 注意：`worker.js` 是核心产物，已包含前后端全部代码。`quickjs.wasm` 是脚本引擎依赖，暂不需要手动粘贴——它会在下一步通过"上传模块"的方式一并处理（详见下方「补充：上传 wasm 模块」）。

### 补充：上传 quickjs.wasm 模块

`worker.js` 内部通过相对路径引用了 `quickjs.wasm`（脚本执行引擎），需要一并上传，否则用到脚本功能时会报错。Cloudflare 控制台目前对单文件粘贴最友好，wasm 模块推荐两种方式之一：

- **方式 A（推荐，零命令行）**：如果你对脚本引擎功能无需求，可以在 Cloudflare 控制台的 **变量** 里，把 `SCRIPT_ENGINE` 设为 `disabled`，即可跳过 wasm 上传，仅粘贴 `worker.js` 即可正常使用（不影响订阅转换、下载、分享等核心功能）。
- **方式 B（需要 wasm 的完整功能）**：请参考「本地开发（进阶）」章节，使用 `wrangler deploy` 命令部署，wrangler 会自动处理 `quickjs.wasm` 的多模块上传。

### 第四步：绑定 KV 命名空间（存储订阅数据）

1. 在 Cloudflare 左侧导航栏点击 **Workers & Pages** → 顶部切换到 **KV** 标签页
2. 点击 **创建命名空间**，名称**必须**填写 `SUB_STORE_DATA`（区分大小写），点击创建
3. 回到你的 Worker 页面 → 点击 **设置** → 找到 **绑定** 区域 → 点击 **添加**
4. 绑定类型选择 **KV 命名空间**，变量名填写 `SUB_STORE_DATA`，在下拉框里选中你刚创建的命名空间，保存

### 第五步：设置鉴权密码（强烈建议）

> ⚠️ 不设密码的话，任何人只要知道你的 Worker 地址，就能管理你的订阅数据！

1. 回到你的 Worker 页面 → **设置** → 找到 **变量和机密** 区域 → 点击 **添加**
2. 类型选择 **机密（Secret）**，名称填写 `SUB_STORE_FRONTEND_BACKEND_PATH`
3. 值填写 `/你自定义的一串密码`（**必须以 `/` 开头**），例如 `/mySecret123`
4. 点击保存后，**重新部署一次**（回到代码编辑器 → 直接点 **部署**）让密码生效

### 第六步：（可选）绑定自定义域名

1. 在 Cloudflare 左侧导航栏点击 **Workers & Pages** → 点击你的 Worker 名称进入详情页
2. 点击 **设置** → 找到 **域和路由** → 点击 **添加**
3. 选择 **自定义域**，输入你的域名（如 `substore.example.com`），Cloudflare 会自动创建对应的 DNS 记录
4. 确保该域名的 SSL/TLS 加密模式为 **Full**（Cloudflare 首页 → 点击你的域名 → **SSL/TLS** → **概述** → 加密模式选「完全（Full）」）

> 不绑自定义域名也能用，直接用默认的 `https://你的worker名.你的用户名.workers.dev` 即可。
>
> 关于**域名托管**：要绑定自定义域名，该域名的 DNS 必须已托管在 Cloudflare（即域名的 NS 记录指向 Cloudflare）。如果你的域名不在 Cloudflare 上，需要先在 Cloudflare 里「添加站点」并完成 NS 切换。

### 第七步：访问使用

采用 **Sub-Store 官方标准的 `?api=` 连接方式**，密码路径就是鉴权手段。访问时在 URL 里显式指定带密码的后端地址：

```
https://你的worker名.你的用户名.workers.dev/?api=https://你的worker名.你的用户名.workers.dev/你的密码
```

或自定义域名：

```
https://substore.example.com/?api=https://substore.example.com/你的密码
```

例如（假设密码是 `mySecret123`）：

```
https://substore.example.com/?api=https://substore.example.com/mySecret123
```

> **安全说明**：前端页面本身只是个「壳」，不含任何订阅数据。订阅数据都在 `/api/` 下，必须带密码路径才能访问。**前端绝不会自动连接后端**——只有你在 URL 里显式带上 `?api=...密码` 才能进入你的数据。没有密码的人打开这个地址，只能看到一个无法进入的登录界面，看不到你的任何订阅。

---

## 跟随上游无痛更新

本仓库内置两个自动工作流：

| 工作流 | 作用 | 频率 |
| --- | --- | --- |
| **Sync Upstream** | 检测 Sub-Store 后端/前端上游是否有新版本 | 每天 UTC 16:20（北京 00:20） |
| **Build Worker** | 拉取最新上游源码，重新构建并自动部署 | 上游有更新时自动触发，或每天 UTC 16:30 |

也就是说：**上游 Sub-Store 一更新，你的仓库会自动构建出最新产物，并自动部署到 Cloudflare Workers**，你无需任何操作。KV 数据、鉴权密码（Secret）都不受影响。

> 如果上游更新与你的自定义修改冲突，构建会跳过并保留告警，不会冲掉你的数据。

---

## 配置自动更新（启用「上游更新即自动部署」）

> 这是可选的进阶功能。启用后，上游更新会自动部署到你的 Worker，无需手动重新下载粘贴。

### 需要准备 3 个 Secrets

进入你的 fork 仓库 → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**，依次添加：

| Secret 名称 | 值 | 说明 |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | 你的 Cloudflare API Token | 需有 Workers 部署（Edit）权限 |
| `CLOUDFLARE_ACCOUNT_ID` | 你的 Cloudflare 账号 ID | 登录后侧边栏底部，32 位十六进制字符串 |
| `SUB_STORE_DATA_KV_ID` | 你的 KV 命名空间 ID | 见下方「如何获取 KV ID」 |

### 如何获取 API Token（有 Workers 权限）

1. 打开 <https://dash.cloudflare.com> → 右上角头像 → **My Profile** → **API Tokens** → **Create Token**
2. 选择模板 **Edit Cloudflare Workers**（或自定义权限：Account → Workers Scripts → Edit）
3. Account Resources 选你的账号，Zone Resources 选你的域名（或 All zones）
4. 点 **Continue to summary** → **Create Token**，复制生成的 token

> ⚠️ 这个 token 相当于「自动部署的钥匙」，只填进你自己 fork 仓库的 Secrets，**不要**写进任何代码或提交到仓库。

### 如何获取 Account ID 和 KV ID

- **Account ID**：Cloudflare 控制台首页，右下角「API」区域，或任一域名 Overview 页右下角，32 位十六进制字符串。
- **KV ID**：Cloudflare → **Workers & Pages** → 顶部 **KV** 标签页 → 找到 `SUB_STORE_DATA` 命名空间 → 右侧的 ID（32 位十六进制字符串）。

### 配置完成后

之后上游 Sub-Store 更新时，`Sync Upstream` 会检测到 → 触发 `Build Worker` → 自动构建并部署到你的 Worker。你可以在 **Actions** 页查看每次自动部署的结果。

---

## 手动更新（备选）

如果你**不想**配置 Secrets、不想启用自动部署，可以沿用「下载产物 + 手动粘贴」的方式：

1. 进入仓库 **Actions** 页 → 找到 **Build Worker** 工作流 → **Run workflow** 手动触发构建
2. 等待构建完成，到 run 页面底部 **Artifacts** 区下载 `sub-store-cfworks-worker`
3. 解压得到 `worker.js`（和 `quickjs.wasm`），粘贴到 Cloudflare 覆盖旧代码即可完成升级（KV 数据、密码都不受影响）

---

## 环境变量说明

| 变量 | 说明 | 必填 |
| --- | --- | --- |
| `SUB_STORE_FRONTEND_BACKEND_PATH` | 鉴权密码前缀（在 Cloudflare 控制台设为**机密 Secret**，勿写进代码） | 强烈建议 |
| `SUB_STORE_BACKEND_SYNC_CRON` | 后端定时同步 Cron 表达式 | 否 |
| `SCRIPT_ENGINE` | 脚本引擎：`quickjs`（默认）/ `disabled` | 否 |
| `SUB_STORE_BACKEND_CUSTOM_NAME` | 后端显示名称 | 否 |
| `SUB_STORE_BACKEND_CUSTOM_ICON` | 后端图标 URL | 否 |
| `SERVE_FRONTEND` | 是否托管前端页面（默认 `true`） | 否 |
| `SUB_STORE_PUSH_SERVICE` | Bark/Pushover 推送地址 | 否 |

> 以上变量除密码外，都在 `wrangler.toml` 的 `[vars]` 里配置（本仓库已内置合理默认值）。密码因涉及安全，**必须**在 Cloudflare 控制台的「变量和机密」里设为 Secret。

---

## 自定义域名（可选）

绑定自定义域名是**完全可选**的步骤，由你自行决定绑不绑，自动更新流程不会碰你的域名。不绑也能用默认的 `https://你的worker名.你的用户名.workers.dev`。

### 绑定自定义域名教程

1. **前提**：你的域名 DNS 已托管在 Cloudflare（即域名的 NS 记录已指向 Cloudflare）。若还没有，先在 Cloudflare 里「添加站点」并完成 NS 切换。

2. **绑定域名**：Cloudflare → **Workers & Pages** → 你的 Worker → **设置** → **域和路由** → **添加** → 选择 **自定义域**，输入你的域名（如 `substore.example.com`），Cloudflare 会自动创建对应的 DNS 记录。

3. **开启 SSL**：Cloudflare → 首页点击你的域名 → **SSL/TLS** → **概述** → 加密模式选 **完全（Full）**。

4. **验证**：访问 `https://substore.example.com/?api=https://substore.example.com/你的密码`，能进入即绑定成功。

> 示例中的 `substore.example.com` 仅为占位，请替换成你自己的域名。

---

## 本地开发（进阶）

```bash
git clone <你的仓库>
cd sub-store-cfworks
bash scripts/prepare.sh      # 拉上游 + 构建前端
npm install
npm run build                # 构建 worker
npx wrangler dev             # 本地运行
npx wrangler deploy          # 部署
```

---

## 致谢

- [Sub-Store](https://github.com/sub-store-org/Sub-Store) - 原始后端
- [Sub-Store-Front-End](https://github.com/sub-store-org/Sub-Store-Front-End) - 原始前端
- 本项目脱离已停更的 ios151/sub-store-workers 仓库，独立维护

## 许可证

遵循上游 Sub-Store 的开源协议。
