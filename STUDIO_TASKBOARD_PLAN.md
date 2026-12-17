# 工作室任务分配面板实施计划

## Context

当前目录为空，需要从零实现一个单工作室内部任务面板：管理员发布、编辑、归档任务并分配成员；成员可被管理员分配，也可自行认领；一个任务允许多名成员协作；任务有默认补助，管理员可为指定成员设置覆盖金额；成员提交完成后由管理员审核，全部成员通过后任务才完成。登录统一走 Keycloak OIDC SSO，后端运行在 Cloudflare Worker，数据存 Cloudflare D1，前端由 Worker 静态托管。

最终交付包含可部署的 Worker + React 管理面板、D1 迁移、OIDC 会话、基于角色的 API 授权、任务/成员/补助/审核闭环，以及覆盖关键规则的自动化和浏览器验证。

## Approach

### 1. 从空目录建立 Worker + React 基础骨架

- 创建 TypeScript 项目，使用 Vite + React 作为 SPA，使用 Cloudflare Vite/Worker 插件构建，Hono 作为 Worker 路由层；不引入 ORM，D1 查询统一通过参数化 SQL 和小型 repository 函数完成。
- 使用 Tailwind CSS + shadcn/ui 风格组件组织界面，图标统一使用 `@phosphor-icons/react`，表单使用受控组件；数据请求使用 TanStack Query，避免把频繁变化的表单值放进全局 Context。
- 建立以下目录边界：
  - `src/worker/`：Worker 入口、Hono 路由、中间件、OIDC、会话与权限。
  - `src/db/`：D1 repository、迁移辅助类型、状态机函数。
  - `src/shared/`：Zod schema、API DTO、枚举和值对象。
  - `src/client/`：路由、页面、组件、查询 hooks、设计 token。
  - `migrations/`：按序号命名的 D1 SQL 迁移。
  - `tests/`：Worker/D1 领域测试；`e2e/`：Playwright 页面流程。
- `wrangler.jsonc` 配置 Worker 入口、D1 binding `DB`、静态资源 binding `ASSETS` 和 SPA fallback；公开配置通过 `vars` 提供，机密值只通过 Worker Secrets 提供。
- 配置脚本：`dev`、`build`、`typecheck`、`test`、`test:e2e`、`db:migrate:local`、`db:migrate:remote`。本地数据库迁移和远程迁移使用同一组 `migrations/*.sql`，不允许手工改远程库。

### 2. 实现 Keycloak OIDC 登录与 Worker 会话

- 新增 `GET /auth/login`：读取 `KEYCLOAK_ISSUER` 的 discovery 文档，生成 `state`、`nonce`、PKCE `code_verifier`，把短期状态写入 `HttpOnly; Secure; SameSite=Lax` 的临时 cookie，再重定向到 Keycloak authorization endpoint。scope 固定为 `openid profile email`，response type 为 `code`，code challenge 使用 `S256`。
- 新增 `GET /auth/callback`：校验 state cookie，向 token endpoint 兑换 code；用 Keycloak JWKS 验证 ID token 的签名、`iss`、`aud`、`exp`、`nonce`；从 `sub`、`email`、`name`/`preferred_username` 同步本地用户。
- 角色映射固定为：Keycloak client role `studio_admin` 或 realm role `studio_admin` 命中即为 `admin`，否则为 `member`；本地 `users.status = disabled` 优先拒绝登录。角色不在 UI 中本地修改，统一由 Keycloak 管理。
- 登录成功后生成至少 256 bit 的随机 opaque session token，只把其 SHA-256 hash 写入 D1 `sessions`，浏览器只保存 `__Host-studio_session` HttpOnly cookie；不把 access token/refresh token 放进浏览器或 D1。会话默认 7 天，滑动续期只更新 `last_seen_at`/`expires_at`，登出立即删除 D1 session 和 cookie。
- 新增 `GET /api/me`、`POST /auth/logout`。所有 `/api/*` 先查会话并把当前用户放入 request context；匿名返回 401，角色不足返回 403。所有写请求额外校验 `Origin` 等于 `PUBLIC_ORIGIN`，避免 cookie 会话被跨站提交。
- Keycloak 客户端按 confidential client + Standard Flow + PKCE 配置，回调地址为 `/auth/callback`；Worker Secret 包含 `KEYCLOAK_CLIENT_SECRET`、`SESSION_SECRET`，`KEYCLOAK_ISSUER`、`KEYCLOAK_CLIENT_ID`、`PUBLIC_ORIGIN` 为非机密配置。

