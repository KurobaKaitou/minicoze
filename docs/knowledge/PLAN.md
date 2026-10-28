# 阶段 6 · 知识库（RAG）实施计划

> **交接级文档**：自包含，接手时**不需要**读任何开发对话历史。
> 创建 2026-09-29 · 状态：**计划已定稿，代码尚未开始**
>
> 上游依据：`ROADMAP.md`（阶段划分的唯一事实来源）、`PROJECT_OVERVIEW.md`（架构与分层约定）、
> coze-studio 源码（参考实现，位于 `E:\dev\coze-studio`）。
> 本阶段的核心原则是 **保真对齐 coze-studio 架构**——因为项目目的就是学习它，
> 所以**不为了"最小化"而砍功能**（这与阶段 5 插件的"做减法"取向相反，是有意的）。

---

## 0. 30 秒接手

| 问题 | 答案 |
| --- | --- |
| 这是什么项目 | 手写学习版 **coze-studio**：Go 1.25 / Hertz / GORM / PostgreSQL 18 + React 18 / Ant Design 6。DDD 分层 + Thrift IDL 驱动代码生成 |
| 现在在哪 | **阶段 0~6 全部完成**。阶段 6（知识库）含 M1~M5 + RAG 接入对话 + 切片管理 + Rerank 精排 + 预切片审阅 + MinerU，全部端到端验收。下一步是 **阶段 7（Agent Database）** |
| 下一步做什么 | 阶段 7 见 `ROADMAP.md`；阶段 6 的打磨项见 §7.4 与 §8 |
| 谁写什么 | **后端由用户自己写**；assistant 负责审查 / 实测 / 给方案，前端可由 assistant 写。详见 §1 |
| 代码现状 | 知识域已落地：`backend/domain/knowledge`、`backend/application/knowledge`、`backend/infra/{storage,eventbus,embedding,rerank,es,milvus,document}`、`idl/knowledge`。中间件从 8 个变 9 个（新增 MinerU） |
| 本地服务 | 前端 vite `:5173`（`/api`→`127.0.0.1:8888`）、后端 `:8888`、PG + Redis（docker）已运行 |
| 数据库现状 | `docker/init/` 已有 `01`~`07`，故本阶段 DDL 编号从 **`08-knowledge.sql`** 开始 |

### 文档地图

| 文件 | 作用 |
| --- | --- |
| `ROADMAP.md` | 11 个阶段的总览、依赖关系、全局设计模式（阶段 6 = 知识库） |
| `PROJECT_OVERVIEW.md` | 后端分层约定、IDL→代码生成流程、HTTP 接口总表、DDL 全局约定、前端架构 |
| **`docs/knowledge/PLAN.md`** | **本文档**：阶段 6 的完整设计、契约、里程碑拆解 |

---

## 1. 协作硬边界（先读，别踩）

1. **后端代码由用户自己写。** assistant 的职责是：审查代码、实测验证、给出方案与模板。
   **没有用户明确的"写进去"指令，不要动仓库里的后端文件。**（历史上曾因擅自写 `dal/plugin.go` 被要求全部还原）
2. **前端是 assistant 的常规工作区**，但也要用户授权后才动。
3. **设计文档先贴在对话里当草案**，用户确认后才落成文件。
4. **不要 `git commit`** —— 等用户确认。
5. 改代码前先分析；不确定先确认；组件库有现成的不重造轮子；操作逻辑不要太复杂。

---

## 2. 已锁定的架构决策（不要重新讨论）

这些决策已经过用户逐条确认。**接手时直接执行，不要重新论证。**

### 2.1 总体取向

| # | 决策 |
| --- | --- |
| D1 | **保真优先**：目标是学习 coze-studio 架构，不为了最小化而砍功能（推翻早期"做减法"建议） |
| D2 | **4 张表 1:1 保留**，含 `knowledge_document_review`（早期建议砍掉，已作废） |
| D3 | 对象存储 / MQ / 多路召回**都要**，不砍 |

### 2.2 中间件（9 个，全部已落地）

| 中间件 | 角色 | 现状 |
| --- | --- | --- |
| PostgreSQL 18 | **唯一正本（source of truth）** | ✅ 已有 |
| Redis 8 | 易失缓存（进度条、解析结果短期缓存） | ✅ 已有 |
| MinIO | 文档原件 + 解析产物 + 预切片 JSON + **Milvus 的底层存储**（一实例复用）。⚠️ 官方镜像已消失，改用社区 fork `pgsty/minio` + `pgsty/mc`（见 §8 第 19 条） | ✅ M1 |
| Milvus + etcd | 向量索引副本（etcd 是 Milvus 自身依赖，不是我们的组件）。**服务端 3.0.2**（比 coze 的 2.5.10 新） | ✅ M3 |
| Elasticsearch + IK | 全文索引副本（BM25）。8.18.0 + IK 8.18.0，自建镜像 `docker/es-ik/` | ✅ M4 |
| NSQ | 事件总线（nsqlookupd + nsqd + nsqadmin 三容器） | ✅ M2 |
| MinerU | PDF / 图片 / DOCX → Markdown（自托管 **2.7.6 CPU**，`docker/mineru/`，宿主 8080） | ✅ M6-B |
| Attu | Milvus 可视化（`zilliz/attu:v3.0.0`，**v3 只支持 Milvus 2.6+/3.x**）。⚠️ Docker 下要设 `ATTU_AUTH_MODE=none`（否则 401）+ `ATTU_SSRF_ALLOWLIST=172.16.0.0/12`（否则探 9091 被 SSRF 拦） | ✅ M3 |
| embedding（自建） | BGE-M3 dense + sparse + **rerank**（`docker/embedding/`，宿主 8090） | ✅ M3 / M5 / M6-A |

> **纪律：Attu 只用于观测，改数据一律走接口。** 否则会出现"正本与副本不一致"，极难排查。
> **纪律：每个里程碑最多引入一个新中间件**，便于定位问题。

### 2.3 数据一致性三原则

| # | 原则 |
| --- | --- |
| D4 | **只有 PG 是正本**，Milvus / ES / MinIO / Redis 全是派生——都能从 PG 重建。出故障时的修复方式是"重建索引"，不是"抢救数据" |
| D5 | **写入顺序 = 正本 → 派生 → 状态**：`写 PG 切片行(拿 id) → 写 Milvus → 写 ES → 最后置 PG.status=1`。反过来做会产生**孤儿向量** |
| D6 | **删除顺序与写入相反**：先置 PG 软删（对外立刻不可见）→ 再异步清副本 → 最后才物理删 |

### 2.4 检索链路

| # | 决策 |
| --- | --- |
| D8 | **三路召回**：`dense`(Milvus, COSINE) + `sparse`(Milvus, IP) + `bm25`(ES, IK)，**在应用层统一 RRF 融合**（不用 Milvus 内置的 `hybrid_search`/`RRFRanker`，因为那会变成两级融合、且看不到各路独立结果） |
| D9 | **embedding = BGE-M3**（569M 参数 / **1024 维** / 同时产出 dense + sparse + colbert）。**部署在 CPU**，把 GPU 显存让给 MinerU；接口用 HTTP + OpenAI 兼容协议，将来换云 API 只改配置 |
| D10 | **rerank 分两阶段**：P0 只做 RRF 融合（零依赖）；**M6** 再接本地 `bge-reranker-base`（cross-encoder 精排） |
| D13 | **多知识库合并 = RRF 融合 + 每库保底 1 条**；库再多就走 Agentic 路由，而不是继续调合并参数 |

> RRF 公式：`score(doc) = Σ 1 / (k + rank_i(doc))`，`k` 默认 60。它**只看排名、不看分数**，
> 这正好解决"余弦相似度 0~1 vs BM25 无上界"的量纲不可比问题。

### 2.5 切片方案（三件套）

| # | 决策 |
| --- | --- |
| D11 | **① Markdown 标题层级为硬边界**（`#`/`##`/`###`）→ **② 递归切**（中文分隔符按从粗到细逐级尝试：空行 → 单换行 → 句号 → 感叹号 → 问号 → 分号 → 逗号 → 空格 → 硬切；M2 实现时落成 Go 代码里的 `[]string` 字面量）→ **③ 父子切片**（小块召回、父块喂 LLM；**实现为同行 `parent_content` 列，不用 `parent_id` 关联行** —— 零 JOIN、无两级状态管理，对齐 LlamaIndex 的 sentence-window）→ **④ Contextual Retrieval**（每块补一句上下文再索引，落 `context_summary` 列） |
| D12 | **索引进 Milvus/ES 的文本 = `context_summary + content`；`slice.content` 列永远存原文**。⚠️ 这条要写进代码注释，否则将来会困惑"为什么向量里有句奇怪的话" |
| D23 | **`ChunkSize` 语义 = token**（不是字符）。⚠️ 必须用 **BGE-M3 的 tokenizer（XLM-R）** 计算，不是 OpenAI 的 tiktoken——两者对中文切分差异很大 |
| D22 | **token 预算取"标准档"**：chunk **400 token** / overlap **15%** / 初筛 top_k **20** / 重排后保留 **5** / 上下文总量 **≤2500 token** / 历史对话 **5 轮** |

> **不要用 SemanticChunker**（语义切分）：块大小不可控、建索引要多跑一遍 embedding、收益不稳定。
> 业界事实标准是「结构感知切分（L1.5）+ 上下文增强（L3）」的组合，这也是上面的方案。

### 2.6 事件契约与运行时

| # | 决策 |
| --- | --- |
| D7 | MQ = **NSQ**（coze compose 默认就是它） |
| D15 | **5 个保真 event type + 1 个新增**：`index_documents` / `index_document` / `index_slice` / `delete_knowledge_data` / `document_review` + **`drop_knowledge`**（新增，见 §4.2） |
| D16 | payload **加显式 json tag（snake_case）** + 加 `Version int`（默认 1）。coze 外层 `Event` 没有 tag，是它的不一致处 |
| D17 | **加补偿扫描**：用 PG 当任务队列（扫 `status IN (0,4) AND updated_at < now()-10min` 重投事件）。这是"PG 是正本"原则的直接红利，补上了"NSQ 没有死信队列"的洞 |
| D18 | **消费端必须维持 6 条不变量（I1~I6）**，见 §4.2.5 |
| D19 | `message.meta_info` 存**引用契约**（含每路原始分数），见 §4.5 |
| D20 | **做召回对比视图**：后端调试接口在 **M3 就加**，UI 放 M5。它同时是**评估模块的输入格式** |
| D25 | `.wslconfig` 已写入 `memory=24GB / swap=8GB`（待 `wsl --shutdown` 生效） |

### 2.7 环境

| # | 决策 |
| --- | --- |
| D24 | **ES = 官方 `8.18.0` 镜像 + IK `8.18.0` 插件**（已实测：`release.infinilabs.com` 上 `8.18.0` 确实存在，版本号不用改）。IK 是社区插件，需自建 Dockerfile |

---

## 3. 环境与中间件配置

### 3.1 硬件与资源分配（已实测）

| 项 | 值 |
| --- | --- |
| 物理内存 | **31.8 GB** |
| WSL2 原始可见内存 | **15.5 GB**（默认只给一半 —— 这就是为什么要写 `.wslconfig`） |
| `.wslconfig` | `C:\Users\Kid\.wslconfig`，`memory=24GB` / `swap=8GB`，**已写入，待生效** |
| 生效方式 | `wsl --shutdown` 后重启 Docker Desktop（⚠️ 会中断所有容器，包括非本项目的 `workbuddy*`） |
| 验证命令 | `docker info --format '{{.MemTotal}}'` → 期望约 `25.7e9` |
| GPU | **RTX 5060 8GB（Blackwell sm_120）** |
| 磁盘 | MinerU 模型 20GB+，WSL vhdx 会膨胀到 50~80GB，需预先规划 |

**显存分配（关键约束）**：MinerU pipeline 后端需 4GB 常驻，BGE-M3 需 ~3GB，reranker ~1GB —— 三者之和超 8GB。
→ **决策：embedding 与 reranker 都走 CPU，MinerU 独占 GPU。**（索引是异步任务，CPU 慢点无感）

