# AGENTS.md — AI 协作入口

> 给 AI Agent 的入口说明。人类读者请看 `PROJECT_OVERVIEW.md`。

## 按顺序读这三份

| # | 文件 | 作用 |
| --- | --- | --- |
| 1 | `PROJECT_OVERVIEW.md` | 项目是什么 · 四层架构 · IDL→代码生成流程 · DDL 全局约定 · 接口总表 |
| 2 | `ROADMAP.md` | 11 个阶段的划分、依赖与进度（**阶段状态的唯一事实来源**） |
| 3 | **`docs/knowledge/PLAN.md`** | **当前阶段（阶段 6 · 知识库）的完整交接文档**：设计 + 事件契约 + 里程碑拆解 |

## 当前状态（2026-10-16）

- 阶段 0~5 已完成（用户空间 / 模型 / 对话 / 智能体含三态发布 / 插件与工具）
- **阶段 6（知识库）进行中：M1 ✅ / M2 ✅ / M3 ✅ / M4 ✅ 均已端到端验收** →
  下一步 **M5 = sparse 三路 + RRF + 召回对比视图**（不引入新中间件）
- **M4 = Elasticsearch 8.18 + IK（自建镜像 `docker/es-ik/`）+ BM25 + 两路 RRF ✅**：
  容器 healthy、集群 `green`、常驻 1.606 GiB；索引名与 Milvus collection 同名 `minicoze_<kid>`；
  验收 = `probe/m4e2e`（41 ✅，含 IK 对照 `ik_smart[重置 密码]` vs `standard[重 置 密 码]`）+
  老文档补 ES 副本 `probe/m4backfill`（PG 14 = ES 14 逐条对齐）+ 客户端层 `fixprobe/es`（21 ✅）
- 已就绪中间件（全部 healthy）：postgres / redis / MinIO / NSQ×3 / etcd · Milvus 3.0.2 · Attu ·
  BGE-M3 embedding 服务(8090，启动预热已加) · **Elasticsearch 8.18.0 + analysis-ik 8.18.0**
- 前端：知识库详情页 = `[文档] [召回测试]` 两个 Tab；召回测试含 SCORE 比分条、
  **两路重叠分段条（双路都命中/仅向量/仅全文）+ 卡片来源标签（向量/全文）+ 路由切换（RRF/BM25/dense）+ BM25 空路提示**、
  单击卡片看切片全文、勾选最多 3 条并排对比、窄屏堆叠、查询历史本地留存
- 环境：`.wslconfig` 已生效（`docker info` MemTotal ≈ 25.2GB）；`vm.max_map_count = 262144`（ES 前提，已达标）
- 阶段 6 的收尾状态与 M4 验收记录：`docs/knowledge/PLAN.md` §7.5 与 §5 的 M4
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