### 3. 建立 D1 任务、协作、补助与审计模型

新增一条初始迁移，表和约束如下；金额全部以人民币分为单位存储，所有金额字段 `CHECK >= 0`，接口只接受整数分。

- `users`：`id`、唯一 `keycloak_sub`、`email`、`display_name`、`role`（`admin|member`）、`status`（`active|disabled`）、`created_at`、`updated_at`、`last_login_at`。
- `sessions`：`token_hash` 主键、`user_id`、`expires_at`、`created_at`、`last_seen_at`；为 user 和 expiry 建索引。
- `tasks`：`id`、`title`、`description`、`priority`（`low|normal|high|urgent`）、`status`（`draft|open|in_progress|in_review|completed|archived`）、`claimable`、`due_at`、`base_subsidy_cents`、`created_by`、`updated_by`、`published_at`、`archived_at`、`created_at`、`updated_at`。
- `task_assignees`：复合主键 `(task_id, user_id)`；`source`（`admin|self_claim`）、`status`（`assigned|in_progress|submitted|approved|rejected`）、可空 `member_subsidy_cents`（非空时覆盖任务默认补助）、可空 `approved_subsidy_cents`（审核通过时冻结的最终金额）、`assigned_at`、`started_at`、`submitted_at`、`reviewed_at`、`reviewed_by`、`review_note`。唯一约束和外键确保同一成员不能重复挂到同一任务。
- `task_events`：`id`、`task_id`、`actor_user_id`、`event_type`、`payload_json`、`created_at`；记录创建、发布、编辑、分配、认领、提交、通过、驳回、归档和补助变更。
- 建立 `tasks(status, due_at)`、`task_assignees(user_id, status)`、`task_events(task_id, created_at)` 索引，列表查询必须带分页上限，默认 50，最大 100。
- 补助规则固定为：当前有效金额 `member_subsidy_cents ?? base_subsidy_cents`；成员覆盖金额只由管理员写入；审核通过时把当前有效金额复制到 `approved_subsidy_cents`，之后不再因任务默认金额变化而改变历史金额。
- 任务状态由服务端在事务内重算：未发布为 `draft`；已归档为 `archived`；至少一条 assignment 且全部 `approved` 为 `completed`；有任意 `submitted` 为 `in_review`；有 assignment 但未进入上述状态为 `in_progress`；无 assignment 为 `open`。`claimable` 独立于状态，允许管理员在任务有协作者时继续开放或关闭认领。
- 状态与权限：管理员可创建、编辑、发布、归档、分配/移除成员、修改成员覆盖补助、审核提交；成员只能读取自己可见的任务、认领/取消自己的 `assigned` assignment、开始处理、提交完成；成员不能改任务字段、改补助或审核他人。
- 缺少成员记录时，不调用 Keycloak Admin API；成员在首次成功登录时自动 upsert 到 `users`，因此管理员只能把任务分配给已登录过的工作室成员。这是 MVP 的明确边界。

### 4. 实现 API 与事务化用例

在 `src/worker/routes` 里按资源拆分路由，在 `src/db` 里复用 repository 和状态机；所有输入用 Zod 校验，所有写操作写 `task_events`。