**托管内存分配建议**（在 24GB 容器内存内）：

| 组件 | 内存 | 配置要点 |
| --- | --- | --- |
| Elasticsearch | 4 GB | **必须显式 `ES_JAVA_OPTS=-Xms2g -Xmx2g`** + `mem_limit: 4g`，否则它按"可见内存一半"要，能吃 12GB |
| Milvus (standalone) | 2~3 GB | |
| etcd / MinIO | 各 0.5 GB | |
| MinerU (pipeline) | 6~10 GB | 峰值在解析那一刻 |
| PG / Redis | 各 0.5~1 GB | Redis 加 `maxmemory 256mb --maxmemory-policy allkeys-lru` |
| NSQ ×3 / 后端 / 前端 / Attu | ~2 GB | |

### 3.2 必须先做的环境准备

```powershell
# ① 让 .wslconfig 生效（会重启所有容器，注意时机）
wsl --shutdown
# 之后重启 Docker Desktop，验证：
docker info --format '{{.MemTotal}}'      # 期望 ~25.7e9

# ② WSL2 必须调 map count，否则 ES 起不来（Docker Desktop 新版通常已设好）
wsl -d docker-desktop sysctl -w vm.max_map_count=262144
```

### 3.3 PyTorch 与 sm_120（Blackwell）坑

RTX 5060 是 sm_120，**PyTorch 必须 ≥ 2.7 且为 cu128 编译版**，否则报
`no kernel image is available for execution on the device`：

```powershell
pip install torch --index-url https://download.pytorch.org/whl/cu128
python -c "import torch;print(torch.__version__, torch.cuda.get_device_capability(0))"   # 期望 (12, 0)
```

> MinerU 新镜像 base = vllm 0.11.2 + torch 2.9，那边没问题；**坑在自己跑的 Python embedding 服务上**。

---

## 4. 领域设计

### 4.1 表结构（`docker/init/08-knowledge.sql`）

4 张表 1:1 对齐 coze 的 `knowledge` / `knowledge_document` / `knowledge_document_review` / `knowledge_document_slice`，
**逐条偏差如下**（每个偏差都要写进 SQL 注释）：

| 偏差 | 说明 |
| --- | --- |
| **砍掉 `app_id`** | minicoze 没有 app 域（阶段 9 才有），该列恒空 |
| **保留 `status`** | coze 三套状态枚举不一致（DB `0/1/2`、跨域模型 `0/1/9`、thrift 另一套）→ **minicoze 只留一套** |
| **保留 `format_type` 取值空间** | `0=Text / 1=Table / 2=Image / 3=Database`（**4 个值**，已核实）。M1~M5 只实现 `0`，**列与取值空间全保留**；`1=Table` 与阶段 7（NL2SQL）合并，`2=Image` 放 M6，`3=Database` 暂不实现 |
| **`source_type` 新增 `3 = URL`** | coze 只有本地上传 / 自定义内容等；我们要支持"从 URL 抓取" |
| **新增 `parse_engine` 列** | 记录用了哪个解析器（`builtin` / `mineru`），便于排查与重放 |
| **向量不在 PG** | coze 用 Milvus，我们也一样（早期方案"pgvector"已废弃，见 §7.2） |
| **保留 `sequence` 为 `numeric(20,5)`** | 对齐 coze（切片序号支持小数，便于插空） |
| **不建原版的 `idx_uri` / `idx_sequence`** | 索引策略不同 |
| **切片状态只留一套枚举** | 见下 |
| **`review.type` → `file_extension`** | coze 那个 `type varchar(10)` 实际存的是文件扩展名，名字误导 |
| **切片表新增 3 列** | `context_summary`（Contextual Retrieval 的上下文说明）+ `parent_content`（父块全文，**同行存储**，不用 `parent_id` 关联行）+ `heading_path`（Markdown 标题路径）。见 D11/D12 |
| **新增唯一索引** | `uniq_knowledge_document_slice_doc_seq (document_id, sequence) WHERE deleted_at IS NULL` —— 原版没有；加上它才能让「重切时先软删旧的 → 再 upsert 新的」天然幂等（不变量 I3） |
| **`file_extension` 默认值** | 原版 `knowledge_document` 与 `review` 两处都是字符串 `0`（无意义）→ 改为 `''` |
| **原版 `idx_uri` 是 MySQL 前缀索引**（`prefix = 100`） | PG 改用表达式索引 `left(uri, 100)` 达成同一意图 |
| **id 策略** | 4 张表都用 `GENERATED BY DEFAULT AS IDENTITY`（与 `07-plugin.sql` 同策略）；id 落在 JS 安全整数内，前端契约可用 `number`。⚠️ 换雪花发号必须同步改前端契约 |

**切片状态枚举（唯一一套）**：`0 处理中 / 1 生效 / 2 已停用`（+ 软删用 `deleted_at`）。
**「停用切片」= 把 `status` 改成 2**，不额外加 `enabled` 列 —— coze 云端 IDL 的 `UpdateSliceRequest.status` 就是这个语义（只是它 OSS 没实现）
**文档状态枚举**（已核实 coze 内部/对外两套，我们只留一套）：
内部 `Init=-1 / Uploading=0 / Chunking=4 / Enable=1 / Disable=2 / Deleted=3 / Failed=9`；
对外 `DocumentStatus` 映射为 `Processing=0 / Enable=1 / Disable=2 / Deleted=3 / Resegment=4 / Refreshing=5 / Failed=9`
（coze 把内部的 `-1/0/4` 全部对外暴露成 `Processing=0`，前端只认对外那套）

**全局 DDL 约定**（详见 `PROJECT_OVERVIEW.md` §5.2，写 SQL 前必读）：
- `unsigned` → `bigint`；`AUTO_INCREMENT` → `GENERATED BY DEFAULT AS IDENTITY`
- `tinyint` → `smallint`；`mediumtext` → `text`；`JSON` → `jsonb`
- 行内 `COMMENT` → `COMMENT ON` 语句
- **软删统一 `deleted_at bigint 毫秒`**，禁用 GORM `.Delete()`，显式 `UPDATE deleted_at = ?`
- 索引名加表名前缀（PG 索引名 schema 级唯一）
- **不建外键约束**，引用完整性由应用层保证
- 时间戳统一 bigint 毫秒

---

### 4.2 事件契约

#### 4.2.1 Topic 与消费组

```go
// types/consts/consts.go
MQTypeKey   = "MINICOZE_MQ_TYPE"      // nsq
MQServer    = "MINICOZE_MQ_SERVER"    // nsqd:4150

MQTopicKnowledge        = "minicoze_knowledge"
MQConsumeGroupKnowledge = "cg_knowledge"
```

**M2 只建 1 个 topic。** coze 另有 `opencoze_search_resource`（知识库元数据同步给检索域）与
`opencoze_search_app`（应用域），那属于 search 域/agent 域的东西 —— 等做到再建。
M1~M5 期间知识库的创建/改名/删除**同步处理**即可。

#### 4.2.2 EventType（5 保真 + 1 新增）

```go
type EventType string

const (
    // 保真：coze 原样 5 个
    EventTypeIndexDocuments      EventType = "index_documents"        // 批量入口
    EventTypeIndexDocument       EventType = "index_document"         // 单文档全流程
    EventTypeIndexSlice          EventType = "index_slice"            // 单切片只写副本
    EventTypeDeleteKnowledgeData EventType = "delete_knowledge_data"  // 按 SliceIDs 删副本
    EventTypeDocumentReview      EventType = "document_review"        // 预切片/审核

    // 新增：删知识库时清整个 collection
    EventTypeDropKnowledge       EventType = "drop_knowledge"
)
```

| event type | 触发时机（谁投） | 消费者干什么 | 实现里程碑 |
| --- | --- | --- | --- |
| `index_documents` | HTTP 创建文档成功后（同步链路最后一步），带完整 `Documents` | **fan-out** 成 N 条 `index_document` 逐条投 | M2 |
| `index_document` | ① fan-out 出来 ② resegment 改切分策略后 | parse → chunk → embed → 写 Milvus/ES → 置状态 | M2 |
| `index_slice` | 手工新增/修改切片后 | 只把该切片写进 Milvus/ES | M5 |
| `delete_knowledge_data` | 删文档 / 删切片后（DB 已软删） | 按 `SliceIDs` 从 Milvus/ES 删 | M2 |
| `document_review` | 发起预切片/审核后（每个 review 一条） | parse+chunk → 结果写 MinIO → 更新 review 行 | M6 |
| `drop_knowledge` | 删知识库时（DB 已软删） | drop Milvus collection + 删 ES index + 清 MinIO 前缀 | M3 |

> **`drop_knowledge` 是有意偏离 coze 的**：coze 删知识库是**全同步**的
> （drop 物理表 → drop collection → 软删 DB），意味着 HTTP 会阻塞到 Milvus 清完，
> 且中途失败会留下"DB 已删、collection 还在"的**不可恢复**残渣（DB 行都没了就没了清理线索）。
> 我们改成异步，符合 D6 的删序原则，失败也能靠"正本 vs collection 列表对账"修复。

#### 4.2.3 Payload 信封

```go
// domain/knowledge/entity/event.go
type Event struct {
    Type        EventType
    Version     int          // 默认 1
    KnowledgeID int64
    Documents   []*Document  `json:"Documents,omitempty"`
    Document    *Document
    Slice       *Slice
    SliceIDs    []int64
    DocumentReview *Review
}
```

| 设计点 | 决定 |
| --- | --- |
| **加显式 json tag（snake_case）** | 消息契约是**跨进程协议**，不应依赖 Go 字段名（重构字段名 = 破坏协议） |
| **加 `Version`** | 消息契约必须能演进："只加字段不改语义"即可兼容；破坏性变更时按版本分发 |
| **payload 不带 attempts / timestamp** | **NSQ 协议头已自带**（8B nanosecond 时间戳 + 2B attempts + 16B msgID），重复放是浪费 |
| **id 类型：payload 用 `int64`** | ⚠️ 这是**有意的分层**：HTTP 层（前端可见）必须 string 化（雪花 ID 超 JS `MAX_SAFE_INTEGER`），MQ 层（生产者/消费者都是 Go）用 int64 无精度问题。**纪律：MQ payload 永不能直接透传给前端** |

各事件的字段组合：

| event type | 必填字段 |
| --- | --- |
| `index_documents` | `KnowledgeID` + `Documents[]` |
| `index_document` | `KnowledgeID` + `Document` |
| `index_slice` | `KnowledgeID` + `Slice` |
| `delete_knowledge_data` | `KnowledgeID` + `SliceIDs[]` |
| `document_review` | `Document` + `DocumentReview` |
| `drop_knowledge` | `KnowledgeID` |

子结构体的 json tag（coze 这几个**有** tag，照抄）：

```go
// —— HTTP 契约层：真实字段名（来源 idl/data/knowledge/document.thrift，已核对）——
type ChunkStrategy struct {
    Separator         string `json:"separator"`
    MaxTokens         int    `json:"max_tokens"`            // ⚠️ 单位 = token（字段名本身就是证据）
    RemoveExtraSpaces bool   `json:"remove_extra_spaces"`
    RemoveUrlsEmails  bool   `json:"remove_urls_emails"`
    ChunkType         int    `json:"chunk_type"`            // 0 Default / 1 Custom / 2 Level
    CaptionType       int    `json:"caption_type"`           // 0 Auto / 1 Manual
    Overlap           int    `json:"overlap"`
    MaxLevel          int    `json:"max_level"`              // 按 Markdown 标题层级切的最大深度
    SaveTitle         bool   `json:"save_title"`             // 标题是否写进切片内容
}

type ParsingStrategy struct {
    ParsingType     int  `json:"parsing_type"`      // 0 FastParsing / 1 AccurateParsing
    ImageExtraction bool `json:"image_extraction"`
    TableExtraction bool `json:"table_extraction"`
    ImageOCR        bool `json:"image_ocr"`
}
```

**四条要点**：

