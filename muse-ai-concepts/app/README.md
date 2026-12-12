# MUSE · 可运行产品基础

这是从 `muse-daydream-prototype.html` 静态原型向前迈出的真实应用版本。沿用“07 白日梦境”的鼠尾草底色、浅桃色操作、日光拱门和内部悬浮导航，但账号、项目、任务、云端配置与积分流水均来自服务端，不再用示例数据冒充。

## 启动

要求 **Node.js 24 或更新版本**。运行时使用 Node 自带的 HTTP、SQLite 与加密模块，无需 `npm install`，也不需要 Python。

```powershell
cd muse-ai-concepts/app
node server/index.mjs
```

终端会打印访问地址，默认是 `http://127.0.0.1:4173`。这是 MUSE 自己的本地开发服务，与 DeepSeek Harness Web GUI 无关，不会替换或修改 Harness 页面。

如果系统没有全局 `node`，可在当前 DSH 环境使用：

```powershell
& "$env:USERPROFILE\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" server/index.mjs
```

## 已实现

- 邮箱注册、登录、退出、持久会话与“记住我 30 天”。
- 忘记密码与重置密码完整流程；开发邮件写入本地 outbox，不假装已配置 SMTP。
- SQLite 持久化的用户、项目、任务、云端服务商配置、通用积分流水。
- 项目创建、搜索、收藏、真实空作品库与任务历史。
- 同一用户任务的幂等提交；刷新页面不会重复创建任务。
- 可添加多个云端配置并选择默认项；真实适配器已支持 cphone 与火山方舟的四个 gpt-image skill 模型。
- 文生图任务真实经历 `queued → running → succeeded/failed`，支持启动恢复、300 秒超时、失败原因和幂等执行。
- 云端返回的 URL／base64 图片会校验并保存为当前用户私有资产，通过鉴权内容端点访问。
- API Key 只写入、不回显，在服务端使用 AES-256-GCM 加密存储；也支持对应网关的环境变量。
- 默认风格、通知和减少动态效果偏好；修改密码与删除账号。
- 八个原有页面入口；未产生图片时，结果页和修改页显示真实空状态。
- 提示词与风格草稿保存在当前浏览器，登录／注册前后不会丢失。

## 尚未接入（界面会明确说明）

1. **真实文生图已接入，图像编辑尚未接入**：cphone 的 `gpt-image-2.5`、`gpt-image-2.5-sunburst` 与火山方舟的两个 Seedream 模型可生成图片；其他类型目前只能保存配置。连续修改仍会创建文生图任务，还不会把原图作为参考图发送。
2. **积分规则未决定**：默认余额为 0，不擅自赠送、不扣费、不限制联调。通用流水已就绪，但没有充值或支付入口。云端费用按 API Key 所属服务商账户计算。
3. **SMTP 未接入**：忘记密码只写本地开发邮件，不发送互联网邮件。
4. **生产基础设施未配置**：还需要 HTTPS、限流、邮件服务、集中任务队列、对象存储、监控、备份与部署密钥管理。

## 云端配置

打开“设置 → 云端 API 服务商”，可以新增、编辑、删除或设为默认：

- 名称仅用于区分自己的配置。
- Base URL 默认要求 HTTPS；真实执行还会精确校验网关主机、路径和模型白名单。
- 当前默认可用配置为 cphone `gpt-image-2.5`；同网关 sunburst 可作为高画质备用。火山方舟两个模型已预置，但需要自己的 `VOLCENGINE_API_KEY` 或手动加密密钥。
- API Key 可选；留空编辑时保留原密钥。加密密钥优先于环境变量。
- 保存配置不会自动发起测试或生图请求。点击首页生成按钮才会提交真实云端任务，每次当前请求 1 张图片。

| 适配器 | Base URL | 模型 | 环境变量 |
| --- | --- | --- | --- |
| cphone | `https://api.cphone.vip/v1` | `gpt-image-2.5`、`gpt-image-2.5-sunburst` | `TEST_API_KEY` |
| 火山方舟 | `https://ark.cn-beijing.volces.com/api/v3` | `doubao-seedream-5-0-260128`、`doubao-seedream-5-0-pro-260628` | `VOLCENGINE_API_KEY` |

cphone 当前使用 `1024x1024`、`medium`、`n:1`；火山方舟使用 `2K`。返回图片保存到本地后，数据库不会保留带签名的远程下载 URL。新增其他服务商时，只需继续扩展服务端适配器，不需要重写账号、项目或任务体系。

## 数据与安全

默认运行数据：

```text
app/data/muse.db       SQLite 数据库
app/data/.data-key     本地开发数据加密密钥（自动生成，勿提交）
app/data/outbox/       本地密码重置邮件
app/data/assets/       用户私有生成图片（按用户与任务分目录）
```

环境变量：

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | 监听地址 |
| `PORT` | `4173` | 监听端口，测试可用 `0` |
| `MUSE_DB_PATH` | `app/data/muse.db` | 数据库位置 |
| `MUSE_DATA_KEY` | 本地自动密钥 | 32 字节 base64/hex 数据加密密钥，生产必须显式配置并备份 |
| `TEST_API_KEY` | 无 | cphone 备用密钥来源；仅对 cphone 精确网关生效 |
| `VOLCENGINE_API_KEY` | 无 | 火山方舟备用密钥来源；仅对方舟精确网关生效 |

密码使用随机盐与 `scrypt` 哈希；数据库不保存明文密码。会话 token 与重置 token 只保存哈希。写操作要求同源自定义请求头，服务端还设置 CSP、`nosniff` 和禁止嵌入等安全头。所有项目、任务和服务商查询都校验所属用户。

这只是本地 MVP 安全基线，不等同于已经完成生产安全审计。部署公网前必须启用 HTTPS、配置持久密钥、限流与 abuse 防护，并复核云端 Base URL 的 SSRF 策略。

## 测试

```powershell
node --test tests/*.test.mjs
```

测试覆盖认证、会话、密码重置、用户数据隔离、项目与收藏、任务幂等、原子创建与失败回滚、服务商切换与密钥不回显、两个真实网关的模拟请求、图片落盘与私有访问、worker 恢复及旧数据库升级。2026-12-12 集成结果为 **19 / 19 API 与生图测试通过**，所有生图网络响应均由 mock 接管。

应用启动后，可另开终端运行真实 Chrome／Edge 交互回归：

```powershell
node browser-smoke.mjs http://127.0.0.1:4173
```

浏览器测试会创建独立的随机测试账号，实际走通注册、草稿恢复、项目／任务、收藏、两个服务商配置、刷新持久化、真实空结果、退出／再登录和带确认的账号删除，并在 `../previews/live-*.png` 保存截图。可通过 `CHROME_PATH` 指定浏览器路径。本轮完整流程已通过，浏览器 JavaScript 异常为 0。

## 目录

```text
app/
  public/          无框架的真实产品界面
  server/          HTTP、SQLite、安全与领域接口
  tests/           Node API 自动化测试
  data/            本地运行数据（忽略提交）
```

静态设计交付版仍保留在上级目录的 `muse-daydream-prototype.html`，可用于对照视觉与演示未来生成状态。
