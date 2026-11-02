import { useState } from 'react';
import { Modal } from 'antd';
import { BookOutlined, DownOutlined, RightOutlined } from '@ant-design/icons';
import { StatusTag } from '@/components/StatusTag';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { KnowledgeCitation, KnowledgeRecall } from '@/service/types';

/**
 * 知识库召回卡片（回滚版：独立卡片，不并入过程链）。
 *
 * 和工具调用同族的「过程卡片」：不是模型说的话，所以不套气泡、默认折叠。
 * 数据两个来源（结构已归一化，见 chat.ts 的 toKnowledgeRecall）：
 *   - 流式：conversation.knowledge.recall 事件（答案之前就到）
 *   - 历史：message_type='knowledge' 的消息 content（JSON）
 */

function docName(c: KnowledgeCitation): string {
  return c.DocumentName || `文档 ${c.DocumentID}`;
}

function totalMs(timings: Record<string, number> | undefined): number {
  if (!timings) return 0;
  return Object.values(timings).reduce(
    (n, v) => n + (Number.isFinite(v) ? v : 0),
    0,
  );
}

function preview(s: string): string {
  const flat = (s ?? '').replace(/\s+/g, ' ').trim();
  const r = Array.from(flat);
  return r.length <= 90 ? flat : `${r.slice(0, 90).join('')}…`;
}

function ScoreBar({ value }: { value: number }) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <span className="mc-kb-score" title={`score ${value.toFixed(4)}`}>
      <span className="mc-kb-score-track">
        <span className="mc-kb-score-fill" style={{ width: `${pct}%` }} />
      </span>
      <span className="mc-kb-score-value">{value.toFixed(2)}</span>
    </span>
  );
}

/** 切片详情弹窗（卡片点条目、正文点 [n] 都走这一个） */
export function CitationModal({
  citation,
  onClose,
}: {
  citation: KnowledgeCitation | null;
  onClose: () => void;
}) {
  return (
    <Modal
      open={!!citation}
      onCancel={onClose}
      footer={null}
      centered
      width={760}
      destroyOnHidden
      title={citation ? `[${citation.Index}] ${docName(citation)}` : '切片'}
    >
      {citation ? (
        <div className="mc-kb-detail">
          <div className="mc-kb-detail-meta">
            <ScoreBar value={citation.Score} />
            <span className="mc-kb-meta">slice {citation.SliceID}</span>
          </div>
          <div className="mc-kb-md">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>
              {citation.Content || ''}
            </ReactMarkdown>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

export function KnowledgeRecallCard({ recall }: { recall: KnowledgeRecall }) {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<KnowledgeCitation | null>(null);

  const citations = recall.citations ?? [];
  const degraded = recall.degraded ?? [];
  const failed = recall.status_code !== 0;
  const cost = totalMs(recall.timings_ms);

  const headTitle = failed
    ? '知识库召回失败'
    : citations.length === 0
      ? '知识库召回 · 未命中'
      : `知识库召回 · ${citations.length} 条`;

  return (
    <div className={`mc-kb${failed ? ' mc-kb-error' : ''}`}>
      <button
        type="button"
        className="mc-kb-head"
        onClick={() => setOpen((v) => !v)}
      >
        <BookOutlined className="mc-kb-icon" />
        <span className="mc-kb-title">{headTitle}</span>
        {cost > 0 ? <span className="mc-kb-meta">{cost}ms</span> : null}
        {degraded.length > 0 ? (
          <StatusTag tone="warning">{degraded.length} 个库跳过</StatusTag>
        ) : null}
        <span className="mc-kb-toggle">
          {open ? <DownOutlined /> : <RightOutlined />}
        </span>
      </button>

      {open && citations.length > 0 ? (
        <div className="mc-kb-list">
          {citations.map((c) => (
            <button
              key={`${c.SliceID}-${c.Index}`}
              type="button"
              className="mc-kb-item"
              onClick={() => setDetail(c)}
              title="查看切片全文"
            >
              <span className="mc-kb-index">[{c.Index}]</span>
              <span className="mc-kb-doc">{docName(c)}</span>
              <ScoreBar value={c.Score} />
              <span className="mc-kb-preview">{preview(c.Content)}</span>
            </button>
          ))}
        </div>
      ) : null}

      {open && citations.length === 0 ? (
        <div className="mc-kb-empty">
          {failed
            ? '检索失败 —— 本轮已降级成普通回答，回答里不会有引用'
            : '知识库里没有命中内容 —— 换个问法，或确认文档已经「已生效」'}
        </div>
      ) : null}

      <CitationModal citation={detail} onClose={() => setDetail(null)} />
    </div>
  );
}

export default KnowledgeRecallCard;
