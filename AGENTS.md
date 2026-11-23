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
- 下一步：**阶段 9 · M5**（试运行 UI 收尾 + FlowGram 画布对接真后端 + 发布/引用）；M4 已验收（见下）。
  `chat` 包单测仍未补；阶段 8 余账：`scoring_test.go` 未补、`m5e2e` 脚本待写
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
  余账：SSE 事件体 `node_id` 现填 `node_execution.id`（应为 `node.NodeID`，前端不读 data 暂不影响）。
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