1. ⭐ **`MaxLevel` + `SaveTitle` 正好对上我们的「Markdown 标题优先」方案** —— 不需要新增字段，
   只要把 `ChunkType` 的取值语义定清楚（`2 = Level` 就是按层级切）
2. **`chunk_type=0`（Default）时后端会静默忽略其余所有切分字段**，套用内置默认策略
   （coze 的默认是 `size=800` / `separator=\n` / `overlap=10`）。我们保留这个语义，
   但把默认值换成 §D22 的标准档
3. **`ParsingType` 的语义是 `Fast / Accurate`**，不是 `auto / text / ocr`。
   `FastParsing` 会强行把 `image_extraction` / `table_extraction` / `image_ocr` 三个开关置 false
4. ⚠️ **coze 在 IDL 层与 entity 层用了两套字段名**：IDL 是 `max_tokens` / `max_level`，
   entity（落 jsonb 的）是 `chunk_size` / `max_depth`。**我们统一用 IDL 这套**（它是 HTTP 契约）

#### 4.2.4 投递与重试语义

**[保真] coze 的做法**：7 处投递全是**同步阻塞**（`Publish` 等响应），失败 `return err` → HTTP 500。
因为投递点通常在 DB 写入**之后**，所以失败会留下"已落库、永不索引"的残留，且**无补偿**。

**[我们的改进] 补偿扫描（用 PG 当任务队列）**：

```
每 60 秒：
  SELECT id, knowledge_id, status FROM minicoze_knowledge_document
  WHERE status IN (0, 4) AND deleted_at IS NULL AND updated_at < now() - interval '10 minutes'
  → 对每条重新投递 index_document

  SELECT id FROM minicoze_knowledge
  WHERE status = 2 AND deleted_at IS NOT NULL AND updated_at < now() - interval '10 minutes'
  → 重投 drop_knowledge
```

**为什么安全**：消费端是幂等的（见 I1/I3）。重复投递只浪费一点算力。

**NSQ 的真实语义（已核实，和直觉不同）**：

| 项 | 真实行为 |
| --- | --- |
| 重投延迟 | `min(Attempts × DefaultRequeueDelay, MaxRequeueDelay)` → **线性增长**，不是指数 |
| 默认值 | `DefaultRequeueDelay=90s` / `MaxRequeueDelay=15min` / **`MaxAttempts=5`**（go-nsq 客户端默认） |
| **死信队列** | ❌ **NSQ 根本没有 DLQ**。超过 MaxAttempts 后消息被**静默丢弃**，只触发客户端 callback |
| attempts 归零 | **做不到**。`REQ` 不会重置 attempts |
| 处理超时 | `--msg-timeout` 默认 **1m** → 超时自动 requeue |
| 长任务 | 用 `TOUCH` 命令重置计时器 |
| 消费者退避 | 失败时设 `RDY 0` 暂停消费，指数退避（`MaxBackoffDuration` 默认 2m） |

**⚠️ 因此：`--msg-timeout` 必须调到 `10m`**（nsqd 启动参数）。
`index_document` 含解析，很可能超过默认的 1 分钟。M6 接 MinerU 后天然变成"投递任务 + 轮询 task_id"模式，不会长占消息。

**错误分类**（保真 coze）：

```go
switch event.Type {
case ...:
    // ...
default:
    return errno.ErrKnowledgeNonRetryableCode   // → 不 requeue，直接 ACK
}
```
- **可重试**：网络抖动、MinerU 超时、Milvus 挂了、DB 死锁
- **不可重试**：文件损坏、格式不支持、embedding 维度不符、知识库不存在
- ⚠️ **不可重试时也必须把错误写进 PG**（`status=9` + `fail_reason`），否则用户只看到"处理中"却永远等不到

#### 4.2.5 消费端必须维持的 6 条不变量（Invariants）

**这一节规定"必须满足什么"，不规定"怎么写"。**

| # | 不变量 |
| --- | --- |
| **I1** | **入口用 PG 状态机 CAS**（带租约），不用 Redis：<br>`UPDATE ... SET status=4, updated_at=now() WHERE id=? AND (status IN (0,9) OR (status=4 AND updated_at < now()-15min)) AND deleted_at IS NULL`<br>`affected_rows = 0` → 已有 worker 在处理 / 已完成 → 直接 ACK 跳过<br>⚠️ **租约必须 > nsqd 的 `--msg-timeout`（10m），取 15min**。原因：补偿扫描专门负责"捞出卡在 4 的文档重投"，如果 CAS 只认 `status IN (0,9)`，重投进来的消息同样过不了 CAS → **卡死的文档永远救不回来**（这正是 coze 用 Redis `ProcessingIDs` 想解决的问题）。加了租约后的三种走向：`0/9` 正常抢到；`4 且刚更新过` 让位（有 worker 在跑）；`4 且已过期` 接管重跑 |
| **I2** | **处理前先检查正本可见性**（防幽灵复活）：若 `deleted_at IS NOT NULL` 则直接 ACK，**不要写向量**。因为 `delete_knowledge_data` 与 `index_document` **可能乱序**，不检查会导致「已删除文档的切片被重新写进 Milvus」的**永久幽灵** |
| **I3** | **切片写入用 upsert**，配**部分唯一索引**：<br>`CREATE UNIQUE INDEX uk_..._doc_seq ON minicoze_knowledge_document_slice (document_id, sequence) WHERE deleted_at IS NULL;`<br>重切时"先软删旧的 → 再 upsert 新的"，天然幂等 |
| **I4** | **写入顺序固定：正本 → 派生 → 状态**（= D5） |
| **I5** | **解析产物必须落 MinIO**（key 建议 `knowledge/{kid}/document/{docID}/parsed.json` + `.md`）<br>→ 重投 / resegment 时直接取，**不再调一次 MinerU** |
| **I6** | **区分可重试 / 不可重试错误**，且不可重试时也要写 `status=9` + `fail_reason` |

> **为什么比 coze 的 Redis 缓存更好**：coze 用 Redis key `index_doc_cache:{kid}:{docID}` 存
> `{ProcessingIDs, LastProcessedNumber, ParseUri}` 来补偿 MQ 不可靠。Redis 会丢（重启/淘汰），PG 不会。
> 我们的 CAS + 补偿扫描覆盖了它的全部职责，且不引入第二份状态。

### 4.3 检索链路

#### 4.3.1 写入链路（异步）

```mermaid
sequenceDiagram
    participant FE as 前端
    participant API as Go API
    participant PG as PostgreSQL(正本)
    participant OSS as MinIO
    participant MQ as NSQ
    participant W as 索引 Worker
    participant MU as MinerU
    participant MV as Milvus
    participant ES as Elasticsearch
    participant RD as Redis

    FE->>API: POST /knowledge/doc/upload (multipart)
    API->>OSS: 存原件 → uri
    API->>PG: 写文档行 (status=0 上传中)
    API->>MQ: 投 index_documents
    API-->>FE: 立即返回（前端显示"排队中"）
    MQ->>W: 消费
    W->>PG: status=4 切片中
    W->>OSS: 取原件（或直接用 MinIO 解析产物缓存）
    W->>MU: POST /tasks（M6 起）
    MU-->>W: Markdown + middle JSON
    W->>OSS: 存解析产物（重切时复用）
    W->>PG: 写切片行 (status=0，拿 id)
    W->>MV: 写向量 (PK = slice.id)
    W->>ES: 写全文
    W->>PG: 切片 status=1；文档 status=1 生效
    W->>RD: 进度
```

#### 4.3.2 检索链路（同步，对话时调用）

```
用户问题
  → query rewrite（多轮才做）
  → 并行三路召回：
      ① dense  : Milvus, COSINE, top 20
      ② sparse : Milvus, IP,     top 20
      ③ bm25   : ES, IK+BM25,    top 20
  → min_score 在每路内部先过滤
  → 应用层统一 RRF 融合 (k=60)
  → 重排：P0 直接截断 top 5；M6 接 bge-reranker-base
  → 组装上下文（带引用编号）+ 写 message.meta_info
  → LLM 回答
```

**⚠️ 三个易踩的点**：
1. **`min_score` 必须在每路内部先过滤**。RRF 输出的分数是 `1/(60+rank)` 量级（约 0.016），拿它跟 0.5 比毫无意义
2. **不用 Milvus 内置 `hybrid_search`**（否则两级融合，指标混乱且看不到各路独立结果）。代价只是多一次网络往返（几 ms）
3. **`min_score` 的默认值必须实测标定，不能照抄**。BGE 系模型余弦相似度普遍偏高（0.6~0.9 常见），照抄 coze 的 0.5 几乎不过滤

#### 4.3.3 Milvus Collection 设计

```
collection: minicoze_<knowledge_id>          # 对齐 coze 的 opencoze_<knowledgeID>
  id            INT64  (主键 = slice.id)
  document_id   INT64
  knowledge_id  INT64
  creator_id    INT64
  text_content  VARCHAR(8192)
indexes:
  dense_vector   FLOAT_VECTOR(1024) → HNSW (M=16, efConstruction=200) + COSINE
  sparse_vector  SPARSE_FLOAT_VECTOR → SPARSE_INVERTED_INDEX + IP + inverted_index_algo=DAAT_MAXSCORE
```

**Milvus sparse 的硬约束（已核实官方文档）**：

| 项 | 约束 |
| --- | --- |
| 维度 | **不用指定**（官方原文 "No need to specify the dimension"）。内部是 `map<uint32,float>`，占用 ∝ **非零元素个数** |
| 度量 | **只有 `IP`**（+ `BM25` 仅用于内置全文检索）。官方理由：维度太高，L2/余弦无意义 |
| 索引 | **只有 `SPARSE_INVERTED_INDEX`**；`SPARSE_WAND` 自 2.5.4 起废弃 → 用 `inverted_index_algo: "DAAT_WAND"` |
| 不支持 | range search / grouping search / search iterator |
| 数据要求 | **至少一个非零值**，且 index 必须非负 |
| 请求上限 | 单次 RPC ≤ **64 MB** |
| dense 对照 | `FLOAT_VECTOR` 维度范围 **2–32,768** |

> "维度"在 sparse 语境下的真实含义 = **词表大小**（BGE-M3 是 250002）。
> ⚠️ **不同 embedding 模型的 sparse 向量不能混在同一 collection**（词表不同 → token_id 语义不同），换模型必须重建索引。

#### 4.3.4 embedding 接口（`infra/embedding`，M3 新建）

```go
type Embedder interface {
    Embed(ctx context.Context, texts []string) ([]DenseVector, error)
    EmbedHybrid(ctx context.Context, texts []string) ([]HybridVector, error)   // M5 起用
}
type HybridVector struct {
    Dense  []float32
    Sparse map[uint32]float32     // {token_id: weight}
}
```

- **M3 只实现 `Embed`**（dense）；**M5 加 `EmbedHybrid`**
- 本地服务用官方 `FlagEmbedding` 包一层 HTTP（**不能用 TEI**，它只吐 dense）：

```python
from FlagEmbedding import BGEM3FlagModel
model = BGEM3FlagModel('BAAI/bge-m3', use_fp16=True)
out = model.encode(texts, return_dense=True, return_sparse=True, max_length=512)
```
- 对外暴露 `/v1/embeddings`（OpenAI 兼容），**以后换云 API 只改 base_url**
- **检索时 query 也要算 sparse** → 一次调用同时拿 dense_q 和 sparse_q（同一次 forward，零额外开销）

**BGE-M3 事实**：569M 参数 / 权重 fp16 ≈ 1.14GB / 最大 8192 token / 1024 维 / 同时产出 dense+sparse+colbert。
显存：权重 + 单批激活 ≈ **2.5~3.5 GB**（batch=8, 512 token）。
**embedding 模型没有 KV cache**（不生成 token），显存占用是**常数**，不随库大小增长。

#### 4.3.5 存储成本（10 万条切片）

| 副本 | 开销 |
| --- | --- |
| Milvus dense (1024×fp32) | 400 MB |
| Milvus sparse（约 50 非零） | 50 MB |
| ES 全文索引 | 约原文 1~2 倍 |
| **合计** | **~5 KB/切片**，绝对值极小 —— 不必为存储纠结三路 |

