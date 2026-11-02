import { useEffect, useMemo, useRef } from 'react';
import { Input } from 'antd';

interface Props {
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  placeholder?: string;
}

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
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
export function PromptHighlight({
  value,
  onChange,
  rows = 14,
  placeholder,
}: Props) {
  const taRef = useRef<{
    nativeElement: HTMLTextAreaElement | null;
    focus: () => void;
    blur: () => void;
  } | null>(null);
  const hlRef = useRef<HTMLDivElement>(null);

  const html = useMemo(() => highlight(value) + '\n', [value]);

  /*
   * 渲染层不自己滚（overflow: hidden），用 transform 跟随 textarea 的滚动偏移。
   * 旧实现让两层各自 overflow:auto：渲染层有自己的 scrollHeight 和滚动状态，
   * 一旦与 textarea 出现偏差（输入后高度变化、滚动事件丢失等），
   * 就会「滚动条到底了、文字还欠着几行」的视差。位移跟随在结构上不可能跑偏。
   */
  const syncScroll = () => {
    const ta = taRef.current?.nativeElement;
    const hl = hlRef.current;
    if (hl && ta) {
      hl.style.transform = `translate(${-ta.scrollLeft}px, ${-ta.scrollTop}px)`;
    }
  };

  // 内容变化（输入/粘贴改变总高、光标跟随滚动）后校准一次，兜住 onScroll 丢事件的边缘情况
  useEffect(() => {
    syncScroll();
  }, [value]);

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
