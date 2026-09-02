import { Button, Input, Typography } from 'antd';
import { CloseOutlined, PlusOutlined } from '@ant-design/icons';
import type { BotConfig } from '@/service/types';

interface Props {
  config: BotConfig;
  onChange: (patch: Partial<BotConfig>) => void;
}

const MAX_SUGGESTED = 3;

/** 对话体验：开场白 + 建议问题（快捷指令 P2 接入） */
export function ExperienceTab({ config, onChange }: Props) {
  const suggested = config.suggested_questions;

  const setSuggested = (list: string[]) =>
    onChange({ suggested_questions: list });

  return (
    <>
      <section className="ide-panel-section">
        <h3>开场白</h3>
        <p className="section-desc">
          用户打开对话时智能体主动发送的第一条消息，支持 Markdown
        </p>
        <Input.TextArea
          rows={4}
          placeholder="例如：你好！我是小助手 🤖 有什么可以帮你？"
          value={config.opening_statement}
          onChange={(e) => onChange({ opening_statement: e.target.value })}
        />
      </section>

      <section className="ide-panel-section">
        <div className="section-head">
          <h3>建议问题</h3>
          {suggested.length < MAX_SUGGESTED && (
            <Button
              size="small"
              type="text"
              icon={<PlusOutlined />}
              onClick={() => setSuggested([...suggested, ''])}
            >
              添加
            </Button>
          )}
        </div>
        <p className="section-desc">
          以气泡形式展示在开场白下方，点击即发送（最多 {MAX_SUGGESTED} 条）
        </p>

        {suggested.length === 0 ? (
          <Typography.Text type="secondary" style={{ fontSize: 13 }}>
            暂未配置
          </Typography.Text>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {suggested.map((q, i) => (
              <div
                key={i}
                style={{ display: 'flex', gap: 8, alignItems: 'center' }}
              >
                <Input
                  placeholder="建议的问题"
                  value={q}
                  onChange={(e) => {
                    const next = [...suggested];
                    next[i] = e.target.value;
                    setSuggested(next);
                  }}
                  allowClear
                />
                <Button
                  type="text"
                  danger
                  icon={<CloseOutlined />}
                  onClick={() =>
                    setSuggested(suggested.filter((_, idx) => idx !== i))
                  }
                />
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="ide-panel-section">
        <h3>快捷指令</h3>
        <p className="section-desc">P2 接入：输入 / 快速唤起预设指令</p>
        <Typography.Text type="secondary" style={{ fontSize: 13 }}>
          敬请期待
        </Typography.Text>
      </section>
    </>
  );
}
