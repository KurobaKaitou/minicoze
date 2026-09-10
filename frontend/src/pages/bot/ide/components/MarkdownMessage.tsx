import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/**
 * 聊天消息 Markdown 渲染：GFM 表格 + @ant-design/x 代码高亮。
 * 行内 code 走原生样式；代码块交给 CodeHighlighter（带语言标签与主题）。
 */
export function MarkdownMessage({ content }: { content: string }) {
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
            const isBlock = /language-/.test(className ?? '');
            if (isBlock) {
              return (
                <pre>
                  <code className={className}>{children}</code>
                </pre>
              );
            }
            return <code className={className}>{children}</code>;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}

export default MarkdownMessage;
