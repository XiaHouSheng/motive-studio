# motive-studio 耦合性报告

> 生成时间:2026-11-29 · 基线:main @ 96f8ec8(v0.5.1)
> 方法:server 端 / web 前端 / 跨包边界 三路并行审查,全部结论附文件:行号证据。
> 配套行动:三期改造路线图(见文末),每期独立验收。

---

## 0. 总览

**整体判断**:import 图为 DAG,无循环依赖;组装采用构造注入(`createApp` 组合根);credentials / SSE / MobileRuntime 接口化良好。骨架是健康的。

但存在**五个巨型耦合点**与**一批契约漂移**:

| # | 问题 | 核心证据 | 影响 |
|---|------|----------|------|
| 1 | `WorkspaceRepository` 上帝仓库类 | `apps/server/src/repositories/workspace-repository.ts:431`(1853 行) | 12 个领域、~50 个 public 方法挤一个类,17 个文件绑死在具体类上 |
| 2 | `useWorkspace` 上帝 Hook + 巨对象透传 | `apps/web/src/features/workspace/use-workspace.ts:79`(1178 行) | 25 个 state、76 字段返回对象经 App→Shell 下传 9 组件;流式每 token 整树 reconcile,面板 memo 全线失效 |
| 3 | AI Provider 工厂缺失 | `solution.ts:41`、`steps.ts:94`、`explanations.ts:42`、`image-import.ts:36`、`mobile.ts:200`、`settings.ts:284` | 6 处 `new OpenAIProvider`,"取 key→判空→构造→记账"样板重复 6 份;测试只能起真 HTTP 假上游 |
| 4 | 跨端契约零集中 | web `lib/api.ts` 61 个路径字符串 vs server 58 端点;错误码分裂 4 处 | 端点改名/加码 = 跨端静默失败;已出现 2 个实锤漂移(见 §4) |
| 5 | `app.locals` service-locator | `app.ts:126-134` ↔ `index.ts:8-9` ↔ `desktop.ts:328-334、398、445` | 隐式依赖靠 `as` 强转维持;desktop 用 `Parameters<typeof createMobileRouter>[0]` 反推类型,签名漂移运行时才爆 |

**实锤漂移(已是 bug,待修)**:

1. `apps/server/src/routes/health.ts:7` 硬编码 `APP_VERSION = "0.4.0"`,而 `config.ts:31`(来自 package.json)为 0.5.1 —— `/api/health` 与 `/api/app/info` 版本号不一致。
2. 图片白名单漂移:web `lib/chat-images.ts:39` 接受 `image/gif`(前端转码兜底),server `routes/image-input.ts:6-10` 白名单无 gif —— 靠 web 端转码掩盖。

---

## 1. server 端(apps/server/src)

### 1.1 WorkspaceRepository:12 领域上帝类

`repositories/workspace-repository.ts:431-1853`,单个 `class WorkspaceRepository`,构造只收 `DatabaseSync`(:432-436),另导出 20+ 个 interface/type(:36-269)与 10 个行映射函数。

**职责清单(按方法约 50 个 public 方法)**:

| 领域 | 代表方法(行号) |
|---|---|
| 工作区整体读取/替换 | `getWorkspace` :438(9 表全量扫描内存组装)、`replaceWorkspace` :1470、`insertAssetsFromBackup` :1498 |
| 题组 | `createGroup` :545、`renameGroup` :622、`deleteGroup` :635、`listGroupSummaries` :722 |
| 卷组 | `createPaperGroup` :567、`renamePaperGroup` :587、`deletePaperGroup` :600 |
| 题目 | `getQuestion` :640、`createQuestion` :652、`importQuestions` :697、`updateQuestion` :739、`deleteQuestion` :781 |
| 步骤+修订 | `createStep` :786、`updateStep` :836、`deleteStep` :918、`replaceSteps` :923、`writeRevision` :963、`listRevisions` :998 |
| 对话 | `getConversationByStep` :1018、`getChatContext` :1053、`appendTurn` :1139 |
| 讲解 | `getExplanationContext` :1094、`createExplanation` :1236、`deleteExplanation` :1288 |
| 批注 | `createAnnotation` :1298、`updateAnnotation` :1321、`deleteAnnotation` :1369 |
| 导出 | `getQuestionExport` :1377、`getGroupExport` :1389、`getPaperGroupExport` :1401、`exportBackup` :1466 |
| 资产 | `findAssetBySha256` :1574、`createAsset` :1603、`linkAssets` :1638、`unlinkQuestionAsset` :1657 等 |
| AI 上下文/用量 | `getQuestionContext` :1671、`recordContextSnapshot` :1698、`recordAiRequest` :1722、`getAiUsage` :1746 |