- `GET /api/overview`：按当前角色返回任务总数、待分配、进行中、待审核、已完成和补助合计；管理员返回全工作室，成员返回自己的可见范围。
- `GET /api/members`（admin）：返回 active 成员目录，支持姓名/邮箱搜索和分页。
- `GET /api/tasks`：支持 `view=all|mine|available`、`status`、`assignee`、`priority`、`q`、`due_before`、`due_after`、`cursor`、`limit`；成员的 `all` 只返回自己参与的任务，`available` 只返回 `claimable=1` 且尚未认领的任务。
- `POST /api/tasks`（admin）：接收 `title`、`description`、`priority`、`dueAt`、`baseSubsidyCents`、`claimable`、可选初始 assignees；创建 task、assignment 和 event 必须同一事务。
- `GET /api/tasks/:id`：返回任务字段、每位成员的 assignment 状态、source、有效补助、可见操作、审计时间线；成员只看到自身 assignment 的审核备注和金额。
- `PATCH /api/tasks/:id`（admin）：可编辑标题、描述、优先级、截止时间、默认补助和 `claimable`；已 `completed/archived` 的任务拒绝编辑。补助变化写入 event，不能覆盖 `approved_subsidy_cents` 历史快照。
- `POST /api/tasks/:id/publish`、`POST /api/tasks/:id/archive`（admin）：发布要求标题非空；归档为软删除，保留所有 assignment、审核和审计数据，列表默认隐藏 archived。
- `POST /api/tasks/:id/assignees`、`PATCH /api/tasks/:id/assignees/:userId`、`DELETE /api/tasks/:id/assignees/:userId`（admin）：新增/修改/移除协作者和覆盖补助；移除只允许在该成员 assignment 为 `assigned|rejected` 时进行，不能删除 submitted/approved 历史。
- `POST /api/tasks/:id/claim`、`POST /api/tasks/:id/unclaim`（member）：认领用带状态条件的 INSERT，依赖复合主键防重复；只能认领 `claimable=1`、未完成/归档且自己未参与的任务；取消只允许自己的 `assigned` assignment。并发冲突返回 409，不静默覆盖。
- `POST /api/tasks/:id/assignees/me/start`、`POST /api/tasks/:id/assignees/me/submit`（member）：`start` 将自己的 assignment 置为 `in_progress`；`submit` 要求 assignment 为 `assigned|in_progress|rejected`，可附 `note`，置为 `submitted` 并触发任务状态重算。
- `POST /api/tasks/:id/assignees/:userId/review`（admin）：body 为 `{ decision: "approve"|"reject", note?: string }`；approve 要求 `submitted`，把有效补助复制到 `approved_subsidy_cents`；reject 必须有非空说明并回到 `rejected`。所有检查、快照、状态重算、event 写入使用一个 D1 batch/事务。
- 统一错误 JSON：`{ code, message, fields? }`；校验失败 422，匿名 401，越权 403，不存在 404，状态/并发冲突 409；前端表单保留输入并显示字段错误，不用静默 toast 掩盖失败。

### 5. 构建任务面板的信息架构与视觉系统