### 4.4 Elasticsearch 配置（M4 · 已落地并实测）

**自建 Dockerfile**（IK 是社区插件，不在 Elastic 官方插件列表）：

```dockerfile
# docker/es-ik/Dockerfile
ARG ES_VERSION=8.18.0
FROM docker.elastic.co/elasticsearch/elasticsearch:${ES_VERSION}
RUN bin/elasticsearch-plugin install --batch \
      https://get.infini.cloud/elasticsearch/analysis-ik/${ES_VERSION}
```

**版本必须严格一致**（差最后一位都会在安装时校验失败）。实测 `8.18.0` 这版 IK 存在（HTTP 200 / 4.6MB）；
`infinilabs/analysis-ik:8.18.0` 镜像与 medcl 的 GitHub release **都不存在** → **只能自建**（见 §8 第 29 条）。

**索引创建**（`infra/es/impl/elasticsearch/client.go` 的 `indexBody`）：

```json
{
  "settings": { "number_of_shards": 1, "number_of_replicas": 0, "refresh_interval": "10ms" },
  "mappings": { "properties": {
      "id": {"type": "long"},
      "creator_id": {"type": "long"},
      "text_content": {"type": "text", "analyzer": "ik_max_word", "search_analyzer": "ik_smart"}
  }}
}
```

- **建索引用 `ik_max_word`**（细粒度，拆得最全）、**查询用 `ik_smart`**（粗粒度，避免噪声）——
  直接写在字段上，不再套一层 custom analyzer（少一层间接）。
- **索引名与 Milvus collection 同名**（`minicoze_<kid>`），排查时两边一看就对上。
- **与 coze 的三处刻意偏离**（理由都在 §8）：① 它的知识库索引 `text_content` 是裸 `text`
  （standard 分析器 → 中文按单字切，全文召回形同虚设）；② `number_of_replicas = 0`（它用 1 → 单节点永远 yellow）；
  ③ IK 代替它的 smartcn。

**其它必抄的 coze 配置**：`xpack.security.enabled=false`、`discovery.type=single-node`、
disk watermark 三档 99%（否则 ES 会因磁盘水位变只读）、`ingest.geoip.downloader.enabled=false`（少一次联网）。

**实测（2026-10-15，ES 8.18.0 + IK 8.18.0）**：

- 容器 healthy、`analysis-ik 8.18.0` 已加载、集群 `green`、常驻内存 **1.606 GiB**（`ES_JAVA_OPTS=-Xms1g -Xmx1g`）
- `vm.max_map_count = 262144`（ES 前提，已达标）
- `ik_max_word` 出词 vs `standard` 出单字 → **IK 确实生效**
- **写入是近实时**：bulk 写完立刻搜是 **0 条**，`重置密码` **189ms** 后才可见、删除 **70ms** 后才可见
  （`refresh_interval: 10ms` ≠ 写后立即可搜，见 §8 第 28 条）

**验证命令**：

```powershell
docker exec minicoze-elasticsearch bin/elasticsearch-plugin list        # 期望：analysis-ik
'{"analyzer":"ik_max_word","text":"中华人民共和国国歌"}' | Set-Content -Encoding utf8 $env:TEMP\ik.json
curl.exe -s -XPOST "http://localhost:9200/_analyze" -H "Content-Type: application/json" --data-binary "@$env:TEMP\ik.json"
```

### 4.5 `message.meta_info` 契约

`message` 表**已有 `meta_info` 列但完全没用**（实测确认）—— 这正是引用契约的落点，**零改表成本**。

```json
{
  "v": 1,
  "citations": [
    { "index": 1, "knowledge_id": "...", "knowledge_name": "产品手册",
      "doc_id": "...", "doc_name": "安装指南.md", "slice_id": "...",
      "sequence": 12, "score": 0.87, "recall": ["dense","bm25"], "content": "..." }
  ],
  "retrieval": {
    "strategy": "hybrid", "top_k": 5, "min_score": 0.5,
    "knowledge_ids": ["..."], "candidates": 60, "cost_ms": 142,

    "routes": {
      "dense":  [{ "id": 123, "score": 0.87 }, { "id": 456, "score": 0.85 }],
      "sparse": [{ "id": 789, "score": 12.4 }, { "id": 123, "score": 9.1  }],
      "bm25":   [{ "id": 789, "score": 8.9  }, { "id": 321, "score": 7.2  }]
    },
    "fused": [{ "id": 789, "rrf": 0.032 }, { "id": 123, "rrf": 0.028 }],
    "latency_ms": { "dense": 12, "sparse": 9, "bm25": 21, "fusion": 2 }
  },
  "llm":   { "model_id": "...", "temperature": 0.7 },
  "usage": { "input_tokens": 1234, "output_tokens": 567 }
}
```

**三条约束**：

1. **`citations[].index` 必须与注入 LLM 的顺序一致**（否则引用编号对不上）
2. **引用自包含**（`knowledge_name`/`doc_name`/`content` 一起存）—— 将来知识库改名/删除后仍能展示
3. **`retrieval.routes` 存每路原始分数**（每路最多 20 条）—— ⭐ 这是**评估模块的原料**：没有它就只能算"最终答案好不好"，算不出"检索这层贡献了多少"、"各路消融对比"

> 体积：3 路 × 20 条 × ~30 B ≈ **2 KB**，`meta_info` 是 text 列，完全可接受。
> P0 **不做字符级 offset 高亮**。

### 4.6 召回对比视图（M3 后端 / M5 前端）

**同一个接口，两个用途**：① 调试召回质量 ② 作为评估模块的输入格式。

```
POST /api/knowledge/debug/retrieve
{
  "knowledge_ids": ["..."],
  "query": "怎么退款",
  "routes": ["dense","sparse","bm25"],     // 可单独开关 → 天然支持消融实验
  "top_k": 20, "min_score": 0.5,
  "fusion": "rrf", "rrf_k": 60,
  "trace": true
}

Response:
{
  "routes": { "dense":[{slice_id,score,rank,content_preview}], "sparse":[...], "bm25":[...] },
  "fused":  [{slice_id, rrf_score, ranks:{dense:1,bm25:3}}],
  "stats":  { "overlap_matrix": {...}, "latency_ms": {...}, "candidates": 60 },
  "trace_id": "..."
}
```

**对齐点**：`routes` 的结构 = `meta_info.retrieval.routes` 的结构 = 评估指标计算器的输入结构。**一份结构，三处复用。**

> coze 的"召回测试"**只存在于前端 devops 平台的 IDL 里，后端没实现**。我们实现它，这一块就比 coze 更完整。

**落地进度**：M4 已交付**初版** —— `overlap`（`dense_bm25` / `dense_only` / `bm25_only`，口径是"本次 topK 内的集合运算"）+ 前端「两路重叠」分段条与卡片来源标签 + 路由切换下拉。
**M5 再补**：第三路（`sparse`）、完整的 `overlap_matrix`、`ranks` 展示与消融实验视图。
接口现状与上面草案有三处差异，别照草案写：入参是 `knowledge_id`（单库，不是 `knowledge_ids`）、`routes` 为空 = 两路都跑、`fused` 分数已按首条归一化到 1.0（RRF 原始分是 ~0.016，直接给前端会比分条全是贴地）。

### 4.7 智能体评估的扩展性（前期只做两件事）

评估（Evaluation）是后续的重要版块。**前期唯一要做的事 = 保证原料完整 + 锚点稳定**，而不是提前建评估表。

#### 已就绪的资产（实测确认）

| 资产 | 位置 | 对评估的价值 |
| --- | --- | --- |
| `run_record` 表 | conversation 域 | `ModelID`（模型快照）/ `ChatRequest`（请求快照）/ `Usage`（token）/ `FirstTokenAt`+`CompletedAt`（延迟）/ `Status`+`LastError`（成败归因）/ `Source`（区分 API/Web 流量）/ **`Ext`（空着的扩展位）** |
| `message` 表 | conversation 域 | `MessageType` 已有 `function_call`/`tool_response`/`knowledge`/`answer`（**每个工具调用/响应都是独立消息行**）→ 天然就是轨迹的持久化形态；`ModelContent`（发给模型的原文）/ `Ext`（call_id + **cost_ms**）/ `ReasoningContent`（思维链） |
| `message.meta_info` | conversation 域 | **空闲的落点**，留给 §4.5 的检索契约 |

#### 两条纪律

**纪律 A：评估数据集必须"自包含快照"，不能靠外键引用。**
`eval_dataset_item` 存 input/expected_output 的**内容副本**，而不是"指向 message 123 的外键"——
否则删掉某个会话，评估集就断了。`source_run_id`/`source_message_id` 只作为**可空的溯源线索**。

**纪律 B：现在只保证"锚点稳定"，不建空结构。**
`eval_result` 将来挂 `message_id`（在线评估）和 `run_id`（离线回放）—— 这两个 ID 现在就是稳定全局唯一的（雪花）。
**空表比没表更误导**：一年后你才会知道真正要评什么，现在建的字段设计大概率全错。

#### 评估阶段会建的表（现在不建）

```
eval_dataset        (评估数据集: name, description, agent_id, config)
eval_dataset_item   (样本: dataset_id, input, expected_output, metadata)
eval_run            (一次评估任务: dataset_id, agent_id, config, status, summary)
eval_result         (单条结果: run_id, item_id, metrics json, judge_reason,
                     source_run_id, source_message_id)
feedback            (人工反馈: message_id, run_id, user_id, rating, comment, labels)
```

---

## 5. 里程碑拆解

**纪律：每个里程碑最多引入一个新中间件。** 这样出问题时定位范围最小。

### M1 · 表 + MinIO + 同步链路 ✅ 已完成

| 项 | 内容 |
| --- | --- |
| **目标** | 4 张表落库；文档原件能上传到 MinIO 并落 PG；知识库/文档的 CRUD 接口可用 |
| **新引入** | MinIO（1 个） |
| **交付物** | ① `docker/init/08-knowledge.sql`<br>② `docker/docker-compose.yml` 加 minio 服务<br>③ `backend/infra/storage/`（接口 + `impl/minio`）<br>④ `idl/knowledge/knowledge.thrift` + 在 `idl/api.thrift` 注册<br>⑤ 跑 `gorm/gen` 生成 PO/Query、跑 `hz` 生成骨架<br>⑥ `backend/domain/knowledge/{entity,repository,service,internal/dal}`<br>⑦ `backend/application/knowledge/{init,<domain>}.go` + 在 `application.go` 装配<br>⑧ `api/handler/minicoze/knowledge_service.go`<br>⑨ 前端 `service/knowledge.ts` 对齐真实接口（注意 `spaceId` 要改 string） |
| **不做** | 不做异步解析、不做向量、不做检索 |
| **验收标准** | 上传一个 `.md` 文件 → MinIO 里有对象、PG 有 `knowledge_document` 行（`status=0`）→ 前端列表能看到该文档（状态"上传中"） |
| **卡点** | `infra/storage` **不存在，要新建**（ROADMAP 说"已预留"是错的）；用户后端自写，assistant 提供接口设计与审查 |

### M2 · NSQ + 异步解析/切片 worker ✅ 已完成

| 项 | 内容 |
| --- | --- |
| **目标** | 上传后自动异步解析 + 切片，状态机推进；删除链路异步清副本 |
| **新引入** | NSQ（1 个，3 容器） |
| **交付物** | ① compose 加 `nsqlookupd` + `nsqd`（**`--msg-timeout=10m`**）+ `nsqadmin`<br>② `backend/infra/eventbus/`（接口 + `impl/nsq`）<br>③ `domain/knowledge/entity/event.go`（6 个 EventType）<br>④ `application/knowledge/init.go` 注册 consumer<br>⑤ 内置解析器（txt/md/csv/json）——**先不接 MinerU**<br>⑥ 切片实现（Markdown 标题 + 递归切，见 D11）<br>⑦ **补偿扫描** goroutine（D17）<br>⑧ 实现 I1~I6 六条不变量 |
| **不做** | 不写向量、不写 ES —— 切片只落 PG + MinIO |
| **验收标准** | 上传 `.md` → 文档从 `0 上传中` → `4 分片中` → `1 生效`；`knowledge_document_slice` 里有正确切分的切片；删文档 → 切片被软删 |
| **卡点** | NSQ 无 DLQ、消息超时默认 1 分钟 → **必须调 `--msg-timeout`**；消费幂等靠 I1/I2/I3 |