不分层:直接持 `this.db` 每方法内联 SQL;同时内嵌领域规则(重排常量 :271-272)。

**被导入统计(17 个非测试文件)**:`app.ts:8`(值导入)+ 16 个 route(`import type { WorkspaceRepository }`,无法以窄接口替换)+ 4 个 service 取 DTO 类型(context-builder、explanation-context-builder、question-context、question-image)。

**事务边界**:`withTransaction`(db/client.ts:8-18)只包在仓库单方法内部(11 处);跨方法的业务原子性留在 route 层拼(见 1.3),无业务级 Unit of Work。

### 1.2 routes ↔ repository:无 service 层,route 承担完整用例

- 18 个 route 全部为 `createXxxRouter(deps…)` 工厂(app.ts:77-105 注册),依赖参数传入——这部分健康。
- **无 service 层**:route 直接调 repository;AI 相关"service"只是无状态 prompt 组装/解析纯函数。
- Route 直接写 SQL?无。但**业务用例写在 route**:
  - `routes/steps.ts:51-220` 流式聊天完整编排(模型配置 :69、vision 校验 :78、图片落盘去重 :83-87、SSE 事件泵 :96-161、中断 :112-119/:175、落库 :180、记账 :190-196)。
  - `routes/solution.ts:24-118` 方案生成完整用例。
  - `routes/settings.ts:276-341` 连通性测试用例(60s 超时、首 delta abort、finish_reason 诊断)。
  - `routes/mobile.ts:107-126、185-229、231-253` 配对/提取/提交编排。
- **跨 route 重复**:`image-import.ts:30-36` 与 `mobile.ts:194-200` 的"取 apiKey→判空→getConfig→new OpenAIProvider→生成→recordAiRequest 双路记账"几乎逐行相同;`steps.ts:83-87` 与 `services/question-image.ts:20-25` 的"prepare→findAssetBySha256→createAsset"重复。

### 1.3 跨调用无事务(一致性漏洞)

- `solution.ts`:`recordContextSnapshot`(:58)、`recordAiRequest`(:87/:98)、`replaceSteps`(:94)三次独立调用,`replaceSteps` 失败时 `ai_requests` 已记 `ok=true`。
- `services/question-image.ts:28-42` attachImages:校验每题 8 张上限后逐题 `linkAssets`,中途失败留部分关联。
- `steps.ts:83-87`:图片先落盘+建资产行,流式失败后成为孤儿,无清理路径。
- `routes/backup.ts:88-110` 恢复备份:`replaceWorkspace`(内部一个事务)之后逐张写资产,事务外失败=半恢复状态。

### 1.4 services/ai 内部依赖(单向,无环)

生成器依赖接口 `AIProvider`(types.ts:9)——这一侧抽象正确。问题在:

- **route 层直接 `new OpenAIProvider(config, apiKey)`(6 处,全值导入)**,`AIProvider` 接口在 route 层失效。
- AI 服务以 `import type` 直接耦合 workspace-repository 的 DTO(ChatContextData/ExplanationContextData/QuestionContextSource),无独立上下文数据接口。
- `ProviderSettingsStore` 内部有可变内存密钥缓存(`apiKey` :141、`restorePromise` :143),启动时必须显式调 `restore()`(index.ts:12 / desktop.ts:362)——时序耦合,忘调则密钥为 null。

