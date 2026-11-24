# AGENTS.md — AI 协作入口

> 给 AI Agent 的入口说明。人类读者请看 `PROJECT_OVERVIEW.md`。

## 按顺序读这三份

| # | 文件 | 作用 |
| --- | --- | --- |
| 1 | `PROJECT_OVERVIEW.md` | 项目是什么 · 四层架构 · IDL→代码生成流程 · DDL 全局约定 · 接口总表 |
| 2 | `ROADMAP.md` | 14 个阶段（0~13）的划分、依赖与进度（**阶段状态的唯一事实来源**，2026-10-30 升级 v2） |
| 3 | **`PROJECT_OVERVIEW.md` §5 / §6 · `ROADMAP.md` §5（阶段 8）** | 表清单与进度；原阶段 6 交接文档 `docs/knowledge/PLAN.md` 已从工作区删除，要点已并入 §5 |

## 当前状态（2026-11-19）

- 阶段 0~8 **全部完成**；**阶段 8（评测体系）M1~M5 已验收**（M3 `probe/e8e2e` 20 OK / 0 FAIL / 0 SKIP；
  M4 对比接口真实数据对账；M5 检索层评测 2026-11-10 用真实语料对账，hit@5 / MRR@k / recall@k / nDCG@k 与手算一致）
- **阶段 9（统一图引擎）M0 已落地**（2026-11-12）：`runReActLoop` → `application/chat/orchestrator`
  （`react` / `passthrough` / `plan-execute` 三策略 + `Sink` / `Tracer` 接口 + `Registry`），
  `chat.go` 882 → 588 行、编排层 535 行；真实链路 run 119 对账通过（SSE 事件顺序 / usage 220·167 与 llm span 一致 /
  trace_span 2 条 / message 2 条）。余账：`chat` 包单测未补、工具路径无真实 plugin 未跑通、评测套件前后对账未做
- **阶段 9 M1a 已验收**（2026-11-13）：工作流五表三态 + `commit_id` 快照（乐观锁）+ 引用关系 + 领域四层 +
  `application/workflow` + 8 handler；`probe/w1e2e` **16 OK / 0 FAIL / 0 SKIP**（save×2 乐观锁推进 /
  过期冲突拒绝 / publish 两路径快照对账 / 空画布拦截 / 引用删除拦截 / 级联删除）。
  IDL 已入 `api.thrift` 聚合并对齐全仓响应壳与 required/optional 约定。
  余账：`service_impl.go:210` 返回值笔误（分支不可达）、`SaveDraft` 出边重算留 M3
- 引擎路线 **C（混合）**：M0 先抽接口 → M1 建表/快照（与引擎无关）→ M2 前用 eino compose 冒烟验证再定底层；
  模型多 provider 接入（eino-ext ark 等）**暂缓**，单独小阶段由用户自己接
- **路线图 v2**：定位「**可版本化、可观测、可评测的 Agent 架构平台**」；v1 的 7~11 重排为 7~13，
  新增可观测性（7）/ 评测（8）/ 架构即快照（10），NL2SQL 降级为 13 内按需项（映射见 ROADMAP §1）
- 知识库核心链路：解析（builtin / **MinerU**）→ 切片 → BGE-M3 dense+sparse 写 Milvus ∥ BM25 写 ES →
  三路 RRF → **rerank 精排（阈值 0.3）** → 注入对话（**0 条命中就不注入、不落卡片、不推事件**）
- 评测链路（M1~M4 已通）：数据集（绑定 agent）→ 用例（输入 + 期望 + 判分器 jsonb）→
  **run 绑定不可变 version**（判分器 + 期望双快照进 `RunConfig`）→ 串行跑 case（chat 走 `version_id`
  分支、强制非草稿）→ **评分**（keyword / regex / json_schema / llm_judge；均分聚合、一票否决）→
  `eval_result` 落分数 / 依据 / 回答 / `chat_run_id` / 成本 → 报告轮询与取消；
  评分引擎在 `domain/eval/service/scoring.go`，judge 客户端经 `Components.Judge` 注入