### M3 · Milvus + dense 召回 + embedding 服务 ✅ 已完成

| 项 | 内容 |
| --- | --- |
| **目标** | 切片向量化并写入 Milvus；对话时能按语义召回 |
| **新引入** | Milvus + etcd（+ Attu 用于观测） |
| **交付物** | ① compose 加 etcd / minio(已) / milvus / attu<br>② `backend/infra/embedding/`（`Embedder` 接口 + `impl/http` 走 OpenAI 兼容）<br>③ **本地 BGE-M3 HTTP 服务**（FlagEmbedding 封装，CPU 跑）<br>④ Milvus collection 管理（建/删/写/搜）<br>⑤ `index_document` 消费流程接上 embedding + Milvus 写入<br>⑥ `drop_knowledge` 事件处理（drop collection）<br>⑦ **召回调试接口 `POST /api/knowledge/debug/retrieve`**（先只支持 dense 路） |
| **不做** | 不做稀疏、不做 ES、不做 rerank |
| **验收标准** | 上传一篇文档 → Milvus（用 Attu 看）里有向量；调试接口问一句话能召回相关切片；`message.meta_info` 写入 `citations` |
| **卡点** | sm_120 的 torch 版本（见 §3.3）；Milvus 的 etcd 依赖；collection 命名 `minicoze_<kid>` |

### M4 · Elasticsearch + IK + BM25 召回 ✅ 已完成（端到端验收通过）

| 项 | 内容 |
| --- | --- |
| **状态** | ✅ **已完成并端到端验收（2026-10-16）**<br>**底座**：ES 8.18.0 + IK 8.18.0、healthy、`green`、1.606 GiB（§4.4）<br>**后端**：`infra/es`（客户端）+ `indexToES` + `retrieveBM25` + 两路 RRF + `overlap` + IDL `6: optional map<string, i32> overlap`<br>**验收**：`probe/m4e2e` 41 ✅/0 ❌（真链路：两篇文档入库 → 只 bm25 / 只 dense / 两路 RRF + overlap → 删文档删库 → IK 对照）；`probe/m4backfill` 6 ✅/0 ❌（老文档补 ES 副本，PG 14 = ES 14）；ES 客户端层 `fixprobe/es` 21 ✅/0 ❌<br>✅ **前端（M4 新增）**：**两路重叠分段条**（双路都命中 / 仅向量 / 仅全文，条宽按条数占比）+ 卡片**来源标签**（向量 x.xx / 全文 x.xx）+ **路由切换下拉**（RRF 融合 / BM25 全文 / dense 向量）+ BM25 空路提示<br>已在真应用内断言（本机 `localhost:5173` 知识库 2）：条宽 `97:195:195` = `1:2:2`、卡片标签 `全文 1.00 / 向量 0.95`、`timings = bm25 12ms · dense 308ms · 融合 0ms` |
| **目标** | 全文索引与 BM25 召回；检索变成两路 + RRF |
| **新引入** | Elasticsearch（+ IK 插件） |
| **交付物** | ① `docker/es-ik/Dockerfile` + compose 配置（含 `ES_JAVA_OPTS`、`xpack.security.enabled=false`、disk watermark 99%）<br>② ES index 管理与写入（`_id = slice.id`）<br>③ BM25 召回实现<br>④ RRF 融合（两路）<br>⑤ 调试接口支持 `routes: ["dense","bm25"]` + `overlap_matrix` 统计 |
| **不做** | 不做 sparse（Milvus 那路）、不做 cross-encoder 重排 |
| **验收标准** | ES 里能搜到中文（IK 生效，不是按单字切）；调试接口并排显示 dense/bm25 两路结果 + 重叠度；对话召回质量比 M3 明显提升 |
| **卡点** | 版本严格对齐（ES 8.18.0 ↔ IK 8.18.0）；`vm.max_map_count`；ES 内存必须显式限制 |

### M5 · sparse 三路 + RRF + 召回对比视图 UI ✅ 已完成（2026-10-20 验收）

| 项 | 内容 |
| --- | --- |
| **目标** | 三路召回全部打通；可视化对比；实测各路贡献度 |
| **新引入** | **无新中间件**（纯应用层）✅ |
| **交付物** | ① embedding 服务支持 `return_sparse`；实现 `EmbedHybrid`<br>② Milvus collection 加 `sparse_vector` 字段与索引<br>③ `index_document` 同时写 dense + sparse<br>④ 三路统一 RRF 融合<br>⑤ `index_slice` 事件（手工编辑切片）<br>⑥ **前端召回对比视图**（挂在知识库详情页 tab）<br>⑦ 消融实验：只 dense / 只 bm25 / 两路 / 三路，记录指标 |
| **验收标准** | 调试页并排显示三路 + 融合结果 + 重叠矩阵；能得出"融合比单路好多少"的实测结论 |
| **卡点** | ⚠️ **sparse 与 BM25 功能高度重叠**（都是词袋级字面匹配）—— 不要期待"三路 > 两路"的显著提升。**真正拉开差距的是 chunk 质量 + rerank**。这一步的价值在**可观测性**与**理解多路融合** |
| **实测** | `probe/m5e2e` 34 ✅（三路 + RRF + overlap 集合自洽）；`probe/m5backfill` 把老切片的 sparse 列补齐（PG ↔ Milvus 逐条对齐）；面板路切换含 `RRF / BM25 / dense`，BM25 空路有提示 |

### M6-A · Rerank 精排 ✅ 已完成（2026-10-22 验收）

| 项 | 内容 |
| --- | --- |
| **目标** | 交叉编码器精排，并把它当注入门 |
| **新引入** | 无新中间件 —— **复用 embedding 容器**加 `POST /rerank`（FlagReranker，`BAAI/bge-reranker-v2-m3`） |
| **交付物** | ① `docker/embedding/app.py` 加 `/rerank`（sigmoid 归一、`RERANK_MAX_LENGTH=192`、batch 8）<br>② `infra/rerank` 接口 + `impl/http`（timeout 8s，可被 `MINICOZE_RERANK_ADDR` 覆盖）<br>③ `retrieve.go` 重构：RRF 候选 → 精排 → 按分排序 → `minRerank` 过滤；失败**降级到 sparse 门**<br>④ `Score` 外露口径改成 rerank 分；`timings_ms["rerank"]` |
| **验收标准** | 精排分数可分性可量化 ✅ |
| **实测** | 相关 **0.9559** / 间接相关 0.0027 / 无关 0.000016（差 5 个数量级）→ 阈值 **0.3**；热态 5 条 × 600 runes 约 2.5s |
| **卡点** | 首次调用含模型加载（79.6s），容器刚起那一轮必然降级；**5s 超时会降级成 RRF 分**（`Scores=[1, 0.9787]` 是识别特征）→ 放 8s；解析大文档时 CPU 被 MinerU 抢，rerank 仍会超时降级 |

### M6-B · MinerU（PDF / 图片 / 表格型解析）✅ 已完成（2026-10-27 验收）

| 项 | 内容 |
| --- | --- |
| **目标** | 让 PDF / DOCX / 扫描图片能进知识库 |
| **新引入** | MinerU **2.7.6**（`docker/mineru/`，CPU 版自建镜像 4.32GB，宿主 8080 → 容器 8000） |
| **交付物** | ① 官方没有预构建镜像 → 自建 Dockerfile（CPU torch + `mineru[core]==2.7.6`）<br>② 模型走 ModelScope 预下载（3.3GB）挂到 `docker/data/mineru/modelscope`<br>③ `infra/document/parser/impl/mineru`：`CanParse` = pdf/docx/png/jpg/jpeg/bmp/webp/tif/tiff；`Parse` 走 `POST /file_parse`（`backend=pipeline`、`return_md=true`、`response_format_zip=false`）<br>④ 进程内 `parseSem` **串行** + 30 分钟超时；422/429/409 视为**可重试**（不判死文档）<br>⑤ 前端失败文档「重试解析」+「全部重试」（复用 `document/resegment`） |
| **验收标准** | 上传 PDF → 解析 → 切片 → 可检索 ✅ |
| **实测** | doc 5（arXiv 论文，3.1MB / **47 页**）：解析约 **11 分钟** → **150,518 字符** → **150 条切片** → `parse_engine=mineru`；confirm + 建索引 **224s**；`debug/retrieve` top1 = 标题切片，三路全命中 |
| **卡点** | multipart 字段名是 `files`（写成 `fields` → FastAPI 422）；`results` 的 key **去掉扩展名**；v2.7.6 **没有 `/health`**（用 `/openapi.json` 探活）；CPU 单并发；解析期占约 3GB 内存 |

**关于 `review_id` 复用**：coze 前端会传 `review_id`，我们改成**预切片 JSON + confirm** 的方案 ——
解析完先进审阅态（`status=5`），用户改完点「确认并索引」才落库建索引。
预切片结果**被复用**（不再重复解析），代价是文档多一步人工确认（可用 `MINICOZE_REVIEW_ENABLED` 关掉）。

---

## 6. 接口清单（coze-studio 原版 36 个，已逐条核对）

> **来源**：`idl/data/knowledge/knowledge_svc.thrift`（36 个路由注解）+ `backend/api/router/coze/api.go`（实际注册 36 条）。
> **OSS 版就是这 36 个**；云端 coze 另有 `connector/*`、`web_url/*`、`opensearch/*`、
> `volcano_dataset/*`、`document/batch_*`、`refresh_document` 等，OSS 未实现 —— 按需取舍。

**⚠️ 五条与直觉不同的契约事实（已核实）**：

1. 路径是 `/api/knowledge/**document**/create`，**不是** `doc/upload`；**全部是 POST**（连列表也是 POST）
2. **上传不是 multipart** —— 文件先传到对象存储拿到 `tos_uri`，请求体 JSON 里传 `document_bases[].source_info.tos_uri`；
   或者直接传 `source_info.custom_content`（纯文本粘贴）
3. ID 在 JSON 边界一律 **string**（`space_id` 的 tag 就是 `json:"space_id,string"`）
4. 统一响应壳 `{code, msg, data, BaseResp}`，但 `code` 类型不统一（见 §8 第 17 条）
5. **`ListSlice` 的 `page_size` 是必填**

### A) 知识库本体（6）

| 方法 | HTTP | 路径 | 用途 | 关键入参 | 里程碑 |
| --- | --- | --- | --- | --- | --- |
| CreateDataset | POST | `/api/knowledge/create` | 创建知识库 | `name`, `description`, `space_id`, `icon_uri`, `format_type`, `project_id` | **M1** |
| ListDataset | POST | `/api/knowledge/list` | 列表（分页/过滤/排序） | `filter`, `page`, `size`, `space_id`, `order_field`, `order_type` | **M1** |
| DatasetDetail | POST | `/api/knowledge/detail` | 批量详情 | `dataset_ids[]`, `space_id` | **M1** |
| UpdateDataset | POST | `/api/knowledge/update` | 改名 / 图标 / 描述 / **启停** | `dataset_id`, `name`, `icon_uri`, `description`, `status` | **M1** |
| DeleteDataset | POST | `/api/knowledge/delete` | 删除（连带文档/切片/向量） | `dataset_id` | **M1** |
| GetIconForDataset | POST | `/api/knowledge/icon/get` | 按 `format_type` 取默认图标 | `format_type` | M1（可选） |

### B) 文档（12）

