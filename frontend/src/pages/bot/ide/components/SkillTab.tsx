import { useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { Button, Empty, Flex, Spin, Tag, Typography } from 'antd';
import { CloseOutlined, PlusOutlined } from '@ant-design/icons';
import { wfStatusOf, workflowApi } from '@/service/workflow';
import { knowledgeApi } from '@/service/knowledge';
import { pluginApi } from '@/service/plugin';
import { databaseApi } from '@/service/database';
import { useSpaceStore } from '@/stores/space';
import type { BotConfig, SkillResource } from '@/service/types';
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
  const space = useSpaceStore((s) => s.currentSpace);
  // space_id 是雪花 ID，后端按字符串下发（当 number 接收会在 JSON.parse 时丢精度）
  const spaceId = space ? String(space.space_id) : '';

  // 四类技能资源来自真实域数据（资源库）
  const results = useQueries({
    queries: [
      // queryKey 与资源库的插件 tab 一致，两处共享同一份缓存
      {
        queryKey: ['plugins', spaceId],
        queryFn: () => pluginApi.list(spaceId),
        enabled: !!spaceId,
      },
      {
        queryKey: ['workflows', spaceId],
        queryFn: () => workflowApi.list(spaceId),
        enabled: !!spaceId,
      },
      {
        queryKey: ['knowledges', spaceId],
        queryFn: () => knowledgeApi.list(spaceId),
        enabled: !!spaceId,
      },
      {
        queryKey: ['databases', spaceId],
        queryFn: () => databaseApi.list(spaceId),
        enabled: !!spaceId,
      },
    ],
  });
  const isLoading = results.some((r) => r.isLoading);
  // M1a 契约：workflow list 是 { items, total } 分页壳，status 由 latest_version 派生
  // 只有**已发布**的工作流能当技能：草稿挂上去后端在对话里会跳过（loadWorkflowBindings 只认 latest version）
  const workflows = (results[1].data?.items ?? [])
    .map((w) => ({ ...w, status: wfStatusOf(w) }))
    .filter((w) => w.status === 'published');
  const resources = mapResources(
    results[0].data,
    workflows,
    results[2].data,
    results[3].data,
  );

  const [picker, setPicker] = useState<{
    section: (typeof SECTIONS)[number];
    openedAt: number;
  } | null>(null);

  const nameOf = (section: SectionKey, id: number | string) =>
    resources?.[section].find((r) => r.id === id)?.name ?? `#${id}`;

  if (isLoading) {
    return (
      <div className="page-loading">
        <Spin />
      </div>
    );
  }
  // mapResources 对 undefined 一律兜底成空数组，所以空 resources 不可能是「加载失败」；
  // 失败要看 useQueries 的 isError，否则查询报错会被静默吞成空列表
  if (results.some((r) => r.isError)) {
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
                {ids.map((id) => {
                  // 已挂载但当前不可用（工作流已不再发布 / 资源被删）：发布前就该看见
                  const stale =
                    section.key === 'workflow' &&
                    !resources.workflow.some((r) => String(r.id) === String(id));
                  return (
                    <div
                      key={id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 12px',
                        border: '1px solid var(--mc-border)',
                        borderRadius: 4,
                        background: 'var(--mc-bg-container)',
                      }}
                    >
                      <span style={{ fontSize: 14 }}>
                        {nameOf(section.key, id)}
                        {stale && (
                          <Tag color="warning" style={{ marginLeft: 8 }}>
                            未发布，对话里不会生效
                          </Tag>
                        )}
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
                  );
                })}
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

/** 把四个域的真实数据映射为技能选择器的统一资源结构 */
function mapResources(
  plugins:
    | {
        plugin_id: number;
        name: string;
        description: string;
        tools: unknown[];
      }[]
    | undefined,
  workflows:
    | {
        id: string;
        name: string;
        description?: string;
        status: string;
        /** '' = 从未发布；已发布的才有值（只有已发布的工作流能当技能） */
        latest_version?: string;
      }[]
    | undefined,
  knowledges:
    | {
        knowledge_id: number;
        name: string;
        description: string;
        format_type: number;
      }[]
    | undefined,
  databases:
    | {
        database_id: number;
        name: string;
        description: string;
        fields: unknown[];
      }[]
    | undefined,
): Record<SectionKey, SkillResource[]> {
  return {
    plugin: (plugins ?? []).map((p) => ({
      id: p.plugin_id,
      name: p.name,
      description: p.description,
      meta: `${p.tools.length} 个工具`,
    })),
    workflow: (workflows ?? []).map((w) => ({
      id: w.id,
      name: w.name,
      description: w.description ?? '',
      meta: w.latest_version ? `已发布 · ${w.latest_version}` : '草稿',
    })),
    knowledge: (knowledges ?? []).map((k) => ({
      id: k.knowledge_id,
      name: k.name,
      description: k.description,
      meta: ['文本', '表格', '图片', '数据库'][k.format_type] ?? '',
    })),
    database: (databases ?? []).map((d) => ({
      id: d.database_id,
      name: d.name,
      description: d.description,
      meta: `${d.fields.length} 字段`,
    })),
  };
}
