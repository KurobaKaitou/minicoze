import { useMemo } from 'react';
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
 *
 * 滚动结构（第三代，见 global.css 的 .prompt-highlight-wrap 注释）：
 * wrap 负责滚动，两层装在 inner 里同滚；textarea 用 autoSize 撑到内容高、
 * 自身永不滚动 —— 两层宽度永远一致，折行天然对齐，不再有「光标在上面、
 * 文字在下面」的错位。前两代（scrollTop 同步 / transform 位移跟随）都败给了
 * textarea 滚动条占宽导致的折行宽度差异，Windows 上必现。
 */
export function PromptHighlight({
  value,
  onChange,
  rows = 14,
  placeholder,
}: Props) {
  const html = useMemo(() => highlight(value) + '\n', [value]);

  return (
    <div className="prompt-highlight-wrap">
      <div className="prompt-highlight-inner">
        <div
          className="prompt-highlight-layer"
          dangerouslySetInnerHTML={{ __html: html }}
          aria-hidden
        />
        <Input.TextArea
          className="prompt-highlight-input"
          autoSize={{ minRows: rows }}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </div>
  );
}

export default PromptHighlight;
