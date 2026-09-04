import { http } from 'msw';
import { db } from '../data';
import { fail, ok } from '../helpers';
import type {
  Knowledge,
  KnowledgeChunk,
  KnowledgeDoc,
  SearchHit,
  SegmentConfig,
} from '@/service/types';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

/** 内存态文档/分片（知识库主表在 db.knowledges，文档分片挂在这里便于增删） */
export const knowledgeDocs: KnowledgeDoc[] = [];
export const knowledgeChunks: KnowledgeChunk[] = [];

function chunkContent(content: string, config?: SegmentConfig): string[] {
  const clean = content.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const maxLen = Math.max(20, Math.min(500, config?.max_length ?? 60));
  const delimiter = config?.delimiter ?? '';
  const overlap = Math.max(0, Math.min(maxLen - 1, config?.overlap ?? 0));
  const chunks: string[] = [];
  if (delimiter) {
    // 自定义分隔符切分，超长段再按 max_length 滑窗
    for (const seg of clean.split(delimiter)) {
      if (!seg.trim()) continue;
      if (seg.length <= maxLen) {
        chunks.push(seg.trim());
      } else {
        for (let i = 0; i < seg.length; i += maxLen - overlap) {
          chunks.push(seg.slice(i, i + maxLen).trim());
        }
      }
    }
    return chunks;
  }
  for (let i = 0; i < clean.length; i += maxLen - overlap) {
    chunks.push(clean.slice(i, i + maxLen).trim());
  }
  return chunks;
}

function addDoc(
  knowledgeId: number,
  name: string,
  content: string,
  segmentConfig?: SegmentConfig,
): KnowledgeDoc {
  const kb = db.knowledges.find((k) => k.knowledge_id === knowledgeId);
  const chunks = chunkContent(content, segmentConfig ?? kb?.segment_config);
  const doc: KnowledgeDoc = {
    doc_id: Math.max(0, ...knowledgeDocs.map((d) => d.doc_id)) + 1,
    knowledge_id: knowledgeId,
    name,
    chunk_count: chunks.length,
    status: 'completed',
    size: `${Math.max(1, Math.round(content.length / 1024))}KB`,
    created_at: Date.now(),
  };
  knowledgeDocs.push(doc);
  chunks.forEach((text, i) => {
    knowledgeChunks.push({
      chunk_id: knowledgeChunks.length + 1 + i,
      doc_id: doc.doc_id,
      content: text,
      enabled: true,
    });
  });
  return doc;
}

function refreshCounts() {
  for (const k of db.knowledges) {
    const docs = knowledgeDocs.filter((d) => d.knowledge_id === k.knowledge_id);
    k.doc_count = docs.length;
    k.chunk_count = knowledgeChunks.filter((c) =>
      docs.some((d) => d.doc_id === c.doc_id),
    ).length;
    k.updated_at = Date.now();
  }
}

// ---------- 种子数据 ----------
db.knowledges.push(
  {
    knowledge_id: 1,
    space_id: 1,
    name: '产品手册',
    description: 'MiniCoze 产品使用手册',
    type: 'text',
    segment_config: { delimiter: '', max_length: 60, overlap: 0 },
    doc_count: 0,
    chunk_count: 0,
    created_at: now - 5 * DAY,
    updated_at: now - 2 * DAY,
  },
  {
    knowledge_id: 2,
    space_id: 1,
    name: '常见问题库',
    description: '客服 FAQ 语料',
    type: 'text',
    segment_config: { delimiter: '问：', max_length: 120, overlap: 10 },
    doc_count: 0,
    chunk_count: 0,
    created_at: now - 4 * DAY,
    updated_at: now - 1 * DAY,
  },
);

