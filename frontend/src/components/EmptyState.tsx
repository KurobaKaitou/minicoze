import type { ReactNode } from 'react';
import { Empty } from 'antd';

interface Props {
  /** 建议使用一句话描述「为什么是空的 + 下一步动作」 */
  description: ReactNode;
  children?: ReactNode;
  padding?: number;
}

/** 统一空态：一致的留白与文案位置 */
export function EmptyState({ description, children, padding = 72 }: Props) {
  return (
    <Empty
      description={description}
      style={{ padding: `${padding}px 0` }}
    >
      {children}
    </Empty>
  );
}