| 方法 | HTTP | 路径 | 用途 | 关键入参 | 里程碑 |
| --- | --- | --- | --- | --- | --- |
| CreateDocument | POST | `/api/knowledge/document/create` | **上传/新建（触发异步解析+切片+向量化）** | `dataset_id`, `format_type`, `document_bases[]`, `chunk_strategy`, `parsing_strategy`, `is_append` | **M1** |
| ListDocument | POST | `/api/knowledge/document/list` | 文档列表 | `dataset_id`, `document_ids[]`, `page`, `size` | **M1** |
| DeleteDocument | POST | `/api/knowledge/document/delete` | 批量删 | `document_ids[]` | **M1** |
| UpdateDocument | POST | `/api/knowledge/document/update` | 改名 / 改表结构 | `document_id`, `document_name`, `table_meta` | M1（仅改名） |
| GetDocumentProgress | POST | `/api/knowledge/document/progress/get` | 索引进度（百分比 + 剩余秒） | `document_ids[]` | M2 |
| Resegment | POST | `/api/knowledge/document/resegment` | 重新解析 + 切片 | `dataset_id`, `document_ids[]`, `chunk_strategy`, `parsing_strategy` | M2 |
| ListPhoto | POST | `/api/knowledge/photo/list` | 图片文档列表 | `dataset_id`, `page`, `size`, `filter` | M6 |
| PhotoDetail | POST | `/api/knowledge/photo/detail` | 图片文档详情 | `document_ids[]`, `dataset_id` | M6 |
| UpdatePhotoCaption | POST | `/api/knowledge/photo/caption` | 手改图片描述 | `document_id`, `caption` | M6 |
| ExtractPhotoCaption | POST | `/api/knowledge/photo/extract_caption` | AI 重新生成描述 | `document_id` | M6 |
| GetTableSchema | POST | `/api/knowledge/table_schema/get` | 表格 schema + 预览数据 | `table_sheet`, `document_id`, `source_file` | M6 / 阶段 7 |
| ValidateTableSchema | POST | `/api/knowledge/table_schema/validate` | 校验用户改的表结构 | `space_id`, `document_id`, `source_info`, `table_sheet` | M6 / 阶段 7 |

### C) 切片（4）

| 方法 | HTTP | 路径 | 用途 | 关键入参 | 里程碑 |
| --- | --- | --- | --- | --- | --- |
| ListSlice | POST | `/api/knowledge/slice/list` | 切片列表（`page_size` **必填**） | `document_id`(必填), `dataset_id`, `sequence`, `keyword`, `page_size` | **M2** |
| CreateSlice | POST | `/api/knowledge/slice/create` | 手工新增切片（`sequence` 是插入位置） | `document_id`, `raw_text`, `sequence` | M5 |
| UpdateSlice | POST | `/api/knowledge/slice/update` | 改切片内容（重置为未向量化并重跑） | `slice_id`, `raw_text` | M5 |
| DeleteSlice | POST | `/api/knowledge/slice/delete` | 批量删切片（连带删向量） | `slice_ids[]` | M5 |

> ⚠️ **切片启停（`status`）在 coze OSS 里缺失**（见 §8 第 18 条）。前端已有 toggle 交互，要做就自己加字段。

### D) 预切片 review（3）

| 方法 | HTTP | 路径 | 用途 | 里程碑 |
| --- | --- | --- | --- | --- |
| CreateDocumentReview | POST | `/api/knowledge/review/create` | 发起预切片（异步产 chunk 预览） | M6 |
| MGetDocumentReview | POST | `/api/knowledge/review/mget` | 查预切片结果（返回 tos 预览地址） | M6 |
| SaveDocumentReview | POST | `/api/knowledge/review/save` | 保存人工编辑后的切片树 | M6 |

### E) OpenAPI（9）—— M1~M6 不做

`/open_api/knowledge/document/{create,list,update}`、`/v1/datasets`（POST/GET/…）。
走 `getUID(ctx, fromOpenAPI=true)`，与 `/api/*` 的 session uid **来源不同**，权限语义有差异。
等 PAT / `api_key` 表就位（ROADMAP 阶段 11）后再接。

### 我们额外要加的接口

| 方法 | 路径 | 用途 | 里程碑 |
| --- | --- | --- | --- |
| POST | `/api/knowledge/debug/retrieve` | **召回对比视图**（coze 没有，见 §4.6） | M3 |

### 文件上传：M1 的务实做法（与 coze 的差异）

coze 是两段式：文件先传到 `files` 域拿 `tos_uri` → 再调 `document/create`。
而 minicoze 的 `files` 域要等阶段 11，所以 **M1 这样落地**：

1. **纯文本**走 `source_info.custom_content`（零依赖，且前端现在就是 TextArea 粘贴）—— **先做这条**
2. **文件**在 M1 用 **multipart 扩展**（后端存 MinIO 后把 uri 填进 `tos_uri` 字段）
3. 等阶段 11 的 `files` 域做好，再切成 coze 的两段式（接口形不变，只是 `tos_uri` 由前端先拿）

### 前端要改的地方

- `service/knowledge.ts` 的 `spaceId: number` / `space_id: number` → **string**（雪花精度）
- 路径对齐：现在的 `/doc/upload`、`/doc/list` 等 → coze 的 `/document/create`、`/document/list`
- 接口数从 10 个扩到 36 个 → 前端 service 分阶段跟，不必一次到位

---

## 7. 待办与遗留

### 7.1 插件域收尾（阶段 5 尚未确认的项）

| # | 事项 | 状态 |
| --- | --- | --- |
| 1 | `infra/oparser/impl/curl/curl.go` 第 356 行文案 `"is not unsupported yet"` 双重否定 → 应为 `"is not supported yet"`（实测导致探针里 `-G`/`-F` 两条断言挂掉） | ⬜ 未修 |
| 2 | `service_impl.go` 的 `case entity.AuthTypeAPIKey:` 补 else 分支（不传 key = 沿用旧值）+ 删死代码 `default:` | ⬜ 未确认 |
| 3 | 唯一约束映射（`ErrPluginDuplicateNameCode=500000004` 全仓未使用；`plugin_draft` 无 `(space_id,name)` 唯一索引；`plugin_tool` 两条唯一索引冲突要映射 `23505`；用 `pgconn.PgError` 判断，因为 `postgres.go:16` 未开 `TranslateError`） | 🟡 **方案 A 已定，DDL 已落地**：`uniq_plugin_draft_space_name`（部分唯一索引）已写进 `07-plugin.sql` 并应用到现有库；实测撞名报 `23505 / ConstraintName=uniq_plugin_draft_space_name`、`errors.As → *pgconn.PgError` 通（探针 `probe/pluginerr`）。**后端映射补丁待落码**（`Create` / `UpdateMeta` / `UpdateSpec` 三处） |
| 4 | `domain/plugin/repository/repository.go:20`/`:23` 注释过期；`application/chat/chat.go:596-603`/`:627-634` 两条工具消息补 `Status: MessageStatusAvailable` | ⬜ 未修 |
| 5 | `application/conversation/conversation.go:219` 的 `Ext: &messageDO.Ext` 空串处理（可选） | ⬜ 未修 |

### 7.2 `ROADMAP.md` 需要修正的地方

| # | 位置 | 问题 |
| --- | --- | --- |
| 1 | 阶段 5 描述 | 写的是"7 表双层三态 + OAuth"，实际实现是 **2 表**（`plugin_draft` + `plugin_tool`），已收工 |
| 2 | 阶段 4 「当前待办 #1」 | `single_agent_version` / `single_agent_publish` + IDL Publish + handler **其实已完成** |
| 3 | 阶段 4 表格 | `agent_tool_draft` / `agent_tool_version` 两表**实际不存在**（用 jsonb 弱引用替代了） |
| 4 | §2 总览表 | 阶段 5 仍写"未开始" → 应改为"✅ 完成" |
| 5 | 阶段 11 表格 | 写"`infra/storage` 接口已预留" —— **实测不存在（假信息）**，本阶段 M1 要新建 |
| 6 | 阶段 6 描述 | 写"用 pgvector + PG tsvector 替代 Milvus + ES" → **已废弃**，改为 Milvus + ES + NSQ + MinIO + MinerU |
| 7 | 阶段 11 | MinIO / MQ 已提前到阶段 6，要同步说明 |

### 7.3 评估扩展性：已实测的 3 个结论

| # | 结论 |
| --- | --- |
| 1 | ⚠️ **`outcome.Usage` 是覆盖赋值，不是累加**（`application/chat/chat.go:561-566`，位于 `for round := 0; round < defaultMaxToolRounds; round++` 循环内）→ **多轮 ReAct 时只记录最后一轮的 token**，成本评估会低估。**这是一个待修 bug** |
| 2 | ✅ **`cost_ms` 已经落库**（`chat.go:623`，在 `tool_response` 的 `Ext` 里）—— 早前判断"没落库"是错的 |
| 3 | `Run.ChatRequest`（`buildRunSnapshot`，`chat.go:394-421`）存的是**参数快照 + 历史消息的引用**（`message_id`/`run_id`），**不是内容快照** → replay 可行，但**依赖 message 行不被物理删** |

### 7.4 其它已知遗留

- IDE 在窄视口下四栏溢出（轨迹栏 `position:absolute` 浮层压叠）
- `PersonaPanel.tsx:125` 的 `<Alert message>` 在 antd 6 已弃用
- `/api/search` 后端路由缺失（前端已改为诚实失败态："全局搜索接口还没实现"）
- ~~`domain/user/service/user_impl.go` 的 `hmacSecret` 源码硬编码~~ ✅ **已修**（改走 `SessionHMACKey` = 环境变量 `MINICOZE_SESSION_HMAC_KEY`，启动缺该变量直接报错）
- `AssembleHistory` 无 token 预算裁剪（与 §D22 的预算方案相关，可在本阶段一并处理）

### 7.5 阶段 6 收尾状态（2026-10-14 实测）

**已完成（本轮验收）**

| 层 | 项 |
| --- | --- |
| 后端 | ① `documentDo2To` 状态映射（`-1 Init` / `4 Chunking` → `0`，守 IDL 契约）<br>② `TimingsMs` key 统一为 `routeDense`<br>③ `DebugRetrieveHit.content` 随命中返回切片全文（前端因此免掉一次列表请求）<br>④ Milvus 写入**永远**带 sparse 列（M3 阶段用空向量占位，见 §8 第 26 条） |
| 前端 | 召回测试面板：知识库详情页 Tab + 上下结构（左「测试设置」/ 下「命中卡片」）<br>SCORE 比分条、`Chunk #N` 徽标、来源文档名、markdown 正文<br>单击卡片看全文、勾选最多 3 条并排对比、窄屏堆叠、查询历史本地留存 |
| 文档 | 本文件 M1~M3 标记 ✅、新增本节；`ROADMAP.md` 阶段 6 状态与里程碑进度已同步；`AGENTS.md` 当前状态已刷新 |

**验证记录**

```
go build ./... / go vet ./...            全绿
eslint / vite build（前端）               全绿
探针 probe/panelcheck（真链路）            全绿：
   命中自带 content 与 PG 正文逐字一致 · 兜底路径（列表分页）一致 · timings key = dense
探针 probe/m3e2e（真链路端到端）           全绿：索引→检索→删文档副本归零→drop+状态 3
```

**M4 已完成（2026-10-16 验收）**：底座 ES 8.18.0 + IK 8.18.0（自建镜像 `docker/es-ik/`）healthy、`green`、常驻 1.606 GiB；
索引名与 Milvus collection 同名 `minicoze_<kid>`；后端 `indexToES` / `retrieveBM25` / 两路 RRF / `overlap` 全部落地。
验收记录（都是真链路，走仓库里的代码）：

```
probe/m4e2e（41 ✅ / 0 ❌）
  两篇文档入库（status=1，切片 3+2）→ ES 近实时：写后立刻搜 0 条、116ms 后可见
  → 原始 BM25 分 2.9833（不再为 0）→ D12 口径与 PG 逐字一致（101 字符）
  → 只 bm25 = 不做 embedding（timings 里没有 dense）/ 只 dense / 两路 RRF（overlap：交集 1 + 仅向量 4，与两路条数自洽）
  → IK 对照：ik_smart `[重置 密码]` vs standard `[重 置 密 码]`
  → 删文档：Milvus + ES 副本 287ms 内清空 → 删库：drop collection + drop index + status 3
probe/m4backfill（6 ✅ / 0 ❌）—— 老文档补 ES 副本
  PG 活跃切片 14 条 → ES 14 条（terms(id,[26..77]) 严格一致；逐文档 4/4/1/5）
  ⚠️ 为什么不能"重投 index_document 补副本"：`StartChunking` 的 CAS 只放行 status ∈ (0 上传中, 9 失败)
     或「4 分片中且超 15 分钟」，status=1（已完成）会被直接 ACK 跳过 → 只能走「从正本重建派生副本」
     （直接 IndexDocs，_id = slice.id 幂等；不碰 PG / Milvus）
probe/fixprobe-es（21 ✅ / 0 ❌）—— ES 客户端层：建索引/幂等/写/搜/阈值/删/覆盖/drop
```

