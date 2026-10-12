# AGENTS.md — AI 协作入口

> 给 AI Agent 的入口说明。人类读者请看 `PROJECT_OVERVIEW.md`。

## 按顺序读这三份

| # | 文件 | 作用 |
| --- | --- | --- |
| 1 | `PROJECT_OVERVIEW.md` | 项目是什么 · 四层架构 · IDL→代码生成流程 · DDL 全局约定 · 接口总表 |
| 2 | `ROADMAP.md` | 11 个阶段的划分、依赖与进度（**阶段状态的唯一事实来源**） |
| 3 | **`docs/knowledge/PLAN.md`** | **当前阶段（阶段 6 · 知识库）的完整交接文档**：设计 + 事件契约 + 里程碑拆解 |

## 当前状态（2026-09-29）

- 阶段 0~5 已完成（用户空间 / 模型 / 对话 / 智能体含三态发布 / 插件与工具）
- **阶段 6（知识库）计划已定稿，代码尚未开始**
- 下一步：`docs/knowledge/PLAN.md` §5 的 **M1** —— `docker/init/08-knowledge.sql` **已落盘**（4 张表，语法已用 BEGIN/ROLLBACK 验证过，待你正式执行），接着跑 `gorm/gen` 生成 PO/Query
- 工作区未提交改动：`AGENTS.md`、`docs/`、`ROADMAP.md`、`PROJECT_OVERVIEW.md`、`docker/init/08-knowledge.sql`（纯文档 + DDL，无代码改动）
- 尚未生效的环境改动：`C:\Users\Kid\.wslconfig` 已写入（`memory=24GB`），**需 `wsl --shutdown` 才生效**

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