- 评测对比（M4，2026-11-09 已验收）：`GET /api/eval/run/compare` —— 两 run 按 `case_id` join，
  六分类（双过 / 转好 / 转坏 / 双未过 / 仅基线 / 仅对比，error 计入未过）+ Δ 成本 / 耗时，
  Δ 一律 `target − base`；前端 `RunPanel` 勾选两个 run（**仅终态可勾**）→ `CompareDrawer`
  （指标带 + diff 表 + 筛选 + 两侧 trace span 下钻）
- 评测纪律：`Finish` / `Fail` / `StepProgress` 均带 `status IN (pending,running)` 守卫
  （否则会把 `cancelled` 覆盖成 `completed`，M2 实测踩到）；启动时 `MarkInterruptedRuns`
  把遗留 `pending/running` 标 failed；M2 不评分（`score=0` + 明确的 pending 说明，不写满分的假象）
- 已就绪中间件（**14 个服务**：12 常驻 + 2 一次性 init）：postgres / redis / MinIO / NSQ×3 / etcd · Milvus 3.0.2 · Attu ·
  embedding 服务(8090，dense + sparse + **rerank**) · Elasticsearch 8.18 + IK · **MinerU 2.7.6(8080)**
- 环境：`.wslconfig` 已生效（MemTotal ≈ 25.2GB）；解析大 PDF 时 MinerU 占 ~3GB、把 CPU 打满，
  rerank 可能撞超时并降级 RRF（超时已是环境变量 `MINICOZE_RERANK_TIMEOUT_SEC`，`docker/.env` 现设 20s）
- 阶段 7 收口：成本面板（按天 / 按智能体 / 按模型）+ `trace_span` 时间线 + 模型定价
  `{input, output, cache_read}`（同步自 `models.json` 的 `cost`）；验收脚本 `probe/m7e2e` = 14 OK / 0 FAIL / 1 SKIP
- 知识库详情页 3 个 Tab：`[文档] [切片] [召回测试]`；召回测试支持 4 路切换
  （RRF / BM25 / dense / **rerank 精排**）、SCORE 比分条、重叠分段条、最多 3 条并排对比
- 下一步（2026-11-24 收尾）：`executeOnce` 判断已修并复跑（工具 **14 OK** / 流式 **17 OK** / 闸门 **3 OK**）
  → **workflow 执行接入 chat 轨迹 ✅ 纯前端、零后端改动**：tool span 的 `meta.execution_id`
  → 轨迹「执行片段」展开 tool span 出现「查看工作流执行 #id」→ 抽屉复用 `execution/detail` +
  `execution/spans` 展示节点时间线 / 子 span / 用量 / 输出（新增 `WorkflowExecutionDrawer.tsx`）
  → **变量节点 ✅**（详见下方「变量节点」段）→ 剩 **D：版本回滚**（纯前端：`historyMutation → listVersions`
  已有列表 UI，缺「回滚到某 commit」；后端 `SnapshotRepo.GetByCommitID` + `SaveDraft(base_commit_id)` 够用）。
  **发布闸门 ✅**（`PublishWorkflow` 里 `ParseCanvas` + `Compile`，坏画布 publish 返回 `1100000003`）；
  前端分叉校验与 `canvas.go` 已对齐（`validateGraph` + 发布/试运行两个入口）。
  **下钻两条入口都已接**（2026-11-24 晚）：①落库路径 = tool span `meta.execution_id`（执行片段里点开）；
  ②台账路径 = `tool_response.ext.execution_id`（补丁 1，检查器「关联执行」直接点）；
  ③流式路径 = SSE `tool.result` 的 `ref_id`（补丁 2，进行中那一轮也能点）——**三条全通**
  （`sseSink.ToolResult` 已下发 `payload["ref_id"]`，实测 `tool.result` 里能搜到 `ref_id`）。