- 视觉基调采用已验证的 Minimalism & Swiss Style：浅色工作台、1px 边框、低阴影、无渐变、8px 间距节奏；字体使用 `Noto Sans SC, PingFang SC, Microsoft YaHei, sans-serif`，避免依赖外部字体 CDN。
- 设计 token 固定为：背景 `#F8FAFC`、表面 `#FFFFFF`、正文 `#0F172A`、弱文本 `#64748B`、边框 `#D7DEE7`、主色 `#0F766E`、主色浅底 `#CCFBF1`、提醒色 `#EA580C`、成功 `#15803D`、警告 `#B45309`、危险 `#B91C1C`；状态始终同时显示文字和图标/徽标，不只依赖颜色。动效只做 150–250ms 的 hover、drawer、toast 过渡，尊重 `prefers-reduced-motion`。
- 登录页：工作室名称、单一“使用 Keycloak 登录”主按钮、登录失败说明和返回入口，不做本地密码表单。
- 受保护应用壳：桌面端 220px 左侧导航 + 顶部用户/登出栏，主内容最大宽度 1440px；管理员导航为“总览 / 全部任务 / 待审核 / 成员”，成员导航为“我的任务 / 可认领 / 已完成”。移动端折叠为顶部菜单，操作区使用 sticky bottom action bar，所有按钮触控区域至少 44px。
- 总览页：顶部显示待审核、进行中、可认领、已完成等 KPI；下方显示“待审核队列”和“临近截止任务”两张表/卡片。管理员看全局，成员看自己的数据。异步数量更新用一个 `role=status` 的上下文提示，不把每个 badge 做成 live region。
- 任务列表页：筛选状态/优先级/负责人/日期、搜索、分页，筛选条件同步 URL；桌面使用紧凑表格（标题、状态、负责人头像+数量、截止时间、补助、更新时间），移动端变为卡片。默认不做拖拽看板，避免把状态修改隐藏在鼠标手势中；如需切换状态只通过有标签的按钮。
- 创建/编辑任务：使用 Dialog/Sheet 表单，字段为标题、描述、优先级、截止时间、任务默认补助、是否允许认领、成员多选；成员补助覆盖值在成员表格中逐行编辑，展示“默认金额 / 成员最终金额”。提交时显示 loading，成功后关闭并刷新查询，失败保留输入、聚焦错误摘要。
- 任务详情页：顶部展示任务状态、截止时间和管理员操作；中部为协作者表格，列出成员、分配来源、个人状态、最终补助、审核动作；下方为活动时间线。管理员有“发布/归档/编辑/分配/审核”，成员有“认领/取消认领/开始/提交完成”。审核拒绝必须在弹窗中填写原因。
- 待审核页：只展示 `submitted` assignment，按提交时间排序；每行支持查看任务详情、通过、驳回。多成员任务按 assignment 审核，全部通过后才显示任务完成；已通过成员的补助锁定并显示冻结金额。
- 成员页只读展示已登录过的成员姓名、邮箱和角色，作为分配选择器的数据源；不在本面板编辑 Keycloak 角色。
- 所有弹窗使用 Radix/shadcn 的焦点管理和 Escape 关闭；输入有 label、hint、错误文本；图标按钮有 accessible name；表格在小屏提供横向滚动但不隐藏关键操作。

### 6. 自动化验证与部署闭环

- 为 D1/Worker 领域逻辑增加 Vitest + Cloudflare Workers 测试池，测试使用迁移后的本地 D1，不依赖真实 Keycloak：
  1. 管理员创建一项默认补助 `10000` 分的任务并添加成员 A 覆盖 `12000`、成员 B 不覆盖；读取详情必须返回 A `12000`、B `10000`。
  2. 成员 A/B 分别提交后，管理员只通过 A，任务必须仍为 `in_review`；再通过 B，任务变为 `completed`，且两条 `approved_subsidy_cents` 分别为 `12000`/`10000`。
  3. member 调用创建、修改任务和审核接口都返回 403；匿名调用受保护 API 返回 401。
  4. 同一成员重复认领返回 409；取消已提交 assignment、删除已提交 assignment 都返回 409；驳回缺少说明返回 422。
  5. OIDC callback 的错误 state、错误 nonce、过期 ID token 均被拒绝；正常 callback 会 upsert 用户并创建 session，logout 后 session 立即失效。
- 为 React 关键流程增加 Playwright：使用配置好的测试 Keycloak realm 登录，验证管理员能创建/发布任务、分配两名成员并设置覆盖补助；成员能看到可认领任务并提交；管理员审核后任务从待审核进入已完成。至少检查 375px、768px、1440px 三个 viewport，键盘可以打开/关闭 Dialog，错误提交不会丢失输入。
- 在完成最后一次代码修改后执行：`npm run typecheck`、`npm run test`、`npm run build`、`npm run test:e2e`；失败测试继续修复，不以截图或静态检查替代行为验证。
- 部署顺序固定为：本地迁移和测试通过后创建 D1、执行 `wrangler d1 migrations apply <database> --remote`、写入 Worker Secrets、配置 Keycloak redirect URI 和角色、执行 `wrangler deploy`；部署后手工走一次真实 SSO 登录、管理员创建/审核、成员认领/提交和登出。