**遗留（不阻塞）**：① 「重新索引」接口还没做 —— 老文档补副本目前靠一次性运维操作，
`CreateDocument` 之外没有入口（排期到 M5 的三路改造，那时本就要重刷索引）；② 改完后端记得**重启进程**，
跑着的旧二进制不会带上新代码。

**已知非阻塞**：`doc 5` 那篇 PDF 失败是**预期行为**（PDF 要等 M6 的 MinerU），`fail_reason` 里已如实写明。

**M5 / A / B / M6 / 审阅 / R3 已完成（2026-10-27 验收）—— 阶段 6 收尾**

| 里程碑 | 交付 | 关键实测 |
| --- | --- | --- |
| **M5** sparse 三路 + RRF + 面板 | embedding 服务 `return_sparse`、Milvus `sparse_vector` 列、三路 RRF、`overlap` 矩阵、前端路切换（RRF/BM25/dense） | `probe/m5e2e` 34 ✅；`m5backfill` 老数据补 sparse |
| **A** RAG 接入对话 | SSE 事件 `conversation.knowledge.recall`、`injectKnowledgeContext`、knowledge 卡片消息落库（`meta_info.retrieval`） | 真应用 E2E：历史卡片恢复 + 流式新增 |
| **A3/A4** 前端召回卡片 + 内联引用 | `KnowledgeRecallCard`、`[n]` 上标徽标（超范围渲染失效态）、`citationsBefore()` 不跨轮复用 | 真应用 E2E：`[1][3]` 连写渲染正确 |
| **注入门** | 先用 sparse dot ≥ 0.05（实测 dense cosine 不可分：无关 top1 0.692 > 相关 0.62）；rerank 上线后主门换 **rerank ≥ 0.3** | 相关留 2~4 条；不相关 3 类问题**全 0 条 → 不落卡片、不推事件** |
| **B** 切片管理 | IDL `slice/create|update|delete`、`NewIndexSliceEvent`、`SliceRepository`、`_slice` 路由组；前端 ChunksTab 工具栏 + 行内编辑/删除 | 新建切片 `slice_id=95`（IDENTITY 自增）；删后回 4 条 |
| **M6-Rerank** | `docker/embedding/app.py` 加 `POST /rerank`（FlagReranker + sigmoid）、`infra/rerank` + `impl/http`、`retrieve.go` 重构（候选→精排→过滤） | 可分性 0.9559 / 0.0027 / 0.000016 → 阈值 **0.3**；热态 `rerank 2585ms` |
| **document_review** | 预切片 JSON 落 MinIO（`knowledge/{kid}/document/{id}/review.json`）+ 独立 review 表（靠 `uri` 关联，零改表）+ `DocumentStatusReview=5` + GET/confirm 两接口 | E2E：改一条 → confirm → 索引命中改后内容 → review `status=3` |
| **M6-MinerU** | `docker/mineru/`（2.7.6 CPU 镜像 4.32GB）+ `infra/document/parser/impl/mineru` + compose service（8080） | **47 页 PDF → 150,518 字符 → 150 条切片**，`parse_engine=mineru`，检索 top1 命中 |
| **R3** 面板 rerank 分 | `routes["rerank"]` 第 4 路（零 IDL 改动）、耗时条 + 来源标签排除精排 | RRF `141>48>139>46` vs 精排 `46>139>48>141` |

**踩过的坑（都已修，进 §8）**：MinerU 的 multipart 字段名是 `files` 不是 `fields`（写成 `fields` → FastAPI 422，
且 4xx 被当 `ContentErr` 会**永久判死文档**）；`results` 的 key 是**去掉扩展名**的文件名；v2.7.6 **没有 `/health`**；
CPU 上必须串行（`parseSem`）且超时给到 30 分钟（47 页约 11 分钟）；解析期 MinerU 占 3GB 内存，会把 rerank 挤到超时（降级 RRF）。

---

## 8. 已知的坑（踩过或已核实）