addDoc(
  1,
  '快速开始.pdf',
  'MiniCoze 是一个 AI 智能体开发平台。创建智能体只需三步：第一步在工作空间点击创建智能体，填写名称与描述；第二步在编排页配置人设与回复逻辑，选择已启用的模型，挂载插件、工作流或知识库等技能；第三步点击发布，即可通过 API 调用或在调试面板中验证效果。智能体支持流式输出，Markdown 渲染与上下文多轮对话。',
);
addDoc(
  1,
  '知识库指南.docx',
  '知识库用于为智能体提供私有语料检索能力（RAG）。支持文本与表格两种类型，上传文档后系统会自动分段并向量化索引。检索测试面板可以输入查询语句验证召回效果，返回片段按相关度打分排序。建议每段控制在 60 到 500 字之间，分段越贴合语义，召回越准确。',
);
addDoc(
  1,
  '工作流手册.pdf',
  '工作流通过可视化画布编排复杂业务流程。画布提供开始、结束、大模型、插件、条件分支、代码、知识库检索、数据库八种核心节点。节点之间通过连线传递数据，上游节点的输出可以在下游节点的配置中以变量形式引用。试运行面板支持逐节点查看输入输出，发布后可在智能体技能中挂载整个工作流。',
);
addDoc(
  2,
  'FAQ.txt',
  '问：如何添加模型？答：进入模型服务页面，点击添加模型，填写供应商、BaseURL 与 API Key 后启用即可。问：智能体为什么不能选择模型？答：请检查模型服务页中该模型是否已启用，只有启用状态的模型才会出现在编排页。问：如何删除智能体？答：在工作空间卡片上点击删除按钮，删除后不可恢复。',
);

refreshCounts();

function findKnowledge(id: number): Knowledge | undefined {
  return db.knowledges.find((k) => k.knowledge_id === id);
}

function searchDocs(content: string, query: string): number {
  const q = query.trim();
  if (!q) return 0.3;
  const terms = q.split(/\s+/);
  let hits = 0;
  for (const t of terms) {
    if (t && content.includes(t)) hits += 1;
  }
  const base = hits / terms.length;
  return Math.min(0.99, 0.35 + base * 0.6);
}