## Critical files & anchors

- `wrangler.jsonc`：Worker 入口、`DB`/`ASSETS` binding、SPA fallback、环境变量和 D1 database id。
- `src/worker/index.ts`：Hono 路由组装、静态资源 fallback、会话/权限中间件挂载点。
- `src/worker/auth/oidc.ts`：discovery、PKCE、ID token 校验、Keycloak role 映射和 session cookie 生命周期。
- `migrations/0001_initial.sql`：users/sessions/tasks/task_assignees/task_events 的完整约束、索引和金额字段。
- `src/client/app/App.tsx`：角色导航、总览、任务列表、详情 Sheet/页面和审核入口的路由根；视觉 token 放在同级样式文件而不是散落页面硬编码。

## Verification

- 工作目录：项目根目录 `/home/umi/115taskmgr`。
- 静态与构建：`npm run typecheck && npm run build` 必须零错误，build 产物包含 Worker 和 SPA 静态资源。
- 领域行为：`npm run test -- task` 必须覆盖默认补助、成员覆盖、多人审核、状态重算、冲突和权限；断言使用具体状态/金额/HTTP 状态码，不测试实现细节。
- 认证行为：`npm run test -- oidc` 必须覆盖 state/nonce/PKCE、JWKS 验证、禁用用户、session 失效；测试不得把真实 token 打进日志。
- 浏览器端到端：准备一个测试 Keycloak realm，设置 `TEST_KEYCLOAK_BASE_URL`、`TEST_KEYCLOAK_REALM`、`TEST_KEYCLOAK_CLIENT_ID`、测试用户凭据后运行 `npm run test:e2e`。具体可观察结果：管理员创建默认 `¥100.00` 的任务，为成员 A 设置 `¥120.00` 覆盖、成员 B 使用默认金额；成员提交后管理员先通过 A，页面仍显示“待审核”，再通过 B，任务详情显示“已完成”和两条冻结金额。
- 响应式与可访问性：Playwright 在 375/768/1440 viewport 检查无横向溢出、关键操作仍可见；键盘 Tab 顺序进入 Dialog、Escape 关闭、焦点回到触发按钮；错误表单出现关联错误文本和提交状态。
- 部署验收：`wrangler d1 migrations apply <database> --remote` 后执行一次真实 Keycloak 登录/登出；确认 API 不把 OIDC token 返回给浏览器，成员角色不能访问管理员接口，归档任务仍可在管理员筛选中查询。

## Assumptions & contingencies

- 按单工作室、单币种人民币、非多租户部署设计；若后续需要多个工作室，再在所有业务表加入 `studio_id`，不在本次实现中提前抽象租户层。
- 成员补助采用“覆盖默认金额”而不是叠加；如果业务改为叠加，保持字段结构但把有效金额函数改为 `base + extra`，同时更新 UI 文案和行为测试。
- 多成员协作下，任务完成条件是所有当前 assignment 都审核通过；若管理员要提前结束任务，使用归档而不是伪造完成状态。
- 首次登录才进入成员目录；如果必须在成员首次登录前预分配，下一步增加 Keycloak Admin API service account 或邀请表，不把未验证的邮箱直接当作成员身份。
- 本期不实现附件、评论、工时、自动结算打款、Keycloak 单点登出和本地角色编辑；任务补助在面板中可追踪并在审核通过时冻结，支付系统另行集成。
- 空目录没有可复用实现；所有列出的 Worker、D1、前端与测试模块都是新建，但必须按上述边界分层，避免在单个 React 页面中混合 fetch、权限和 SQL 逻辑。