- **评测绑定 workflow ✅（2026-11-24，M5 最后一条验收项）**：`eval_dataset` 加 `target_type`(1 agent /
  2 workflow) + `workflow_id`，`eval_run` 同名字段落快照（workflow 模式下 `version_id` = **commit_id**、
  `version` = `vN`），`eval_result` 加 `workflow_execution_id`；`runOneCase` 按 target 分叉 →
  `RunWorkflowSync(kind=Eval)`，case 的 `input` 约定为 **JSON 对象**（= start 节点入参），被 judge 吃的
  answer 是**工作流输出的整段 JSON 文本**。实测 **18 OK / 0 FAIL**（建库 → 2 case → run → 分数
  `0/100` → `kind=3` 且 commit 与 `workflow_version` 一致 → 详情接口下发 execution id → 未发布工作流
  建 run 被拒 → 工作流数据集在 agent 维度的列表里也可见）；agent 老路径回归：run 完成、`score=100`、
  `chat_run_id` 有值。
  踩过的坑（都已修）：`CreateDataset` 里残留的 `agent_id > 0` 早检查挡住 workflow 库、
  `CreateEvalDataset` 没透传 target/workflow、`dao.List` 按 agent 过滤看不到 workflow 数据集、
  `CreateEvalRun` 的 agent 分支 `return nil, err`（应为 `runErr`）。
- **M5 校验分层（2026-11-24 定案 + 前端落地）**：①节点面板只管本节点字段；②画布关卡（`validateGraph`）
  管拓扑（1 start / ≥1 end / 不可分叉 / 无环）+ 跨节点变量引用；③**保存宽松**（只校验 JSON 可解析，
  草稿允许半成品）、**发布/试运行严格**。④试运行入口不再只弹第一条 —— `test-run.tsx` 把
  `validateGraph` 的完整清单列在左栏，每条可「定位」到画布节点。
  `chat` 包单测仍未补；阶段 8 余账：`scoring_test.go` 未补、`m5e2e` 脚本待写
  （workflow 执行器单测已恢复：`eino_test.go` 25 用例）
- **阶段 9 M4.5 回归 ✅（2026-11-24 修复后复跑）**：流式 **17 OK**（补丁「Stream 失败/空流回退
  `Generate`」未改变流式首选路径）。workflow 当工具 **12 OK + 新增 2 条严格断言**（早期断言太松：
  用户消息里就带 `hello-from-chat`，导致工具返回错误文案也能"通过"，已改成直接查 assistant 末条消息）。
- **阶段 9 M2 已验收**（2026-11-16）：DAG 执行器落在 `domain/workflow/executor`（`ParseCanvas` 编译校验层
  + eino compose 内核 + `builtin` 节点 start/end/echo/condition + `NodeSink`→`Recorder` 渐进落库），
  M1b 两张执行表随 M2 定形入库；IDL 加 `POST /api/workflow/run` + `GET /api/workflow/execution/detail`。
  实测 `probe/w2e2e` **11 OK / 0 FAIL / 0 SKIP**（条件分支两路 + skipped 对账 + seq 时间线 + 环/未知类型/
  缺 else 负向 + 按 commit 执行不可变快照）。前端对接 ⬜（画布契约转换 + 试运行 UI，见下）
- ⚠️ `probe/` 目录**不在当前工作区**（仓库只有 `backend/` `docker/` `frontend/` `idl/`），因此
  `probe/*e2e` 的历史结论（`e8e2e` 20 OK / `w1e2e` 16 OK / `m7e2e` 14 OK / `w2e2e` 11 OK）**无法直接复跑**；
  阶段 9 目前可复跑的验证是本会话的端到端脚本（create → save → run → execution/detail → DB 对账）
- **M2 收尾（2026-11-17，真实链路复测）**：execution 10 对账通过 —— `node_execution` 4 行 /
  seq 0·1·2·3 / `kb` = skipped(3) / `/run`·`/detail`·DB 三者逐字段一致 / `commit_id` 反查快照可复现画布。
  修掉一个**静默数据丢失**：生成的 model 带 `default:1` 而 running=0，gorm 的 `Create` 会用 default
  **替换**零值 → 行一创建就是 success，`Finish` 的 `WHERE status=0` 命中 0 行、`finished_at`/`output`
  全丢且不报错（响应读内存值看起来正常）。修法 = DDL 两个 status 列不给 default + 重新生成 model +
  `Finish` 检查 `RowsAffected == 0` 即报错。同类坑第二次（前一次 `eval_result.hit_rank/ndcg`）。
  余账：`eino_test.go` 未补、节点 `input/output` 存整个 state（M3 定节点级 IO 时收窄）、
  遗留 running 无启动补偿扫描
