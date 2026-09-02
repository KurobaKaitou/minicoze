import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Empty, Flex, Spin, Typography } from 'antd';
import { CloseOutlined, PlusOutlined } from '@ant-design/icons';
import { skillApi } from '@/service/skill';
import type { BotConfig } from '@/service/types';
import { SkillPickerModal } from './SkillPickerModal';

interface Props {
  config: BotConfig;
  onChange: (patch: Partial<BotConfig>) => void;
}

type SectionKey = 'plugin' | 'workflow' | 'knowledge' | 'database';

/** key 与 BotConfig 里的 *_ids 字段一一对应 */
const SECTIONS: {
  key: SectionKey;
  field: 'plugin_ids' | 'workflow_ids' | 'knowledge_ids' | 'database_ids';
  title: string;
  desc: string;
}[] = [
  {
    key: 'plugin',
    field: 'plugin_ids',
    title: '插件',
    desc: '调用外部 API 能力，如联网搜索、天气查询（P2 支持自建插件）',
  },
  {
    key: 'workflow',
    field: 'workflow_ids',
    title: '工作流',
    desc: '把复杂流程编排成可复用的技能（P1 提供画布）',
  },
  {
    key: 'knowledge',
    field: 'knowledge_ids',
    title: '知识库',
    desc: '基于文档内容回答问题（RAG，P2 提供管理界面）',
  },
  {
    key: 'database',
    field: 'database_ids',
    title: '数据库',
    desc: '让智能体查询/写入结构化数据（P2 提供建表）',
  },
];

export function SkillTab({ config, onChange }: Props) {
  const { data: resources, isLoading } = useQuery({
    queryKey: ['skills'],
    queryFn: skillApi.resources,
  });

  const [picker, setPicker] = useState<{
    section: (typeof SECTIONS)[number];
    openedAt: number;
  } | null>(null);

  const nameOf = (section: SectionKey, id: number) =>
    resources?.[section].find((r) => r.id === id)?.name ?? `#${id}`;

  if (isLoading) {
    return (
      <div className="page-loading">
        <Spin />
      </div>
    );
  }
  if (!resources) {
    return <Empty description="资源加载失败" />;
  }

  return (
    <>
      {SECTIONS.map((section) => {
        const ids = config[section.field];
        return (
          <section className="ide-panel-section" key={section.key}>
            <div className="section-head">
              <h3>
                {section.title}
                {ids.length > 0 && (
                  <Typography.Text type="secondary" style={{ marginLeft: 6 }}>
                    ({ids.length})
                  </Typography.Text>
                )}
              </h3>
              <Button
                size="small"
                type="text"
                icon={<PlusOutlined />}
                onClick={() => setPicker({ section, openedAt: Date.now() })}
              >
                添加
              </Button>
            </div>
            <p className="section-desc">{section.desc}</p>

            {ids.length === 0 ? (
              <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                暂未挂载
              </Typography.Text>
            ) : (
              <Flex vertical gap={6}>
                {ids.map((id) => (
                  <div
                    key={id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      border: '1px solid var(--mc-border)',
                      borderRadius: 8,
                      background: 'var(--mc-bg-container)',
                    }}
                  >
                    <span style={{ fontSize: 14 }}>
                      {nameOf(section.key, id)}
                    </span>
                    <Button
                      size="small"
                      type="text"
                      danger
                      icon={<CloseOutlined />}
                      onClick={() =>
                        onChange({
                          [section.field]: ids.filter((x) => x !== id),
                        } as Partial<BotConfig>)
                      }
                    />
                  </div>
                ))}
              </Flex>
            )}
          </section>
        );
      })}

      {picker && (
        <SkillPickerModal
          key={`${picker.section.key}-${picker.openedAt}`}
          title={`添加${picker.section.title}`}
          list={resources[picker.section.key]}
          selected={config[picker.section.field]}
          onClose={() => setPicker(null)}
          onConfirm={(ids) => {
            onChange({ [picker.section.field]: ids } as Partial<BotConfig>);
            setPicker(null);
          }}
        />
      )}
    </>
  );
}