export const knowledgeHandlers = [
  http.get('/api/knowledge/list', ({ request }) => {
    const spaceId = Number(
      new URL(request.url).searchParams.get('space_id') ?? 1,
    );
    refreshCounts();
    return ok(
      db.knowledges
        .filter((k) => k.space_id === spaceId)
        .sort((a, b) => b.updated_at - a.updated_at),
    );
  }),

  http.get('/api/knowledge/detail', ({ request }) => {
    const id = Number(new URL(request.url).searchParams.get('knowledge_id'));
    const kb = findKnowledge(id);
    if (!kb) return fail(40420, '知识库不存在');
    return ok(kb);
  }),

  http.post('/api/knowledge/create', async ({ request }) => {
    const body = (await request.json()) as {
      space_id?: number;
      name?: string;
      description?: string;
      type?: 'text' | 'table';
      segment_config?: SegmentConfig;
    };
    const name = (body.name ?? '').trim();
    if (!name) return fail(40001, '知识库名称不能为空');

    const kb: Knowledge = {
      knowledge_id:
        Math.max(0, ...db.knowledges.map((k) => k.knowledge_id)) + 1,
      space_id: body.space_id ?? 1,
      name,
      description: body.description ?? '',
      type: body.type ?? 'text',
      segment_config: body.segment_config ?? {
        delimiter: '',
        max_length: 60,
        overlap: 0,
      },
      doc_count: 0,
      chunk_count: 0,
      created_at: Date.now(),
      updated_at: Date.now(),
    };
    db.knowledges.push(kb);
    return ok(kb);
  }),

  http.post('/api/knowledge/delete', async ({ request }) => {
    const body = (await request.json()) as { knowledge_id?: number };
    const idx = db.knowledges.findIndex(
      (k) => k.knowledge_id === Number(body.knowledge_id),
    );
    if (idx < 0) return fail(40420, '知识库不存在');
    const docs = knowledgeDocs.filter(
      (d) => d.knowledge_id === Number(body.knowledge_id),
    );
    for (const d of docs) {
      const ci = knowledgeChunks.findIndex((c) => c.doc_id === d.doc_id);
      while (ci >= 0) {
        knowledgeChunks.splice(ci, 1);
        const next = knowledgeChunks.findIndex((c) => c.doc_id === d.doc_id);
        if (next < 0) break;
      }
    }
    db.knowledges.splice(idx, 1);
    return ok(null);
  }),

  http.get('/api/knowledge/docs', ({ request }) => {
    const id = Number(new URL(request.url).searchParams.get('knowledge_id'));
    return ok(
      knowledgeDocs
        .filter((d) => d.knowledge_id === id)
        .sort((a, b) => b.created_at - a.created_at),
    );
  }),

  http.post('/api/knowledge/doc/upload', async ({ request }) => {
    const body = (await request.json()) as {
      knowledge_id?: number;
      name?: string;
      content?: string;
    };
    const kb = findKnowledge(Number(body.knowledge_id));
    if (!kb) return fail(40420, '知识库不存在');
    if (!body.content?.trim()) return fail(40001, '文档内容不能为空');
    let name =
      body.name?.trim() || `文档 ${new Date().toLocaleDateString('zh-CN')}`;
    let content = body.content;
    // 网页链接导入:mock 生成该 URL 的模拟内容
    if (/^https?:\/\//.test(name)) {
      content = `【网页导入】${name} 的正文内容(模拟抓取)。本页面介绍了产品功能、使用方法与常见问题,内容已自动分段并索引,用于验证链接导入流程。`;
      name = new URL(name).hostname + '.html';
    }
    const doc = addDoc(kb.knowledge_id, name, content, kb.segment_config);
    refreshCounts();
    return ok(doc);
  }),

  http.post('/api/knowledge/doc/delete', async ({ request }) => {
    const body = (await request.json()) as { doc_id?: number };
    const docId = Number(body.doc_id);
    const idx = knowledgeDocs.findIndex((d) => d.doc_id === docId);
    if (idx < 0) return fail(40421, '文档不存在');
    knowledgeDocs.splice(idx, 1);
    for (let i = knowledgeChunks.length - 1; i >= 0; i--) {
      if (knowledgeChunks[i].doc_id === docId) knowledgeChunks.splice(i, 1);
    }
    refreshCounts();
    return ok(null);
  }),

  http.get('/api/knowledge/chunks', ({ request }) => {
    const docId = Number(new URL(request.url).searchParams.get('doc_id'));
    return ok(knowledgeChunks.filter((c) => c.doc_id === docId));
  }),

  http.post('/api/knowledge/chunk/toggle', async ({ request }) => {
    const body = (await request.json()) as {
      chunk_id?: number;
      enabled?: boolean;
    };
    const chunk = knowledgeChunks.find(
      (c) => c.chunk_id === Number(body.chunk_id),
    );
    if (!chunk) return fail(40422, '分段不存在');
    chunk.enabled = Boolean(body.enabled);
    return ok(chunk);
  }),

  http.post('/api/knowledge/search', async ({ request }) => {
    const body = (await request.json()) as {
      knowledge_id?: number;
      query?: string;
      top_k?: number;
      min_score?: number;
    };
    const kb = findKnowledge(Number(body.knowledge_id));
    if (!kb) return fail(40420, '知识库不存在');
    const query = body.query ?? '';
    const topK = Math.max(1, Math.min(20, Number(body.top_k) || 5));
    const minScore = Math.max(0, Math.min(1, Number(body.min_score) || 0));

    const docs = knowledgeDocs.filter(
      (d) => d.knowledge_id === kb.knowledge_id,
    );
    const hits: SearchHit[] = [];
    for (const doc of docs) {
      const chunks = knowledgeChunks.filter(
        (c) => c.doc_id === doc.doc_id && c.enabled,
      );
      for (const chunk of chunks) {
        hits.push({
          chunk_id: chunk.chunk_id,
          doc_name: doc.name,
          content: chunk.content,
          score: searchDocs(chunk.content, query),
        });
      }
    }
    hits.sort((a, b) => b.score - a.score);
    return ok(hits.filter((h) => h.score >= minScore).slice(0, topK));
  }),
];
