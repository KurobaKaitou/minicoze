import type { ReactNode } from 'react';

/**
 * tone 分两组：
 * - 语义：success / warning / error / info / neutral（状态本身的好坏或中性）
 * - 类别：green / blue / teal / purple（给分类标签的彩色点缀，green 与
 *   success 同值；选色原则是同屏不撞、数量克制 —— 一行里彩色标签 ≤ 2 个，
 *   超过的用 neutral）
 */
export type StatusTone =
  | 'success'
  | 'warning'
  | 'error'
  | 'info'
  | 'neutral'
  | 'green'
  | 'blue'
  | 'teal'
  | 'purple';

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
