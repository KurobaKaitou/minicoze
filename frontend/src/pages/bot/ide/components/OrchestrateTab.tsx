import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  Button,
  Dropdown,
  Input,
  InputNumber,
  Select,
  Slider,
  Typography,
} from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { modelApi } from '@/service/model';
import type { BotConfig } from '@/service/types';

interface Props {
  config: BotConfig;
  onChange: (patch: Partial<BotConfig>) => void;
}

/** Prompt 里可引用的内置变量（P3 变量体系上线后与「记忆」打通） */
const PROMPT_VARIABLES = [
  { label: '用户昵称', value: '{{user_name}}' },
  { label: '当前日期', value: '{{current_date}}' },
  { label: '对话轮次', value: '{{dialog_round}}' },
];

export function OrchestrateTab({ config, onChange }: Props) {
  const navigate = useNavigate();
  const { data: models = [] } = useQuery({
    queryKey: ['models'],
    queryFn: modelApi.list,
  });
  const enabledModels = models.filter((m) => m.enabled);

  return (
    <>
      <section className="ide-panel-section">
        <div className="section-head">
          <h3>人设与回复逻辑</h3>
          <Dropdown
            trigger={['click']}
            placement="bottomRight"
            menu={{
              items: PROMPT_VARIABLES.map((v) => ({
                key: v.value,
                label: `${v.label}（${v.value}）`,
                onClick: () =>
                  onChange({ prompt: `${config.prompt}${v.value}` }),
              })),
            }}
          >
            <Button size="small" type="text" icon={<PlusOutlined />}>
              插入变量
            </Button>
          </Dropdown>
        </div>
        <p className="section-desc">
          用自然语言描述智能体的身份、能力边界与回答风格。变量会被运行时替换。
        </p>
        <Input.TextArea
          className="prompt-textarea"
          rows={14}
          placeholder="例如：你是一个资深面试官，负责对候选人进行编程面试…"
          value={config.prompt}
          onChange={(e) => onChange({ prompt: e.target.value })}
        />
      </section>

      <section className="ide-panel-section">
        <h3>模型</h3>
        <p className="section-desc">只能选择「模型服务」中已启用的模型</p>
        {enabledModels.length === 0 ? (
          <Alert
            type="warning"
            showIcon
            message="还没有已启用的模型"
            description={
              <Button size="small" onClick={() => navigate('/models')}>
                前往模型服务添加
              </Button>
            }
          />
        ) : (
          <Select
            placeholder="选择模型"
            allowClear
            style={{ width: '100%' }}
            value={config.model_id || undefined}
            onChange={(v) => onChange({ model_id: v ?? '' })}
            options={enabledModels.map((m) => ({
              value: m.model_id,
              label: `${m.name}（${m.provider}）`,
            }))}
          />
        )}

        <div className="param-grid">
          <div>
            <Typography.Text strong style={{ fontSize: 13 }}>
              温度（Temperature）
            </Typography.Text>
            <div className="section-desc" style={{ marginBottom: 4 }}>
              值越大回答越发散
            </div>
            <Slider
              min={0}
              max={1}
              step={0.05}
              value={config.temperature}
              onChange={(v) =>
                onChange({ temperature: Array.isArray(v) ? v[0] : v })
              }
            />
          </div>
          <div>
            <Typography.Text strong style={{ fontSize: 13 }}>
              核采样（Top P）
            </Typography.Text>
            <div className="section-desc" style={{ marginBottom: 4 }}>
              控制候选词的采样范围
            </div>
            <Slider
              min={0}
              max={1}
              step={0.05}
              value={config.top_p}
              onChange={(v) => onChange({ top_p: Array.isArray(v) ? v[0] : v })}
            />
          </div>
          <div>
            <Typography.Text strong style={{ fontSize: 13 }}>
              携带上下文轮数
            </Typography.Text>
            <div className="section-desc" style={{ marginBottom: 4 }}>
              0 表示不带历史消息
            </div>
            <InputNumber
              min={0}
              max={100}
              value={config.context_rounds}
              onChange={(v) => onChange({ context_rounds: Number(v) || 0 })}
              style={{ width: 140 }}
            />
          </div>
          <div>
            <Typography.Text strong style={{ fontSize: 13 }}>
              最大回复长度
            </Typography.Text>
            <div className="section-desc" style={{ marginBottom: 4 }}>
              单位：tokens
            </div>
            <InputNumber
              min={64}
              max={8192}
              step={64}
              value={config.max_tokens}
              onChange={(v) => onChange({ max_tokens: Number(v) || 64 })}
              style={{ width: 140 }}
            />
          </div>
        </div>
      </section>
    </>
  );
}
