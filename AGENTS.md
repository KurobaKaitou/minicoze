# AGENTS.md — AI 协作入口

> 给 AI Agent 的入口说明。人类读者请看 `PROJECT_OVERVIEW.md`。

## 按顺序读这三份

| # | 文件 | 作用 |
| --- | --- | --- |
| 1 | `PROJECT_OVERVIEW.md` | 项目是什么 · 四层架构 · IDL→代码生成流程 · DDL 全局约定 · 接口总表 |
| 2 | `ROADMAP.md` | 11 个阶段的划分、依赖与进度（**阶段状态的唯一事实来源**） |
| 3 | **`docs/knowledge/PLAN.md`** | **当前阶段（阶段 6 · 知识库）的完整交接文档**：设计 + 事件契约 + 里程碑拆解 |

## 当前状态（2026-10-27）

- 阶段 0~6 **全部完成**（用户空间 / 模型 / 对话 / 智能体含三态发布 / 插件与工具 / **知识库 RAG**）
- **阶段 6（知识库）已收尾**：M1~M5 + RAG 接入对话 + 切片管理 + Rerank 精排 + 预切片审阅 + MinerU，
  全部端到端验收 → `docs/knowledge/PLAN.md` §5 与 §7.5
- 核心链路：解析（builtin / **MinerU**）→ 切片 → BGE-M3 dense+sparse 写 Milvus ∥ BM25 写 ES →
  三路 RRF → **rerank 精排（阈值 0.3）** → 注入对话（**0 条命中就不注入、不落卡片、不推事件**）
- 已就绪中间件（9 个，全部 healthy）：postgres / redis / MinIO / NSQ×3 / etcd · Milvus 3.0.2 · Attu ·
  embedding 服务(8090，dense + sparse + **rerank**) · Elasticsearch 8.18 + IK · **MinerU 2.7.6(8080)**
- 知识库详情页 3 个 Tab：`[文档] [切片] [召回测试]`；召回测试支持 4 路切换
  （RRF / BM25 / dense / **rerank 精排**）、SCORE 比分条、重叠分段条、卡片来源标签、单击看全文、最多 3 条并排对比
- 环境：`.wslconfig` 已生效（MemTotal ≈ 25.2GB）；解析大 PDF 时 MinerU 占 ~3GB、把 CPU 打满，
  rerank 可能被挤到 8s 超时并降级 RRF（功能不坏，只是不保证精排）
- 下一步：**阶段 7（Agent Database）**；进阶段 7 前建议清掉 `ROADMAP.md` §7 的两项
  （插件唯一约束映射、recovery 中间件）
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
