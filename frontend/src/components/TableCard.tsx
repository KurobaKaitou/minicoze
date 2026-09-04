import type { ReactNode } from 'react';

/** 管理页表格容器（白卡片 + 圆角 + 内边距） */
export function TableCard({ children }: { children: ReactNode }) {
  return (
    <div className="table-card" style={{ marginBottom: 8 }}>
      {children}
    </div>
  );
}

export default TableCard;
