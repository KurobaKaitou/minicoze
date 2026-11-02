import { get, post, request } from './http';
import type {
  ChunkStrategy,
  DebugRetrieveData,
  DocumentInfo,
  DocumentListData,
  DocumentSource,
  DocumentStatus,
  FormatType,
  KnowledgeInfo,
  ParsingStrategy,
  DocumentReviewData,
  PreSliceInfo,
  SliceInfo,
  SliceListData,
  SourceType,
  StatusTone,
} from './types';

/** 知识库格式 → 展示文案 */
export const FORMAT_TYPE_TEXT: Record<FormatType, string> = {
  0: '文本',
  1: '表格',
  2: '图片',
  3: '数据库',
};

/**
 * 文档状态 → 展示文案与状态标签语义色（StatusTone）。
 *
 * ⚠️ 4 / -1 是后端的**内部**状态（Chunking / Init）：契约上应该压成 0，
 * 但列表接口目前直接返回了它们 —— 这里一并映射成「处理中」，UI 上不出现裸数字。
 */
export const DOC_STATUS_TEXT: Record<DocumentStatus, { label: string; tone: StatusTone }> = {
  0: { label: '处理中', tone: 'info' },
  [-1]: { label: '处理中', tone: 'info' },
  1: { label: '已生效', tone: 'success' },
  2: { label: '已停用', tone: 'neutral' },
  3: { label: '已删除', tone: 'neutral' },
  4: { label: '处理中', tone: 'info' },
  5: { label: '待审阅', tone: 'warning' },
  9: { label: '失败', tone: 'error' },
};

/** 取状态的展示元信息：契约外的值也不让它变成裸数字 */
export function docStatusMeta(status: number): { label: string; tone: StatusTone } {
  const meta = (DOC_STATUS_TEXT as Record<number, { label: string; tone: StatusTone } | undefined>)[
    status
  ];
  return meta ?? { label: `未知状态（${status}）`, tone: 'neutral' };
}

/**
 * 是否「还没落定」—— 列表要不要轮询看它。
 * 含后端尚未对外映射的内部状态：4 Chunking / -1 Init。
 */
export function isDocPending(status: number): boolean {
  return status === 0 || status === 4 || status === -1;
}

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

  /**
   * 重新解析 + 重新切片（也用来重试失败文档）。
   * 后端会重新入队，文档状态回到「处理中」；不属于该库 / 没有原件的会被跳过。
   */
  resegmentDocs: (knowledgeId: number, documentIds: number[]) =>
    post<{ document_ids: number[] }>('/knowledge/document/resegment', {
      knowledge_id: knowledgeId,
      document_ids: documentIds,
    }),

  // ---------- 切片 ----------

  slices: (documentId: number, params?: { page?: number; size?: number }) => {
    const q = new URLSearchParams({ document_id: String(documentId) });
    if (params?.page) q.set('page', String(params.page));
    if (params?.size) q.set('size', String(params.size));
    return get<SliceListData>(`/knowledge/slice/list?${q.toString()}`);
  },

  /**
   * 手工新增一条切片。
   * 后端落库后投 index_slice 异步灌索引，所以返回的 status 先是 0（处理中），
   * 事件消费完才变 1（生效）—— 前端刷新列表就能看到。
   */
  createSlice: (payload: {
    document_id: number;
    content: string;
    heading_path?: string;
  }) => post<{ slice: SliceInfo }>('/knowledge/slice/create', payload),

  /** 改正文/标题路径：同样走异步重建索引 */
  updateSlice: (payload: {
    slice_id: number;
    content: string;
    heading_path?: string;
  }) => post<{ slice: SliceInfo }>('/knowledge/slice/update', payload),

  /** 删切片：软删 PG，索引副本由 delete_knowledge_data 事件清（有几秒可见延迟） */
  deleteSlice: (sliceId: number) =>
    post<null>('/knowledge/slice/delete', { slice_id: sliceId }),

  // ---------- 预切片审阅（M6） ----------

  /** 取回预切片：解析+切分已完成、还没入库的那一版（文档 status=5 时可审） */
  getDocumentReview: (documentId: number) =>
    get<DocumentReviewData>(
      `/knowledge/document/review?document_id=${documentId}`,
    ),

  /**
   * 确认审阅：把（用户改过的）预切片正式入库并建索引。
   * slices 传空数组 = 按后端上次保存的 JSON 原样入库。
   * 返回的是实际入库条数（空正文会被后端跳过）。
   */
  confirmDocumentReview: (documentId: number, slices: PreSliceInfo[]) =>
    post<{ slice_count: number }>('/knowledge/document/review/confirm', {
      document_id: documentId,
      slices,
    }),

  // ---------- 检索测试（M3：dense 一路；M4 起多路 + RRF 融合） ----------

  /**
   * 走完整检索链路：向量化 → 向量检索 → 回 PG 取正文。
   * 返回各路命中 + 融合结果 + 各阶段耗时，供「检索测试」抽屉展示。
   */
  debugRetrieve: (payload: {
    knowledge_id: number;
    query: string;
    top_k?: number;
    routes?: string[];
  }) => post<DebugRetrieveData>('/knowledge/debug/retrieve', payload),
};
