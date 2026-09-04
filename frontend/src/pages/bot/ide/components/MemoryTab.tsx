import { Button, Flex, Input, Slider, Switch, Typography } from 'antd';
import { CloseOutlined, PlusOutlined } from '@ant-design/icons';
import type { BotConfig, BotVariable, ShortcutCommand } from '@/service/types';

interface Props {
  config: BotConfig;
  onChange: (patch: Partial<BotConfig>) => void;
}

const MAX_VARS = 10;
const MAX_COMMANDS = 5;

/** 记忆页签：自定义变量 + 长期记忆 + 快捷指令（P3 全量激活） */
export function MemoryTab({ config, onChange }: Props) {
  const variables = config.variables ?? [];
  const commands = config.shortcut_commands ?? [];

  const setVariables = (list: BotVariable[]) => onChange({ variables: list });

  const setCommands = (list: ShortcutCommand[]) =>
    onChange({ shortcut_commands: list });

  return (
    <>
      <section className="ide-panel-section">
        <h3>长期记忆</h3>
        <p className="section-desc">
          开启后智能体会跨会话记住关键信息（P3 由后端 memory 域实现持久化）
        </p>
        <Flex align="center" justify="space-between">
          <Typography.Text>启用长期记忆</Typography.Text>
          <Switch
            checked={config.long_term_memory_enabled}
            onChange={(v) => onChange({ long_term_memory_enabled: v })}
          />
        </Flex>
        {config.long_term_memory_enabled && (
          <div style={{ marginTop: 12 }}>
            <Typography.Text strong style={{ fontSize: 13 }}>
              记忆保留轮数
            </Typography.Text>
            <div className="section-desc" style={{ marginBottom: 4 }}>
              超出轮数的记忆将自动总结压缩
            </div>
            <Slider
              min={1}
              max={50}
              value={config.long_term_memory_window}
              onChange={(v) =>
                onChange({
                  long_term_memory_window: Array.isArray(v) ? v[0] : v,
                })
              }
            />
          </div>
        )}
      </section>

      <section className="ide-panel-section">
        <div className="section-head">
          <h3>
            自定义变量
            {variables.length > 0 && (
              <Typography.Text type="secondary" style={{ marginLeft: 6 }}>
                ({variables.length})
              </Typography.Text>
            )}
          </h3>
          {variables.length < MAX_VARS && (
            <Button
              size="small"
              type="text"
              icon={<PlusOutlined />}
              onClick={() =>
                setVariables([
                  ...variables,
                  { name: '', default_value: '', description: '' },
                ])
              }
            >
              添加
            </Button>
          )}
        </div>
        <p className="section-desc">
          在 Prompt 中以 <code>{'{{变量名}}'}</code>{' '}
          引用；运行时按会话维度读写。
        </p>
        {variables.length === 0 ? (
          <Typography.Text type="secondary" style={{ fontSize: 13 }}>
            暂未配置
          </Typography.Text>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {variables.map((v, i) => (
              <div
                key={i}
                style={{ display: 'flex', gap: 6, alignItems: 'center' }}
              >
                <Input
                  size="small"
                  style={{ width: 120 }}
                  placeholder="变量名"
                  value={v.name}
                  onChange={(e) => {
                    const next = [...variables];
                    next[i] = { ...next[i], name: e.target.value };
                    setVariables(next);
                  }}
                />
                <Input
                  size="small"
                  style={{ width: 110 }}
                  placeholder="默认值"
                  value={v.default_value}
                  onChange={(e) => {
                    const next = [...variables];
                    next[i] = { ...next[i], default_value: e.target.value };
                    setVariables(next);
                  }}
                />
                <Input
                  size="small"
                  placeholder="用途描述"
                  value={v.description}
                  onChange={(e) => {
                    const next = [...variables];
                    next[i] = { ...next[i], description: e.target.value };
                    setVariables(next);
                  }}
                />
                <Button
                  size="small"
                  type="text"
                  danger
                  icon={<CloseOutlined />}
                  onClick={() =>
                    setVariables(variables.filter((_, idx) => idx !== i))
                  }
                />
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="ide-panel-section">
        <div className="section-head">
          <h3>
            快捷指令
            {commands.length > 0 && (
              <Typography.Text type="secondary" style={{ marginLeft: 6 }}>
                ({commands.length})
              </Typography.Text>
            )}
          </h3>
          {commands.length < MAX_COMMANDS && (
            <Button
              size="small"
              type="text"
              icon={<PlusOutlined />}
              onClick={() =>
                setCommands([
                  ...commands,
                  { name: '', description: '', content: '' },
                ])
              }
            >
              添加
            </Button>
          )}
        </div>
        <p className="section-desc">
          用户在聊天框输入 <code>/</code> 即可唤起指令，触发后发送对应内容。
        </p>
        {commands.length === 0 ? (
          <Typography.Text type="secondary" style={{ fontSize: 13 }}>
            暂未配置
          </Typography.Text>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {commands.map((c, i) => (
              <div
                key={i}
                style={{
                  border: '1px solid var(--mc-border)',
                  borderRadius: 10,
                  padding: 10,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  position: 'relative',
                }}
              >
                <Button
                  size="small"
                  type="text"
                  danger
                  icon={<CloseOutlined />}
                  style={{ position: 'absolute', top: 4, right: 4 }}
                  onClick={() =>
                    setCommands(commands.filter((_, idx) => idx !== i))
                  }
                />
                <Flex gap={6} style={{ paddingRight: 28 }}>
                  <Input
                    size="small"
                    style={{ width: 130 }}
                    prefix="/"
                    placeholder="指令名"
                    value={c.name}
                    onChange={(e) => {
                      const next = [...commands];
                      next[i] = { ...next[i], name: e.target.value };
                      setCommands(next);
                    }}
                  />
                  <Input
                    size="small"
                    placeholder="一句话说明"
                    value={c.description}
                    onChange={(e) => {
                      const next = [...commands];
                      next[i] = { ...next[i], description: e.target.value };
                      setCommands(next);
                    }}
                  />
                </Flex>
                <Input.TextArea
                  size="small"
                  rows={2}
                  placeholder="触发后发送的内容"
                  value={c.content}
                  onChange={(e) => {
                    const next = [...commands];
                    next[i] = { ...next[i], content: e.target.value };
                    setCommands(next);
                  }}
                />
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}

export default MemoryTab;
