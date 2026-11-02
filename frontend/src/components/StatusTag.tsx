import type { ReactNode } from 'react';
import type { StatusTone } from '@/service/types';

/** 契约类型在 service/types.ts 定义；此处 re-export 保持既有 import 路径兼容 */
export type { StatusTone };

interface Props {
  tone: StatusTone;
  /**
   * true = 圆点 + 文字（表格行内运行态：启用中/已停用/处理中）；
   * 缺省 = 浅底标签（实体状态/需要用户注意或行动：未定价/待审阅/同步失败）。
   */
  dot?: boolean;
  children: ReactNode;
}

/**
 * 统一状态标签（设计语言 v2 · 形态 C）。
 *
 * 选型规则（二选一）：
 * - 浅底标签（默认）：状态本身是需要强调的实体结果，或需要用户行动
 * - 圆点形态（dot）：列表行内的高频运行态，用圆点带语义色 + 灰字，保持列表安静
 *
 * 全站状态展示统一走这里，不要再各页自选 antd Tag 颜色。
 * 语义色两套 --mc-* token 见 styles/global.css，与 brand.ts 保持同步。
 */
export function StatusTag({ tone, dot = false, children }: Props) {
  if (dot) {
    return (
      <span className={`mc-stag mc-stag-dot tone-${tone}`}>
        <span className="mc-stag-dot-mark" aria-hidden="true" />
        <span className="mc-stag-text">{children}</span>
      </span>
    );
  }
  return <span className={`mc-stag mc-stag-label tone-${tone}`}>{children}</span>;
}