### 1.5 组装与横切模块

- `app.ts:55-137` 手动构造注入(组合根),同时把同一批实例塞进 `app.locals`(:126-134)。
- `index.ts:8-9` 用类型断言从 app.locals 反向挖出 `db`、`settingsStore` 强转后再 `restore()`——service-locator + 强转。
- `desktop.ts` 更深::313 `app.locals.mobileSessions as MobileSessionStore`;:328-334 用 `Parameters<typeof createMobileRouter>[0]` 反推类型并二次挂载 mobile 路由(路由清单在 app.ts 与 desktop.ts 各维护一份);:398/:445 `(app.locals.db as DatabaseSync).close()`;内部 manager↔runtime 闭包互指(:333 与 :345-349)。
- 横切模块(frpc-manager / lan / mobile-runtime / mobile-session / remote-access-store)本身是叶子、互不引用;耦合集中在 settings 路由(8 个依赖)与 mobile 路由(7 个依赖)。

### 1.6 config / db

- `config.ts:7-15` 导入即冻结的模块级常量,被 4 个文件直接 import,含 `routes/mobile.ts:4`(route 读全局 PORT)与 `routes/app-info.ts:3`。
- `db/client.ts` 非单例,但 `openDatabase` 打开即迁移+种子(:30-31,副作用藏工厂);真正等价"全局单例"的是一个进程一个 `DatabaseSync` 实例,散布在 repository + 3 个 settings store + RemoteAccessStore 共 5 个类手中。

### 1.7 层次倒置清单

1. **repository 抛 HTTP 错误**:workspace-repository.ts:34 `import { HttpError }` —— 持久层耦合 HTTP 语义;同样遍布 8+ 个 service(`http-error` 全库 24 个引用文件)。
2. **middleware 依赖 routes**:middleware/access-gate.ts:3 `import { isLocalRequest } from "../routes/loopback.js"`。
3. **services/ai 依赖 repositories 类型**:context-builder.ts:4 等 3 处。
4. **services/settings 依赖 services/ai**:prompt-settings-store.ts:5(DEFAULT_PROMPTS)。
5. **AI 类型泄漏成全局词汇**:question-image.ts:3 与 routes/image-input.ts:1 都 import `ImportImage`。
6. **service-locator 强转**:见 1.5。
7. **route 读全局 config**:mobile.ts:4(PORT)、app-info.ts:3。

### 1.8 测试与 mock 难度

- 14 个测试文件全部 `createApp` 起真 Express,用临时 dbPath/uploadsDir 隔离,**不需要 vi.mock**——因无 import 级单例,隔离成本低(优点)。
- 但 AI 依赖无法进程内 mock(6 个 route 硬 `new OpenAIProvider`),只能起真 HTTP 假上游再经 `/api/settings/provider` 指过去(solution.test.ts:57-92、chat-stream.test.ts:64-99)——每测试 2 个真实监听端口。
- 测试同样依赖 `app.locals.db as DatabaseSync` 强转(solution.test.ts:44 等)。

---

## 2. web 前端(apps/web/src)

### 2.1 useWorkspace:god hook + 76 字段巨对象

`features/workspace/use-workspace.ts:79` 起,**25 个 useState + 3 个 useRef**(:81-112):数据域 4 个、聊天域 2 个、生成域 4 个、版本域 3 个、图片导入弹窗 7 个、手机导入 4 个、vision 1 个。

**返回对象(:1096-1175)76 个字段**,含约 33 个动作函数,覆盖题目/分组/批注/方案/步骤/聊天/偏好/备份全部领域。

**消费方**:App.tsx:5 唯一调用点;`WorkspaceApi = ReturnType<typeof useWorkspace>`(:1178)被 8 个组件 import(workspace-shell、top-bar、group-sidebar、solution-panel、chat-panel、add-question-dialog、mobile-capture-dialog、revision-history-dialog),经 shell 单对象下传,最深处 3 层(solution-panel → RevisionHistoryDialog/StepEditDialog)。

