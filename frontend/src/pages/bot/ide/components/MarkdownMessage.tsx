import { useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { KnowledgeCitation } from '@/service/types';
import { CitationModal } from './KnowledgeRecallCard';

/**
 * 聊天消息 Markdown 渲染：GFM 表格 + @ant-design/x 代码高亮。
 * 行内 code 走原生样式；代码块交给 CodeHighlighter（带语言标签与主题）。
 *
 * 传了 citations 才会把正文里的 [n] 变成上标徽标（对应第 n 条召回切片）：
 * 模型按提示在句末标注编号，这里把它渲染成可点的小徽标。
 * 不传就完全按原样渲染 —— 思考过程、欢迎语等地方不受影响。
 */

/**
 * 把正文里的 [n] 改写成指向切片详情的链接（后续在 a 组件里接管渲染）。
 *
 * 两条规矩：
 *   1. 代码里不动：代码块 / 行内 code 里的 [1] 是代码，不是引用
 *   2. 编号形状的方括号一律改写成受控链接：本轮召回里没有这个编号的，
 *      渲染成「失效徽标」而不是留个裸的 [3] 在正文里（那看起来像排版事故）
 */
function linkCitations(src: string): string {
  const parts = src.split(/(```[\s\S]*?```|`[^`\n]*`)/g);
  return parts
    .map((part, i) => {
      // split 带捕获组：奇数下标是代码片段，原样返回
      if (i % 2 === 1) return part;
      // 只认「引用形状」：方括号里 1~2 位数字，且后面不紧跟 ( （那是 markdown 链接）
      return part.replace(
        /\[(\d{1,2})\](?=\s|$|[^\w(])/g,
        (whole, num: string) =>
          Number(num) >= 1 ? `[${num}](#mc-cite-${num})` : whole,
      );
    })
    .join('');
}

export function MarkdownMessage({
  content,
  citations,
  onCitationClick,
}: {
  content: string;
  /** 本轮召回的切片：给了才把 [n] 变成引用徽标 */
  citations?: KnowledgeCitation[];
  /** 点引用徽标（打开切片详情） */
  onCitationClick?: (c: KnowledgeCitation) => void;
}) {
  // 点 [n] 的切片详情：调用方没接管就自己弹（MarkdownMessage 是自包含的）
  const [detail, setDetail] = useState<KnowledgeCitation | null>(null);
  const hasCite = (citations?.length ?? 0) > 0;
  const text = useMemo(
    () => (hasCite ? linkCitations(content) : content),
    [content, hasCite],
  );

  return (
    <div className="md-body">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          pre: ({ children }) => <>{children}</>,
          code(props) {
            const { className, children } = props as {
              className?: string;
              children?: React.ReactNode;
            };
            // 没写语言标注的围栏代码块拿不到 language- 前缀（pre 又被上面的 override 拆掉了），
            // 用「内容里有没有换行」补判：行内 code 不会带换行
            const text =
              typeof children === 'string'
                ? children
                : Array.isArray(children)
                  ? children.join('')
                  : '';
            const isBlock = /language-/.test(className ?? '') || text.includes('\n');
            if (isBlock) {
              return (
                <pre>
                  <code className={className}>{children}</code>
                </pre>
              );
            }
            return <code className={className}>{children}</code>;
          },
          a(props) {
            const { href, children } = props as {
              href?: string;
              children?: React.ReactNode;
            };
            const matched = /^#mc-cite-(\d+)$/.exec(href ?? '');
            if (!matched) {
              return (
                <a href={href} target="_blank" rel="noreferrer">
                  {children}
                </a>
              );
            }
            const cite = citations?.find((c) => c.Index === Number(matched[1]));
            // 编号在本轮召回里不存在（模型顺手写了上一轮的编号 / 写错）：
            // 渲染成失效徽标，别留裸的 [3] 在正文里 —— 那看起来像排版事故
            if (!cite) {
              return (
                <span
                  className="mc-cite mc-cite-missing"
                  title="该编号不在本轮的召回结果里"
                >
                  {matched[1]}
                </span>
              );
            }
            return (
              <button
                type="button"
                className="mc-cite"
                title={`[${cite.Index}] ${cite.DocumentName}`}
                onClick={() =>
                  onCitationClick ? onCitationClick(cite) : setDetail(cite)
                }
              >
                {cite.Index}
              </button>
            );
          },
        }}
      >
        {text}
      </ReactMarkdown>
      <CitationModal citation={detail} onClose={() => setDetail(null)} />
    </div>
  );
}

export default MarkdownMessage;