- **冗余审计 + 一次减法（2026-11-17）**：按审计清掉 108 行（`ReferenceRepository` 整套、`MetaRepository.UpdateInfo`、
  `ConditionConfig`、`Edge.Condition`、4 个未用枚举/errno、重复常量）；`entity.Canvas` 改为 `entity.JSONObject`
  的别名、`executor.Canvas` 改名 `executor.Graph`、`entity.NodeExecution.NodeType` 改 `string` 以消除
  entity → executor 反向依赖。验证：build/vet/gofmt 全绿 + execution 11 对账通过。
  引擎收敛点已声明：两套引擎并行到**阶段 10 M1**（agent 节点）才合一（见 ROADMAP 阶段 9）
- **M2 前端对接 ✅（2026-11-18，全链路 10 OK）**：存储格式定案为**混合 schema**——根 = executor Canvas
  （后端根级 ParseCanvas 零改动），节点/边各挂 `editor` 字段无损保真 FlowGram 原样（text↔echo 映射，
  14 种节点全保留）；旧包络/旧原生根两种历史格式兼容读取。`service/workflow.ts`（toCanvasDoc 系 + run/
  execution/detail + 0-3 状态常量）、`test-run.tsx`（快照→自动保存→同步运行→节点时间线）、
  `stores/run-status.ts` + `base-node.tsx`（试运行结果画布高亮）、mock handlers。
  状态语义统一 **0 起始**（0 running/1 success/2 failed/3 cancelled|skipped，与 DDL 无 default 方案配套），
  IDL 注释/前端常量/探针断言三处对齐。注意：这组状态值是全仓唯一 0 起始的状态枚举（历史原因，勿仿效）
- **阶段 9 M3 ✅（2026-11-18 第一批 / 2026-11-19 第二批）**——节点类型两批共 5 个真实现：
  `llm`（Generate + usage）/ `knowledge`（复用 `RetrieveForChat`）/ `plugin`（`ToolInvoker`）/
  `code`（goja JS，`main(inputs)`，无 `require`/`fetch`/`process`，`vm.Interrupt` 超时）/
  `http`（模板 url/body/header、256KB 截断、非 2xx 失败）。配置解析与执行期校验共用 `node_config.go`，
  （画布形状 / 输出名表 / 模板规则 / 错误码 / 落库形状）见 `domain/workflow/executor` 的代码注释与
  `internal/dal/recorder.go`。
  实测：第一批 28 OK、第二批 23 OK（都是本机端到端脚本，含 http→code 链路、502 负向、code 语法错、
  llm `cost = 36` micro-USD = 43·50 token × deepseek-flash 定价手算）；单测 `eino_test.go` 23 个用例全绿
  （A2 加了三返回值签名 + 4 条 input 上报断言）。
  **本轮修掉 3 个 bug**：①`start` 节点必填判断写反（传了值也报 missing required input）；
  ②`node_execution` 的 `cost` 从未落库（`Upsert` 的 `DoUpdates` 漏列，`prompt_tokens` 早前同坑）；
  ③IDL 里 node/execution status 的注释写成 1 起始（实际 0 起始，已改）。
  ⚠️ 加 goja 把 `backend/go.mod` 的 go 指令从 1.25.8 抬到 **1.26.0**（goja 自身要求）。
- **阶段 9 M4 ✅（2026-11-23）**——节点级 trace + 执行异步化。`trace_span` 加 `execution_id`
  （与 `run_id` 互斥，chat 的 `ListByRun` 不受影响），一个画布节点一条 `node` span，skipped 无 span；
  写侧 `executor.SpanTracer`、读侧 `repository.NodeSpanReader` + `entity.SpanView`，跨域用
  `application/workflow/span.go` 的 `nodeSpanAdapter` 桥接（domain 不 import conversation）；
  接口 `GET /api/workflow/execution/spans`。`RunWorkflow` 改异步（立即返回 running + goroutine +
  recover + 启动 `MarkInterrupted` 补偿）。前端 `pollExecution` 轮询 + 节点耗时条 + tokens/cost。
  实测 21 OK / 0 FAIL（本机端到端）+ 补偿手验。修的 bug：`trace_span.meta` 是 jsonb，插入空串被 PG 拒
  （`22P02`）导致 span 全丢（只进日志），改成插 `"{}"`。
  **收尾补齐**：B1 取消执行、D2 skipped 落 config、A2 LLM 子 span（`parent_span_id`）、A1 SSE
  `GET /execution/stream`（前端 EventSource + 1.5s 轮询兜底）。实测取消 16 OK、A1/A2 17 OK。
  余账（2026-11-24 已清）：SSE 事件体 `node_id` 已改填 `node.NodeID`（画布节点 id，如 `end`）。