**重渲染问题**:返回对象每次渲染新建字面量 → 25 个 state 之一变化 → App 重渲染 → 整棵 WorkspaceShell 树 reconcile。三个面板的 `memo`(solution-panel:625、group-sidebar:622、chat-panel:595、top-bar:289)对 workspace 变化**无效**。最典型:流式聊天每个 text-delta 调 `setStreamingByStep`(:513-523),且 `sendMessage` 依赖 `streamingByStep`(:600)导致函数身份每 token 变化。workspace-shell.ts:44-58 的 `minimapRebuildKey` useMemo 注释明确承认此扰动——对症补丁而非根治。

**与 stores/ui 双向语义耦合**:订阅 6 个 selector(:114-119),同时 `useUiStore.getState()` **命令式写回 22 处**(:278-1085);ui.ts:115 注释声明"失效项由 use-workspace 的选择恢复逻辑回落"——ui store 正确性依赖 hook 的 effect(:259-294),没有明确 owner。

### 2.2 lib/api.ts:15 域 55+ 方法的全应用枢纽

- 约 15 个域、55+ 方法(:129-502);被 **14 个文件**直接 import(9 个 settings 组件绕过 use-workspace 直连,与 workspace 形成两条并行数据通道;add-question-dialog 同时吃 workspace 又直调 api)。
- 统一封装 `ApiError`/`request<T>` 存在,但 `downloadFile`(:63-90)与 `streamMessage`(:321-388)各复制一份 fetch try/catch;`top-bar.tsx:43` 绕过封装裸调 `fetch("/api/health")`。
- 错误码→词条契约分散 3 处(api.ts 常量、error-keys.ts:7-26、dictionaries/errors.ts),新增一个错误码要改 4 个文件(含 server)。

### 2.3 三大面板(各自 600 行左右)

| | solution-panel(625) | group-sidebar(622) | chat-panel(595) |
|---|---|---|---|
| props | `workspace: WorkspaceApi` | `workspace, onNavigate?` | `workspace, onClose` |
| 从 workspace 解构 | 19 字段 | 16 字段 | 10 字段 |
| 内部 useState | 8 | 7 | 6+5 ref |
| 直接调 api.ts | 0 | 0 | 0 |
| ui store 订阅 | 5 selector | 5 | 1 |

- **面板互不 import**,通信全经 `useUiStore`(隐式总线):如 solution-panel:151 `openDiscussion` → ui.ts:178-185 → chat-panel 响应。面板间没有接口,只有共享 store 的约定。
- 同一组件两条数据通道:add-question-dialog 既吃 workspace(:121-136)又直接 import api(`importQuestionsFromPdf`:343)。

### 2.4 组装层

- App.tsx:11 调 `useWorkspace()`,:52 单对象传给 WorkspaceShell;App 还负责跨 store 编排:主题监听(:16-22)、服务端偏好 hydration 逐字段分发到两个 store(:27-48,5 个 `*Touched` 竞态旗标分散在两个 store)。
- WorkspaceShell 订阅 16 个 ui-store selector(:26-39),从 stores/ui import 布局常量(:15,跨层取常量)。

### 2.5 偏好持久化散布 5-6 处、3 种模式

1. stores/ui.ts 手写 localStorage(17-74 + 模块级 subscribe:207-217);
2. stores/preferences.ts 手写 localStorage + 4 个 `PreferenceFieldQueue` 队列实例(:71-74)+ 直接操作 documentElement(:15-22);
3. stores/theme.ts 手写 localStorage + lib/theme.ts 的 DOM 应用;
4. lib/chat-drafts.ts 独立 localStorage;
5. App.tsx:27-48 启动 hydration 编排;
6. index.html 预绘脚本承担首帧语言/字号(第 6 处,键名纯手工同步)。

ui.ts 里"存储不可用静默吞掉"的 try/catch 空注释块重复 8+ 处。

### 2.6 i18n