| # | 坑 | 说明 |
| --- | --- | --- |
| 1 | **WSL2 默认只给一半内存** | 实测 15.5GB / 31.8GB。已写 `.wslconfig`，但**必须 `wsl --shutdown` 才生效** |
| 2 | **RTX 5060 = sm_120** | PyTorch 必须 ≥2.7 + cu128，否则 `no kernel image is available` |
| 3 | **NSQ 没有死信队列** | 超 MaxAttempts（默认 5）后消息被静默丢弃 → 靠补偿扫描兜底 |
| 4 | **NSQ `attempts` 在协议头里，不在 payload** | 且 `REQ` 不会重置 attempts |
| 5 | **NSQ `--msg-timeout` 默认 1 分钟** | 含解析的事件会超时 → 调到 10m |
| 6 | **Milvus sparse 只支持 IP 度量** | 且不用指定维度、不支持 range search |
| 7 | **sparse 与 BM25 功能高度重叠** | 都是词袋级字面匹配，三路相比两路边际收益递减 |
| 8 | **ES 不装 IK 会把中文按单字切** | 全文召回形同虚设 |
| 9 | **ES 默认 heap = 内存一半** | 不显式设 `ES_JAVA_OPTS` 能吃 12GB |
| 10 | **Milvus 任务状态不持久**（MinerU 也是） | task_id 要存进 PG，404 就重投；**我们的 DB 才是真相** |
| 11 | **MinerU 默认后端 `hybrid-auto-engine` 会 OOM** | 8GB 显存必须用 `-b pipeline` |
| 12 | **MinerU 容器必须跑 `mineru-api`** | 不是 `mineru-sglang-server`（后者只有 `/generate`，调 `/file_parse` 报 404） |
| 13 | **Milvus 删数据一致性** | Attu 只观测不改数据，否则正本与副本不一致 |
| 14 | **雪花 ID 的 JSON 边界** | HTTP 层必须 string 化（`js_conv="str"`），MQ 层用 int64 —— 不要混淆 |
| 15 | **coze `chunk_type=0` 会静默忽略其他切分字段** | 套用内置默认策略（`size=800` / `separator=\n` / `overlap=10`）。我们保留这个"默认档"语义，但把默认值换成 §D22 的标准档 |
| 16 | **coze `ListDocument` 有权限副作用**（参考，别照抄） | 只要列表里出现**非本人创建**的文档就整体报权限错误，而不是过滤掉 |
| 17 | **coze 的 `code` 类型不统一**（参考） | 多数响应 `code` 是 `i64`，`CreateDocumentResponse.code` 是 **`i32`** —— 我们统一一套 |
| 18 | **coze 的切片启停接口在 OSS 里缺失** | `UpdateSliceRequest.status` 与 `SliceStatus.AuditFailed=1000` 只存在于云端 IDL；我们要做切片启停得自己加字段 |
| 19 | **MinIO 官方镜像已消失**（2026 年的行业变化） | 社区版自 2025-10 转 source-only（停发镜像与预编译二进制）、2026-02 仓库被归档 → `docker.io/minio/*` 与 `quay.io/minio/*` **全部 404**（表现为 `pull access denied ... may require 'docker login'`，**看着像认证问题，其实不是**）。解法：用社区 drop-in fork **`pgsty/minio` + `pgsty/mc`** —— 同环境变量、同 `server` 命令、同 `/data` 磁盘格式，镜像内自带 `mc`。已实测可用（`RELEASE.2026-08-04T00-00-00Z` / mc `RELEASE.2026-09-16T00-00-00Z`） |
| 20 | **gorm/gen 分页必须用 `FindByPage`，不要手写「count + find」两次查询** | 手写两次查询时条件极易不一致（典型症状：`total` 带了 keyword 过滤、列表却没带 → 搜索结果的分页数完全错乱）。`FindByPage(offset, limit)` 内部用**同一个 DO 对象**做 find 与 count，条件天然一致，还带末页优化（`size < limit` 时直接推出 total，省一次 count）。另外两点事实：gen 的 `Do` 方法是**值接收者**（每次调用返回新对象），所以链式调用**不会互相污染**，不存在"要重新起链"这回事；`Count()` 前它会显式 `Offset(-1).Limit(-1)` 清掉分页 |
| 21 | **`deleted_at` 是 `bigint` 毫秒，但生成模型里是 `gorm.DeletedAt`（= `sql.NullTime`）—— 类型不匹配** | 已实测两个故障：① 任何地方调 gen 的 `Delete()`（gorm 软删）→ 会把时间戳串写进 bigint 列 → `ERROR: invalid input syntax for type bigint: "2026-10-12 15:08:00.805" (SQLSTATE 22P02)`；② `Unscoped()` **读整行** → `sql: Scan error ... storing driver.Value type int64 into type *time.Time`。**根因是我们加戏**：coze 原版 `deleted_at` 是 `datetime(3)`，只有 `created_at/updated_at` 是 bigint 毫秒（`opencoze_latest_schema.hcl:1571~1589`）。**已决定不改 DDL**，规避纪律：软删一律用 `Updates(map[string]any{"deleted_at": time.Now().UnixMilli()})`，**禁用 `Delete()`**；需要含已软删的行时只 `Select(ID).Scan(&[]int64)`，**不要读整行** |
| 22 | **删文档收集 `sliceIDs` 必须「先查后删」** | 软删之后默认作用域（`deleted_at IS NULL`）就查不到切片了 —— 实测：软删前查 ID = `[1 2]`，软删后 scoped 查 = `[]` → 事件等于没发 → 向量永久残留。顺序对齐 coze（`knowledge.go:429` 先 `GetDocumentSliceIDs` → `:435` 再 `DeleteDocuments`）。取 ID 用 `Unscoped().Select(ID).Scan(&[]int64)`：带上已软删的切片 ID = 给「历史上丢失的删除事件」免费补一刀（重复删幂等），只查单列又顺带绕开第 21 条的扫描问题。⚠️ `delete_knowledge_data` **没有补偿扫描**（文档行已软删，PG 里看不出副本删没删），所以这一次投递要尽量查全；投递失败则 `return err`（口径同 `CreateDocument`） |
| 23 | **`overlap` 的单位是「百分比」，不是 token 数**（coze 语义，易踩） | 证据：coze 前端 `features/segment-strategys/segment-strategy/custom/index.tsx` 里 `OVERLAP_MAX = 90 / OVERLAP_MIN = 0`，而 `SEGMENT_MIN/MAX = 100/5000` 是 `max_tokens` 的范围 —— 一个是比例、一个是尺寸。⚠️ 所以 `DefaultChunkStrategy()` 必须写 `Overlap: 15`（=15%），**不是 60**：写成 60 会被当成 60% 重叠，实测同一个 780 字小节从 3 片膨胀到 4 片，每片 400 token 里有 240 token 是重复内容（切片数/存储/检索噪声全翻倍）。切片器内部换算：`overlapTokens = MaxTokens × Overlap / 100`（400 × 15% = 60 token） |
| 24 | **`errors.As` 的「指针目标」必须配「指针错误」** | `nonRetryableError` 若用值接收者且 `nonRetryable()` 返回**值**，而 `isNonRetryable` 用 `var target *nonRetryableError` 去 `errors.As` → **恒为 false**（值不能赋给指针，实测确认）。后果链很隐蔽：坏文件（.pdf / 空文件 / 无 uri）→ `handleIndexDocument` 里的判定失效 → **不写 `status=9`/`fail_reason`** → 消息被 NSQ 重投 5 次后静默丢弃 → 补偿扫描 15 分钟后重投 → 再失败 → **每 15 分钟空转一次、永不停止**，而文档永远停在"分片中"。修法：`nonRetryable()` 返回 `&nonRetryableError{...}`。纪律：自定义错误类型一律用指针（定义与返回都用指针），`errors.As` 的目标类型与之一致 |
| 25 | **Milvus 客户端选型：`milvus-sdk-go` 已废弃，但 `client/v2` 对 3.0.2 服务端完全可用（已实测）** | 三个模块现状（2026-10 查 goproxy）：`github.com/milvus-io/milvus-sdk-go/v2` 停更（最新 v2.4.2）；**`github.com/milvus-io/milvus/client/v2` 仍活跃维护（最新 v2.6.5，coze 用的也是这个包）**；`.../client/v3` 才刚出 v3.0.0。DeepWiki / 部分文档说"3.0 必须用 client/v3"——**实测推翻**：`client/v2@v2.6.5` 对 **Milvus 3.0.2** 跑通了「连接 → 建 collection（dense 1024 + sparse）→ 建索引 → 插入（含 sparse 词权重）→ load → dense 检索 → **sparse 检索** → 按表达式删 → drop」全流程。**两个 API 坑**：① 一个 collection 有多个向量字段时 `Search` 必须 `.WithANNSField("dense")`，否则服务端报 `multiple anns_fields exist, please specify a anns_field in search_params`；② **插入 sparse 没有 `WithSparseVectorColumn`**，要走 `WithColumns(column.NewColumnSparseVectors(name, []entity.SparseEmbedding{...}))`（column 包路径 `client/v2/column`），而 sparse 向量本身用 `entity.NewSliceSparseEmbedding(positions []uint32, values []float32)`（**返回两个值**）。索引：dense `index.NewHNSWIndex(entity.COSINE, 16, 200)`、sparse `index.NewSparseInvertedIndex(entity.IP, 0.2)` |
| 26 | **Milvus：schema 里声明了的字段，每次写入都必须带该列数据** | 现象：`upsert N rows into xxx failed,err=fieldSchema(sparse) has no corresponding fieldData pass in: invalid parameter`。M3 只算 dense，`indexToMilvus` 不填 sparse → **所有文档都进不了库**（症状很隐蔽：`EnsureCollection` 成功、collection 建得好好的，但文档停在 `status=0`、日志报 retryable）。coze 之所以没这问题，是因为它的 sparse 字段**只在 embedder 支持 sparse 时才建**（`milvus_manager.go:289`），且插入**永远**带 sparse 列（`milvus_searchstore.go:418`）。**我们的纪律**：schema 一次性建全（M5 直接用），写入时没有 sparse 的行**用空向量占位**——`entity.NewSliceSparseEmbedding([]uint32{}, []float32{})` 合法（SDK 在 `len==0` 时跳过校验），实测 3.0.2 接受「全空 sparse 列」和「混合列（部分行有值）」，覆盖写也 ✅ |
| 27 | **Milvus 按主键删，别拼表达式字符串** | `fmt.Sprintf("id in %v", ids)` 生成的是 Go 切片格式 = **空格分隔**（`id in [36 37 38]`），Milvus 解析器要**逗号** → `cannot parse expression: ... mismatched input '37' expecting {',', ']'}` → 删文档时向量副本**永久残留**（实测：删完再搜仍命中 3 条 = 向量泄漏，且 `delete_knowledge_data` 没有补偿扫描，漏了就是漏了）。coze 的做法：`client.NewDeleteOption(coll).WithInt64IDs(idField, ids)`（`milvus_searchstore.go` 的 `Delete`）。**我们的纪律**：`VectorStore.DeleteByIDs(ctx, coll, []int64)` 走 `WithInt64IDs`，**不再暴露 `DeleteByExpr`**（拼串迟早还会踩：空集 `in []`、负数/大数字面量都是雷） |
| 28 | **ES 写入是「近实时」，`refresh_interval: 10ms` ≠ 写后立即可搜** | 实测：bulk 成功后立刻搜 `重置密码` = **0 条**，**189ms** 后才可见；删除 **70ms** 后才生效（`refresh_interval` 只是"尽量快刷"，不承诺同步）。所以「刚入库 / 刚删完就查」的验证**必须轮询**（50ms 一次、上限十几秒），不要 sleep 一下就判失败，也别急着加 `_refresh` 强刷（coze 也没有）。⚠️ 这是 M4 e2e 第一版探针误报 3 处 FAIL 的根因 |
| 29 | **IK 只能进自建镜像，且版本要精确对齐** | `infinilabs/analysis-ik:8.18.0` 镜像**不存在**（`denied`）；medcl 的 GitHub release v8.18.0 **404**；只有 `https://get.infini.cloud/elasticsearch/analysis-ik/8.18.0` 是 200（4.6MB）→ 用 `bin/elasticsearch-plugin install --batch <url>` 进自建镜像（`docker/es-ik/`）。启动会打 `legacy Security Policy / outbound_network entitlement` 警告，**但插件正常加载**（以 `bin/elasticsearch-plugin list` 为准，别被日志吓到）|
| 30 | **coze 的知识库索引 `text_content` 是裸 `text`**（standard 分析器 → 中文按单字切）| 全文召回形同虚设：它的 `coze_resource` 索引模板反而显式用 `smartcn`，知识库索引漏了。**我们显式写 `analyzer: ik_max_word` + `search_analyzer: ik_smart`**，实测 `_analyze` 出的是词（`中华人民共和国`→`中华人民共和国/中华人民/中华/华人/人民共和国/人民/共和国/共和/国`）而不是单字 |
| 31 | **`number_of_replicas` 单节点必须为 0** | coze 用 1 → 副本永远 unassigned → 集群**一直 `yellow`**（不报错，容易被忽略）；我们 0 → `green` |
| 32 | **ES 响应里的 key 带下划线：`_score` / `_id` / `_source` / `hits.hits`** | 解析结构体 tag 顺手写成 `json:"score"` → **分数恒为 0**：不报错、静默失真（前端比分条全空、归一化基准变 0、`overlap` 看着正常）。抄 tag 时逐个核对下划线 —— 同理 `rerank` 的 `relevance_score`、Milvus 的 `distance` 字段名也都要按各家的原文抄 |
| 33 | **MinerU 的 multipart 字段名是 `files`，不是 `fields`** | 写成 `fields` → FastAPI 找不到必填字段回 **422**；更坑的是当时把 4xx 一律当 `ContentErr`（= 不可重试）→ **文档直接被判死**（`status=9`）。定位手段：临时把 8080 换成抓包服务（dump 出 `Content-Disposition`）才看见 |
| 34 | **MinerU `/file_parse` 的 `results` key 是「去掉扩展名」的文件名** | `dummy.pdf` → `results["dummy"]`。按全名取会取不到，必须再按 stem 兜底 + 最后退化成「唯一那个」 |
| 35 | **MinerU 2.7.6 没有 `/health` 端点** | 只有 `/file_parse`（3.x/4.x 才有 `/health`、`/tasks`）。compose 的 healthcheck 用 `/openapi.json` 探活 |
| 36 | **4xx 不能一律当"内容错误"** | `ContentErr` 的语义是"这文件永远解析不了"→ 判死。而上游忙/并发超限/限流（409/422/429）是**临时的**，必须当可重试错误，否则一次抖动就废掉文档 |
| 37 | **CPU 上的 MinerU 必须串行 + 给足超时** | 实测 1 页约 40 秒，**47 页 ≈ 11 分钟**；并发提交没有收益（吃内存 + 抢核），进程内用 `parseSem` 排队，client 超时放到 30 分钟 |
| 38 | **解析大文档会把 rerank 挤到超时** | 解析期 mineru 占 ~3GB 内存、embedding 容器 CPU 打满 → `timings.rerank=8001ms`（撞 8s 超时）→ 降级回 RRF。功能不坏，但"解析时对话侧不保证精排"要接受 |
| 39 | **审阅分支必须 `return nil`** | 少了这句会继续走 `ReplaceByDocument + FinishChunking`，把刚设的 `status=5`（待审阅）**覆盖回 1**，前端永远看不到「待审阅」。症状：review 行 `status=1` 但 doc `status=1` |
| 40 | **响应壳缺 `data` 会让 `request()` 返回 `undefined`** | 前端 `request()` 统一 `return body.data`；某接口 IDL 只有 `{code,msg,xxx}` 时 `onSuccess` 里读字段会抛错 → **弹窗不关、列表不刷新**（看起来像"点了没反应"）。要么统一 IDL 加 `data`，要么 `onSuccess` 不读返回值 |
| 41 | **eslint 的 `set-state-in-effect` 会拦住"effect 里同步 setState"** | 表单/面板要跟随 props 变化时，用**本地草稿覆盖**模式：`const items = local?.key === cur ? local.items : server`，不要 `useEffect(() => setItems(...))` |
| 42 | **MinerU 官方没有可 pull 的镜像** | 只有 Dockerfile，且默认是 vllm GPU 版。CPU 自建要点：`python:3.11-slim`（Docker Hub 拉不动时用 `docker.m.daocloud.io/library/python:3.11-slim` 再打本地 tag）+ CPU torch 源 + 构建期 `mineru-models-download -s modelscope -m pipeline`（3.3GB，落 `docker/data/mineru/modelscope`） |
| 43 | **MinerU 的 `/output/<uuid>/` 从不清理** | 每次解析都在容器 `/output` 下留一份产物（含切图），长期只涨不降。compose 里给 `mineru` 加 `command:` 覆盖：后台每小时跑一次 `find /output -mindepth 1 -maxdepth 1 -type d -mmin +360 -exec rm -rf {} +`，再 `exec mineru-api --host 0.0.0.0 --port 8000` 保留镜像原 CMD。验证：`docker top minicoze-mineru` 里应能看到 `sleep 3600` 子进程 |
| 44 | **`knowledge_document_review` 要有 `(knowledge_id, uri)` 唯一索引** | 表最早只有普通索引，Upsert 是"先读后写"，事件重投/并发会插出重复行；`GetByURI`（`ORDER BY id DESC`）与 Upsert 探查口径不一致时还会读写到不同行。DDL 补 partial unique index（`WHERE deleted_at IS NULL`）；活库直接 `CREATE UNIQUE INDEX`（建之前先查有没有重复） |
| 45 | **rerank 超时是环境变量，不是硬编码** | `MINICOZE_RERANK_TIMEOUT_SEC`（默认 8s）。解析大文档时 mineru 吃满 CPU 会把 rerank 挤到超时 → 降级 RRF（坑 38）；在 `docker/.env` 调大（如 20）即可，不用改代码 |

---

## 9. 交接检查清单

接手后开工前，请确认：

- [ ] 已读本文档 §0 / §1 / §2（30 秒接手 + 硬边界 + 已锁定决策）
- [ ] 已读 `ROADMAP.md` §4（贯穿全局的五个设计模式）与 `PROJECT_OVERVIEW.md` §3.1 / §5.2
- [ ] `.wslconfig` 已生效（`docker info --format '{{.MemTotal}}'` ≈ 25.7e9）
- [ ] 明确当前进度：**阶段 5 已收工，阶段 6 的 M1 尚未开始**
- [ ] 明确分工：**后端由用户自己写**，assistant 做审查/实测/方案 + 前端
- [ ] 知道 M1 的第一个动作是写 `docker/init/08-knowledge.sql`
- [ ] 知道 DDL 全局约定（`PROJECT_OVERVIEW.md` §5.2）
- [ ] 知道本阶段**保真优先**，不要自行"简化"功能

**开工顺序建议**：

```
08-knowledge.sql            ← 4 张表，先跑通建表
  → gorm/gen 生成 PO/Query
  → idl/knowledge/*.thrift  ← 先写 M1 的 10 个接口
  → hz 生成骨架
  → domain/knowledge/       ← entity → repository → dal → service
  → application/knowledge/  ← init + 装配
  → handler 绑定
  → 前端 service/knowledge.ts 对齐（spaceId 改 string）
  → 端到端验收：上传 .md → MinIO + PG 可查
```