- **阶段 9 M4.5 ✅ LLM 节点流式输出（2026-11-24）**——`Model.Stream` 替代 `Generate`，增量经
  `executor.DeltaEmitter`（ctx 注入）→ `NodeSink.NodeDelta` → `Recorder` → 进程内 `executionHub`
  → `StreamExecution` 推 `workflow.node.delta`（`{node_id, seq, delta}`）。状态仍走 DB 轮询
  （200ms，增量密集时限速查库，避免逐 token 打库），**增量不落库**（刷新后只看到最终 answer）。
  usage 在 eino-ext openai 的末尾「空内容 chunk」上（源码 `StreamOptions{IncludeUsage:true}`，
  928~931 行把 usage-only chunk 存到 lastEmptyMsg，EOF 才发），所以要逐 chunk 取、取最后一次非空。
  实测 **17 OK / 0 FAIL**：182~187 条 delta、拼接**精确等于**落库 answer、prompt/completion tokens
  与 cost 均 >0、3 条 node span + llm 子 span 带 token。前端 `test-run.tsx` 打字机；节点到终态即清增量。
  未做：`Stream` 报错时**不回退** `Generate`（provider 不支持流式就整节点失败），要兜底就改
  `chatModelGenerate` 的 `if err != nil` 分支。
- **workflow 作为 chat 工具 ✅（2026-11-24，超前于 M5）**——`single_agent_draft.workflow` = `["<id>"]`；
  `loadWorkflowBindings` 取**已发布版本**快照 → `toolcall.NewWorkflowBinding`（入参由 start 节点的
  `StartInputSpecs` 生成）→ `RunWorkflowSync`（同步执行、`kind=formal`）。实测 **12 OK**：
  绑定 → 对话 → 模型调用工具 → formal execution 成功 → 工具输出回流进回答。
  缺口：`PublishWorkflow` **不校验画布能否编译**（save 只校验 JSON），坏画布能发布出去，chat 侧
  `ParseCanvas` 失败只打 warn 就静默丢掉该工具（实测：`start` 两条出边的画布 publish 仍返回 code 0）。
- **变量节点 ✅（2026-11-25，阶段 9 C）**——`variable-assign` / `variable-agg` 两个真实现：
  `node_variable.go`（`assignments[{name,value}]` / `groups[{key,values[]}]`，名字必须是标识符且不能叫
  `warnings`——那是降级提示的保留 key；只产字符串、不写会话变量，写会话变量留阶段 12）；
  `vars.go` 的 `Outputs()` 对两类型**动态取名字**（下游 `{{a1.greeting}}` 的编译期校验依赖它）；
  `validateNodeConfigs` 对两个值字段跑 `ValidateTemplate`。前端：`service/workflow.ts` 加
  `assignItemsOf/aggGroupsOf/outputsOfNode/validateGraph` 四处分叉，面板两个编辑器
  （`AssignmentsEditor` / `AggGroupsEditor`，名字非法/重复/空候选实时标红）、画布卡片摘要同步改新字段。
  实测 **19 OK / 0 FAIL**（`start→assign→agg→end`：模板解析 `hello why`、未传可选入参→空串 + warnings、
  agg 跳过空候选取到 `hello why`、4 行 node_execution / seq 0-3 / 4 条 node span / detail 4 节点；
  5 条负向都是 `1100000013`：未知输出名 / 名字非法 / 名字重复 / `warnings` 保留名 / 空候选列表）。
  单测 `eino_test.go`  **29 个用例全绿**（含 4 个变量节点用例，名字冲突 / 空列表 / 动态 Outputs）。
  踩坑：`NodeType.validate()` 漏加新类型 → 编译期 `1100000012 Unknown workflow node type`。