- 被 32 个文件引用;底层 primitive 也耦合翻译层(components/ui/dialog.tsx:3,28,108 直接 useT)。
- 跨域深挖词条:chat-panel.tsx:586 用 `t("solution.asset.zoomHint")`(chat 伸进 solutions 域);mobile-capture-dialog.tsx:13-16 把词条 key 当常量数组;4 个组件直接 import `DictionaryKey` 构造映射表——字典 key 即组件 API。
- 错误→文案机制 4 套并存:translateApiError(i18n/errors.ts:12)、use-workspace 的 toMessage(:122-128)、add-question-dialog 的 ImagePrepareError(:48-56)、chat-panel 的 ChatImageError 映射(:165-175)。

### 2.7 重复逻辑清单

- fetch/错误封装 3 份(api.ts 内)+ 1 处裸 fetch。
- 错误横幅 UI(`border-danger/30 bg-danger/10` 模式)12+ 处手写(workspace-shell:118、solution-panel:397/465、revision-history-dialog:136、mobile-capture-dialog:94、add-question-dialog:525/715/835、prompts-settings:188/254、provider-settings-form:664、usage-section:197、mermaid-view:189)。
- 图片压缩预处理 2 套:add-question-dialog.tsx:77-110 `prepareFile` vs lib/chat-images.ts:57-101 `fileToAttachment`(常量各自维护)。
- Blob 下载 anchor 逻辑同文件重复:use-workspace.ts:1025-1036 vs :1041-1049。
- `window.confirm` 7 处。
- localStorage try/catch 空注释块 8+ 处。

### 2.8 一处改动牵多文件(实例)

1. **流式一个 token** → App 重渲染 → 76 字段新对象 → shell 下 6 组件 + 2 处重复挂载全 reconcile。
2. **`selectGroup`**(ui.ts:133-142 一次 set 7 字段)→ 3 个派生 memo(:223/:232/:239)+ 恢复 effect(:259-294)重算 + 三组件全变。
3. **新增后端错误码** → api.ts + error-keys.ts + dictionaries/errors.ts + server 端,共 4 处。
4. **状态孤岛**:`providerSupportsVision` 仅挂载取一次(:158-169),provider-switch-menu.tsx:48 切换后不通知 → solution-panel:271 vision 警告基于过期状态。

---

## 3. 跨包/跨应用边界

### 3.1 packages/shared 构成与导入分布

| 文件 | 行数 | 性质 |
|---|---|---|
| types.ts | 161 | 纯类型 |
| workspace.ts | 53 | 纯类型;含 `ApiErrorBody`(:50-53,**全仓 0 引用,死代码**) |
| ai.ts | 90 | 纯类型(Provider 协议 + ChatStreamEvent + AIErrorCode) |
| settings.ts | 118 | 混合(常量 + 守卫函数 + FrpcState/RemoteAccessView) |
| sse.ts | 82 | 纯运行时(createSseParser/encodeSseEvent,双端真共用 ✓) |
| step-reference.ts | 37 | 纯运行时(双端真共用 ✓) |
| usage.ts | 41 | 混合 |

- 导入分布:server 42 个文件 49 条;web 21 个文件 22 条;desktop 间接。
- shared 既有运行时逻辑,不是纯类型包;index.ts 已按 type/runtime 分层导出。

### 3.2 契约重复与死代码

1. **`FrpcState` 同名同形双定义**:shared/settings.ts:92-98 vs server services/frpc-manager.ts:25-31,靠结构化类型混过检查,server 从不引用 shared 版。
2. **`ApiErrorBody`(shared/workspace.ts:50-53)零引用**:web lib/api.ts:48 手写 `body as { code?: string; message?: string }` 绕开已有契约。
3. **错误码表不在 shared**:`AIErrorCode`(ai.ts:63-72)只有 AI 错误;web error-keys.ts:4-23 硬编码 18 个码;server 的码散落各 route 为裸字符串。
4. **AppInfo/LatestRelease 多处手写**:server app-info.ts:14-18(无类型字面量)、:28-33;web about-section.tsx:9-13、api.ts:191-201。
5. **图片限制常量双端手写**:web chat-images.ts:31/36/38 vs server routes/image-input.ts:6-10,已漂移(见 §4)。
6. **裁剪旋转几何逐字复制**:web crop-geometry.ts vs server mobile/page.ts:595-623 内联脚本(六函数 + SNAP 3° 等),靠注释"必须逐字一致"维持,无测试兜底。
7. **`window.motiveWindow` 桥契约**:preload.cjs 暴露的 API 形状由 web lib/desktop.ts:7-25 手写 interface 对齐,不在 shared。
8. **单边内容占据 shared**:`AiRequestRecordInput`(仅 server 用)、`ChatMessage` 上行协议(web 只消费下行事件)、`ConversationView`(仅 web 用)。

