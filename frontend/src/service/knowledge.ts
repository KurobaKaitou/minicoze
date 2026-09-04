import { get, post } from './http';
import type {
  Knowledge,
  KnowledgeChunk,
  KnowledgeDoc,
  SearchHit,
  SegmentConfig,
} from './types';

export const knowledgeApi = {
  list: (spaceId: number) =>
    get<Knowledge[]>(`/knowledge/list?space_id=${spaceId}`),
  detail: (knowledgeId: number) =>
    get<Knowledge>(`/knowledge/detail?knowledge_id=${knowledgeId}`),
  create: (payload: {
    space_id: number;
    name: string;
    description: string;
    type: 'text' | 'table';
    segment_config: SegmentConfig;
  }) => post<Knowledge>('/knowledge/create', payload),
  remove: (knowledgeId: number) =>
    post<null>('/knowledge/delete', { knowledge_id: knowledgeId }),

  docs: (knowledgeId: number) =>
    get<KnowledgeDoc[]>(`/knowledge/docs?knowledge_id=${knowledgeId}`),
  /** mock 上传：传入文本内容即可生成文档并分片索引 */
  uploadDoc: (payload: {
    knowledge_id: number;
    name: string;
    content: string;
  }) => post<KnowledgeDoc>('/knowledge/doc/upload', payload),
  removeDoc: (docId: number) =>
    post<null>('/knowledge/doc/delete', { doc_id: docId }),

  chunks: (docId: number) =>
    get<KnowledgeChunk[]>(`/knowledge/chunks?doc_id=${docId}`),
  toggleChunk: (chunkId: number, enabled: boolean) =>
    post<KnowledgeChunk>('/knowledge/chunk/toggle', {
      chunk_id: chunkId,
      enabled,
    }),

  /** 检索测试（hit testing，对应后端 pgvector 召回） */
  search: (payload: {
    knowledge_id: number;
    query: string;
    top_k: number;
    min_score: number;
  }) => post<SearchHit[]>('/knowledge/search', payload),
};
