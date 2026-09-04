import { useMemo, useRef } from 'react';
import { Input } from 'antd';

interface Props {
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  placeholder?: string;
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** 把 {{变量}} 着色的 HTML */
function highlight(s: string) {
  return escapeHtml(s).replace(
    /\{\{[^{}\n]*\}\}/g,
    (m) => `<span class="prompt-var">${m}</span>`,
  );
}

/**
 * Prompt 编辑器：textarea 叠加高亮层，{{变量}} 实时着色（原版 Lexical 的轻量替代）。
 */
export function PromptHighlight({ value, onChange, rows = 14, placeholder }: Props) {
  const taRef = useRef<{
    nativeElement: HTMLTextAreaElement | null;
    focus: () => void;
    blur: () => void;
  } | null>(null);
  const hlRef = useRef<HTMLDivElement>(null);

  const html = useMemo(() => highlight(value) + '\n', [value]);

  const syncScroll = () => {
    const ta = taRef.current?.nativeElement;
    if (hlRef.current && ta) {
      hlRef.current.scrollTop = ta.scrollTop;
      hlRef.current.scrollLeft = ta.scrollLeft;
    }
  };

  return (
    <div className="prompt-highlight-wrap">
      <div
        ref={hlRef}
        className="prompt-highlight-layer"
        dangerouslySetInnerHTML={{ __html: html }}
        aria-hidden
      />
      <Input.TextArea
        ref={taRef}
        className="prompt-highlight-input"
        rows={rows}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onScroll={syncScroll}
      />
    </div>
  );
}

export default PromptHighlight;