### 3.3 REST 路径与错误码:纯手工对齐

- web api.ts **61 个**路径字符串字面量 vs server **58 个**端点,无任何共享常量;server `/api` 前缀与 router 内相对路径分离。
- 已有不对齐痕迹:server `/exports/groups/:id` 存在而 web 无对应调用。
- 错误码字符串匹配分散:error-keys.ts(18 码)、use-workspace.ts:532(`"CANCELLED"`)、solution-panel.tsx:468(`"INVALID_CONFIG"`)、server 托管的两份 HTML(access/gate-page.ts:66、web/public/bind.html:58 匹配 `"RATE_LIMITED"`)、mobile/page.ts:306(`err.status === 403`,第三种风格)。
- bind.html 与 gate-page.ts 整页重复,各自硬编码 `/api/access/verify` 与 `"RATE_LIMITED"`。

### 3.4 桌面打包协议 6 处手工维持

- **端口多处定义**:3001(config.ts:9 + web/vite.config.ts proxy + desktop/scripts/dev.mjs:24,3-4 处);5173(web package.json dev 脚本 + main.mjs:22 + desktop dev.mjs:23,3 处);39217(main.mjs:29 + frpc-manager.ts:129 + desktop.ts:25 注释,3 处)。
- **6 个 MOTIVE_* 环境变量**散布 5 个源文件(main.mjs、server-entry.mjs、desktop.ts、config.ts、desktop dev.mjs)。
- **resources 布局契约 5 处维持**:electron-builder.yml extraResources、main.mjs:120-128、check-dist-inputs.mjs、build-server.mjs、desktop.ts:304-306。
- **进程消息协议裸字符串**:`ready{port,host}`/`error`/`shutdown` 散布 main.mjs:165-186 与 server-entry.mjs:18-35;健康指纹 `service === "motive-studio"`(main.mjs:224 ↔ health.ts:12)。
- **localStorage 键与预绘逻辑 3 处**手工同步(index.html 内联脚本、preferences/theme store、ui.ts)。
- **`motive.db` 文件名硬编码 17 个文件**(config、desktop + 15 个测试)。

### 3.5 端形态模块:flag-by-absence

无显式 platform flag,靠可选参数缺省表达(每链穿透 3 层):`MobileRuntime`(desktop.ts:345-349 → CreateAppOptions → mobile.ts:101)与 `FrpcManager`(desktop.ts:302-309 → CreateAppOptions → settings.ts:29)。`MobileRuntime` 接口文件是唯一解耦点(注释明言"路由层只依赖此接口,不感知 Electron")✓。请求级"桌面性"靠每请求 `isLocalRequest`(loopback.ts:19-21)判 5 处。

### 3.6 文档 vs 现状

- 无 CLAUDE.md/AGENTS.md;架构描述仅 README.md 与 docs/desktop-report.md。
- **README.md:103 声明 shared 包含 "API contracts" —— 违反现状**(路径与错误码全集不在 shared)。
- README:109-127 的 "routes → services → repositories" 分层图与实际一致(严格说 services 层缺失,route 直连 repository)。
- `.agent/prompts/*.md` 标注"来源:PRODUCT_SPEC.md §7.3",但根目录不存在 PRODUCT_SPEC.md(断链)。

---

## 4. 实锤漂移清单(优先修复)

