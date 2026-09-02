import type { ReactNode } from 'react';
import { Flex } from 'antd';

interface Props {
  title: ReactNode;
  subtitle?: ReactNode;
  /** 标题右侧计数等附加信息 */
  extraTitle?: ReactNode;
  /** 右侧操作区（搜索、按钮等） */
  extra?: ReactNode;
}

/** 页面统一页头：标题 + 副标题 + 右侧操作区 */
export function PageHeader({ title, subtitle, extraTitle, extra }: Props) {
  return (
    <div className="page-header">
      <div>
        <h2 className="page-title">
          {title}
          {extraTitle && (
            <span className="page-title-count">{extraTitle}</span>
          )}
        </h2>
        {subtitle && <div className="page-subtitle">{subtitle}</div>}
      </div>
      {extra && (
        <Flex gap={8} wrap="wrap">
          {extra}
        </Flex>
      )}
    </div>
  );
}