- **变量节点前端 UI 实测（2026-11-25，Chrome CDP 真浏览器 39 OK / 0 FAIL）**——headless Chrome 加
  `Runtime.evaluate` 驱动（独立 `--user-data-dir`、`Network.setCookie` 注入 session_key → `localhost:5173`）：
  ①画布 4 节点渲染，两类节点的 `data-node-type` 从**纯 executor config** 还原；
  ②卡片摘要 chips（`greeting`×2 / `1bad` / `picked · 2 个候选`）与末条赋值预览；
  ③双击开面板：3 行赋值、名字与模板预填、`1bad` 非法与重复实时标红、改名后错误消失；
  ④聚合面板 2 组、候选 `{{a1.greeting}}` / 空 / `{{a1.fallback}}`、重复 key 标红；
  ⑤**点「保存到节点」后回读草稿：3 条赋值一条不丢、改名落库、值保留、`editor.data.assignments` 同步**；
  ⑥点「预览」→ 填 start 必填 `q` → 点「运行」→ **检查清单正好 3 条**（1bad 不合法 / picked 重复 /
  `{{a1.fallback}}` 不在上游）→ 点「定位」画布节点高亮。
  本轮 UI 实测抓出并修掉 3 个前端 bug：①画布卡片摘要 `VariableAssignSummary/VariableAggSummary`
  还读旧字段（`variable/value`、`strategy/sources`），新建节点永远显示「未填写变量名」；
  ②`editorNodeFromExecutor` 缺两个 case：打开无 `editor` 字段的旧画布时 `data.assignments/groups`
  不还原，一保存就把配置清成 `[]`（**静默数据丢失，同类坑第 3 次**）；③「在画布中定位」只滚动
  不选中 —— `node.selected = true` 不进 FlowGram 的 selection（`useNodeRender().selected` 恒 false），
  且 `test-run.tsx` 的定位只调了 `fitView`；正确通道是 `document.selectServices.selectNode()`
  与 `selectNodeAndScrollToView()`。
  顺带发现（后端，未改）：`/api/auth/login` **密码错时返回 500 internal server error**，日志是
  `error: invalid password`（`domain/user/service/user_impl.go:333` 返回裸 error 透传到 500），
  应为 4xx 或业务错误码。对照实测：正确密码（`admin@qq.com` / `12345678`）返回 200 + Set-Cookie。
- **分叉限制（架构级替代 fan-in 拒绝）**：`canvas.go` 的 `validate()` 拒绝**非 condition 节点
  out-degree > 1**（`1100000003`）；condition 的 else 目标是唯一汇合点，于是真正的 fan-in 钻石图
  在编译期不可表达，绕开 eino「values merge map duplicated key」的运行时崩（该崩溃曾实测 5/5 复现）。
- 单测：`eino_test.go` **29 个用例全绿**（assistant 维护的例外文件；流式那次提交把整份 552 行删了，
  2026-11-24 从 `d89965b` 恢复并对齐新 API，新增「非 condition 分叉被拒」「LLM 走 Stream + 增量拼接
  + usage/cost」两条；2026-11-25 加 4 条变量节点用例；`cycleCanvas` 夹具因 out-degree 校验改了形状）。
- 分工（本轮同样适用）：**后端 `backend/` 由用户自己写**，assistant 负责审查 + 实测 +
  给补丁；`docker/`、`frontend/`、`docs/`、`ROADMAP.md`、`AGENTS.md` 由 assistant 维护

## 硬边界（不要违反）

1. **后端代码由用户自己写** —— 没有用户明确的"写进去"指令，**不要动 `backend/` 下的文件**
2. 前端（`frontend/`）在用户授权后可以修改
3. **设计文档先贴在对话里当草案**，用户确认后才落成文件
4. **不要 `git commit`**
5. 改代码前先分析；不确定先确认；组件库有现成的不重造轮子；操作逻辑不要太复杂

## 两条最容易踩的环境坑

- 后端必须 `cd backend` 目录启动（`main.go` 从 `../docker/.env` 读配置）
- **Windows PowerShell 默认 GBK**：读写中文文件请用编辑器工具，不要用 PowerShell 重定向
  （否则出现中文乱码，且 `Get-Content` 的行数统计会失真 —— 例如 926 行的文件报成 774 行）
