-- 首次建库时由 postgres 官方入口脚本自动执行
-- 提前启用 pgvector：M4 知识库阶段存 embedding、做向量召回直接可用
CREATE EXTENSION IF NOT EXISTS vector;
