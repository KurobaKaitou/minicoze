import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Dropdown,
  Input,
  InputNumber,
  Select,
  Slider,
  Space,
  Typography,
} from 'antd';
import { CopyOutlined, PlusOutlined } from '@ant-design/icons';
import { PromptHighlight } from './PromptHighlight';
import { modelApi } from '@/service/model';
import { promptApi } from '@/service/prompt';
import type { BotConfig } from '@/service/types';
import { useSpaceStore } from '@/stores/space';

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

/**
 * 板块二「人设与回复逻辑」：智能体的人格 Prompt + 模型与推理参数 + 兜底回复。
 * 常驻于中间宽面板，与右侧预览调试同屏，便于「边写人设边看效果」。
 */
export function PersonaPanel({ config, onChange }: Props) {
  const navigate = useNavigate();
  const { data: models = [] } = useQuery({
    queryKey: ['models'],
    queryFn: modelApi.list,
  });
  const enabledModels = models.filter((m) => m.status === 1);

  // 提示词库按当前空间查：写死 1 的话换空间后看到的是别人的提示词；
  // space_id 是雪花 ID，必须保持字符串形态
  const space = useSpaceStore((s) => s.currentSpace);
  const spaceId = space ? String(space.space_id) : '';
  const { data: prompts = [] } = useQuery({
    queryKey: ['prompts', spaceId],
    queryFn: () => promptApi.list(spaceId),
    enabled: !!spaceId,
  });

  return (
    <div className="ide-panel-scroll">
      <section className="ide-panel-section">
        {/*
          标题由外层的区域头承担（一个区域一条 chrome bar）。
          这里只留该段落的操作，右对齐贴着 Prompt 输入框。
        */}
        <div className="section-head">
          <Space size={4}>
            <Dropdown
              trigger={['click']}
              placement="bottomRight"
              menu={{
                items:
                  prompts.length > 0
                    ? prompts.map((p) => ({
                        key: String(p.prompt_id),
                        label: (
                          <div style={{ maxWidth: 260 }}>
                            <b>{p.name}</b>
                            <div style={{ fontSize: 11, opacity: 0.7 }}>
                              {p.description || p.content.slice(0, 40)}
                            </div>
                          </div>
                        ),
                        onClick: () =>
                          onChange({
                            prompt: `${config.prompt}${p.content}`,
                          }),
                      }))
                    : [
                        {
                          key: 'empty',
                          label: '暂无提示词，去资源库创建',
                          disabled: true,
                        },
                      ],
              }}
            >
              <Button size="small" type="text" icon={<CopyOutlined />}>
                引用提示词
              </Button>
            </Dropdown>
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
          </Space>
        </div>
        <p className="section-desc">
          用自然语言描述智能体的身份、能力边界与回答风格。变量会被运行时替换。
        </p>
        <PromptHighlight
          value={config.prompt}
          onChange={(v) => onChange({ prompt: v })}
          placeholder="例如：你是天气分析助手，根据 {{city}} 给出建议…"
        />
      </section>

      <section className="ide-panel-section">
        <h3>模型</h3>
        <p className="section-desc">只能选择「模型服务」中已启用的模型</p>
        {enabledModels.length === 0 ? (
          <Alert
            type="warning"
            showIcon
            title="还没有已启用的模型"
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
              label: `${m.display_name || m.name}（${m.provider_name ?? ''}）`,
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

        <div style={{ marginTop: 20 }}>
          <Typography.Text strong style={{ fontSize: 13 }}>
            模型无答案时的兜底回复
          </Typography.Text>
          <div className="section-desc" style={{ marginBottom: 4 }}>
            留空则使用默认提示语
          </div>
          <Input.TextArea
            rows={2}
            placeholder="抱歉，我暂时无法回答这个问题。"
            value={config.fallback_answer ?? ''}
            onChange={(e) => onChange({ fallback_answer: e.target.value })}
          />
        </div>
      </section>
    </div>
  );
}
