import { get, post, request } from './http';
import type {
  ChunkStrategy,
  DocumentInfo,
  DocumentListData,
  DocumentSource,
  DocumentStatus,
  FormatType,
  KnowledgeInfo,
  ParsingStrategy,
  SliceListData,
  SourceType,
} from './types';

/** 知识库格式 → 展示文案 */
export const FORMAT_TYPE_TEXT: Record<FormatType, string> = {
  0: '文本',
  1: '表格',
  2: '图片',
  3: '数据库',
};

/** 文档状态 → 展示文案与颜色（对齐 IDL 的对外状态：内部 -1/0/4 已由后端压成 0） */
export const DOC_STATUS_TEXT: Record<DocumentStatus, { label: string; color: string }> = {
  0: { label: '处理中', color: 'processing' },
  1: { label: '已生效', color: 'success' },
  2: { label: '已停用', color: 'default' },
  3: { label: '已删除', color: 'default' },
  9: { label: '失败', color: 'error' },
};

export const knowledgeApi = {
  // ---------- 知识库 ----------

  /** 列表。space_id 是雪花 ID，必须按 string 传（IDL 标了 js_conv） */
  list: (spaceId: string, keyword?: string) =>
    get<KnowledgeInfo[]>(
      `/knowledge/list?space_id=${encodeURIComponent(spaceId)}` +
        (keyword ? `&keyword=${encodeURIComponent(keyword)}` : ''),
    ),

  detail: (knowledgeId: number) =>
    get<KnowledgeInfo>(`/knowledge/detail?knowledge_id=${knowledgeId}`),

  create: (payload: {
    space_id: string;
    name: string;
    description?: string;
    icon_uri?: string;
    format_type?: FormatType;
  }) => post<KnowledgeInfo>('/knowledge/create', payload),

  /** 局部更新：只传要改的字段（不传 = 不动） */
  update: (payload: {
    knowledge_id: number;
    name?: string;
    description?: string;
    icon_uri?: string;
    status?: number;
  }) => post<KnowledgeInfo>('/knowledge/update', payload),

  remove: (knowledgeId: number) => post<null>('/knowledge/delete', { knowledge_id: knowledgeId }),

  // ---------- 文档 ----------

  docs: (knowledgeId: number, params?: { page?: number; size?: number; keyword?: string }) => {
    const q = new URLSearchParams({ knowledge_id: String(knowledgeId) });
    if (params?.page) q.set('page', String(params.page));
    if (params?.size) q.set('size', String(params.size));
    if (params?.keyword) q.set('keyword', params.keyword);
    return get<DocumentListData>(`/knowledge/document/list?${q.toString()}`);
  },

  /** 创建文档：source 里给 uri（已上传的文件）或 custom_content（粘贴文本），二选一 */
  createDoc: (payload: {
    knowledge_id: number;
    name: string;
    file_extension?: string;
    source_type?: SourceType;
    source: DocumentSource;
    parsing_strategy?: ParsingStrategy;
    chunk_strategy?: ChunkStrategy;
  }) => post<DocumentInfo>('/knowledge/document/create', payload),

  /**
   * 上传文件（multipart/form-data，字段名固定 file）。
   *
   * ⚠️ 不要手动设 Content-Type —— 要让浏览器自己补 multipart boundary。
   * 这里刻意用 request 传原生 body（http.ts 在没传 json 时不会加 Content-Type）。
   *
   * 拿到返回的 uri 后再调 createDoc —— 两段式，与 coze 一致。
   */
  uploadFile: (knowledgeId: number, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{ uri: string; size: number; file_extension: string }>(
      `/knowledge/document/upload?knowledge_id=${knowledgeId}`,
      { method: 'POST', body: form },
    );
  },

  updateDoc: (payload: { document_id: number; name?: string }) =>
    post<DocumentInfo>('/knowledge/document/update', payload),

  removeDoc: (documentId: number) =>
    post<null>('/knowledge/document/delete', { document_id: documentId }),

  // ---------- 切片 ----------

  slices: (documentId: number, params?: { page?: number; size?: number }) => {
    const q = new URLSearchParams({ document_id: String(documentId) });
    if (params?.page) q.set('page', String(params.page));
    if (params?.size) q.set('size', String(params.size));
    return get<SliceListData>(`/knowledge/slice/list?${q.toString()}`);
  },
};
