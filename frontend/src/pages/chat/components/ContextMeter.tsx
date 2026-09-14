import { useEffect, useRef, useState } from 'react';

import { Tooltip } from 'antd';
import type { ContextUsage } from './useChatComposer';

/**
 * 上下文占用环（对齐 deepseek-harness 的 ContextMeter）：
 * 发送键旁的 14px 圆环，点击展开「已用 / 上限」明细。
 *
 * 数据口径：后端本轮请求只带最近 N 轮历史（chat.AssembleHistory 的 historyRounds），
 * 且历史前固定追加一条 system 提示词。这里按同一口径做启发式 token 估算，
 * 属于量级参考而非提供方精确计数（与 DSH 的 heuristic breakdown 同性质）。
 */

/** 圆环几何：14px viewBox、2px 描边 */
const RADIUS = 5.5;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/** token 紧凑展示：128000 → 128K */
function formatTokens(value: number): string {
  if (value < 1000) return String(value);
  const scaled = value / 1000;
  const text = scaled >= 100 ? String(Math.round(scaled)) : String(Math.round(scaled * 10) / 10);
  return `${text}K`;
}

export function ContextMeter({ usage }: { usage: ContextUsage }) {
  const [panelOpen, setPanelOpen] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);

  // 上下文上限未知（模型未填 context_window）时不展示占用率
  const available = usage.contextWindow > 0;
  // 直接派生：上限消失时面板随之关闭，无需在 effect 里回写状态
  const open = panelOpen && available;

  useEffect(() => {
    if (!open || !available) return;
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Node && rootRef.current?.contains(e.target) === true)
        return;
      setPanelOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPanelOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [available, open]);

  if (!available) return null;

  const { percent, usedTokens, contextWindow } = usage;
  const reading = `${percent}%`;

  return (
    <span className="chat-meter" ref={rootRef}>
      <Tooltip title={`上下文已用 ${reading}`} mouseEnterDelay={0.2}>
        <button
          type="button"
          className="chat-meter-trigger"
          aria-label={`上下文已用 ${reading}`}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setPanelOpen((v) => !v)}
        >
          <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden>
            <circle className="chat-meter-track" cx="7" cy="7" r={RADIUS} />
            <circle
              className="chat-meter-fill"
              cx="7"
              cy="7"
              r={RADIUS}
              strokeDasharray={`${(CIRCUMFERENCE * percent) / 100} ${CIRCUMFERENCE}`}
              transform="rotate(-90 7 7)"
            />
          </svg>
        </button>
      </Tooltip>

      {open && (
        <div className="chat-meter-panel" role="dialog" aria-label="上下文用量">
          <div className="chat-meter-header">
            <span className="chat-meter-headline">上下文已用</span>
            <span className="chat-meter-percent">{reading}</span>
            <span className="chat-meter-figures">
              {formatTokens(usedTokens)} / {formatTokens(contextWindow)}
            </span>
          </div>
          <div className="chat-meter-bar">
            <div
              className="chat-meter-segment"
              style={{ width: `${percent}%` }}
            />
          </div>
          <dl className="chat-meter-rows">
            <div className="chat-meter-row">
              <dt>本次携带消息</dt>
              <dd>{usage.messageCount} 条</dd>
            </div>
            <div className="chat-meter-row">
              <dt>历史轮数上限</dt>
              <dd>最近 {usage.roundsLimit} 轮</dd>
            </div>
            <div className="chat-meter-row">
              <dt>模型上下文上限</dt>
              <dd>{formatTokens(contextWindow)} tokens</dd>
            </div>
          </dl>
          {usage.truncatedByRounds && (
            <div className="chat-meter-note">
              更早的历史已超出轮数上限，不再参与本轮请求
            </div>
          )}
          <div className="chat-meter-note chat-meter-note-muted">
            估算值：CJK 约 1 token/字，其余约 1 token/4 字符
          </div>
        </div>
      )}
    </span>
  );
}

export default ContextMeter;
