import type { ReactNode } from 'react';

/**
 * 详情页数据条：一行事实，1px 分隔、无阴影。
 *
 * 用在详情页标题下方，承载「目录级」信息（类型 / 数量 / 状态 / 更新时间）。
 * 刻意不做成几张卡片：那会把层次做平，也抢走真正内容的位置。
 */
export function FactBar({ children }: { children: ReactNode }) {
  return <div className="fact-bar">{children}</div>;
}

interface FactProps {
  label: string;
  value: ReactNode;
  /** 值是标识符（URL / 模型 id / 表名）时用等宽；正文数字保持无衬线 */
  mono?: boolean;
}

export function Fact({ label, value, mono }: FactProps) {
  return (
    <div className="fact">
      <span className="fact-label">{label}</span>
      <span className={mono ? 'fact-value fact-value-mono' : 'fact-value'}>
        {value}
      </span>
    </div>
  );
}

export default FactBar;