| # | 漂移 | 位置 | 现状 |
|---|------|------|------|
| 1 | 版本号 | routes/health.ts:7 `"0.4.0"` vs config.ts 0.5.1 | `/api/health` 与 `/api/app/info` 返回不同版本 |
| 2 | 图片格式白名单 | web chat-images.ts:39 收 gif vs server image-input.ts 不收 | 靠 web 端转码掩盖,常量已双头维护 |
| 3 | 死契约 | shared ApiErrorBody 0 引用 | web 手写 inline 类型 |
| 4 | 双定义 | FrpcState ×2(AppInfo/LatestRelease ×4) | 靠结构类型混过编译 |

---

## 5. 耦合治理较好的部分(正面样例,拆分时参照)

1. `shared/sse.ts`、`step-reference.ts`、settings 守卫函数 —— 双端真共用。
2. `MobileRuntime` 接口隔离 Electron 感知(mobile-runtime.ts)。
3. credentials 抽象:接口 `CredentialStore`(credential-store.ts:9-16)+ 平台工厂(index.ts:27-44),ProviderSettingsStore 只依赖接口。
4. 18 个 route 全部为工厂函数 + 构造注入,无 route 互调。
5. 测试无 import 级单例负担,`CreateAppOptions` 天然隔离。
6. preload 最小化 + web 侧优雅降级(lib/desktop.ts)。

---

## 6. 三期改造路线图(已确认,2026-11-29 三期全部执行完毕)

> 执行状态:Phase 1 → `2382aa4`、Phase 2 → `8b29d67`、Phase 3 → `041f312`。
> Phase 3 的 optional 项(fetch 封装归一、错误文案机制归一、偏好持久化收敛、dev 端口单源)未执行,留作后续。

### Phase 1 — 低风险修复(契约集中 + 实锤 bug)

1. health 版本漂移:`health.ts:7` 改用 config `APP_VERSION`。
2. 错误码契约入 shared:`ApiErrorCode` 联合类型;server `HttpError.code` 收编;web error-keys 从 shared 导入并类型约束齐全性;api.ts 用 shared `ApiErrorBody`。
3. 图片限制常量入 shared:`MAX_CHAT_IMAGES`/`MAX_IMAGE_BYTES`/`SUPPORTED_MEDIA_TYPES` 双端共用(行为不变)。
4. AppInfo/LatestRelease 入 shared。
5. OpenAIProvider 工厂收敛:`resolveChatProvider(settingsStore, overrides?)` 替换 6 处 `new`;顺带提取"生成→双路记账"样板 helper。
6. FrpcState 去重:frpc-manager 改 import shared。

### Phase 2 — 拆两个 god file

- **2.1 server**:`workspace-repository.ts` → 领域子仓库(groups/questions/steps+revisions/conversation/explanations/annotations/assets/export/workspace-snapshot),`WorkspaceRepository` 保留为组合门面,17 文件 import 面不变。
- **2.2 web**:`use-workspace.ts` → 域 Hook(use-workspace-data/chat-stream/solution-generation/revisions/image-import-dialog/mobile-link)+ `WorkspaceProvider` 双 Context(Data 高频 / Actions 稳定);对外保持 `WorkspaceApi` 形状,9 组件零改动;`streamingByStep` 下沉局部订阅,流式 token 不再整树 reconcile。

### Phase 3 — 收尾

1. `createApp` 返回 `{ app, deps }` 类型化,弃 `as` 强转,desktop 二次挂载改显式 deps;app.locals 过渡保留,测试迁移。
2. api.ts 按域拆模块,`api.ts` 变 re-export 入口。
3. `ErrorBanner` 统一组件替换 12+ 处手写横幅。
4. (optional)fetch 封装归一;错误→文案机制归一;偏好持久化收敛;dev 端口单源。

### 验收门

- 每期:`npm run typecheck` + `npm run test` 全绿再进下一期。
- P1 后:`GET /api/health` 版本=0.5.1。
- P2 后:`npm run dev` 流式聊天不触发侧栏/方案面板重渲;切分组、批注、备份冒烟。
- P3 后:desktop.test.ts(18 例)通过。
