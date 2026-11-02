import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { App, Button, Segmented, Spin } from 'antd';
import { useState } from 'react';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { StatusTag } from '@/components/StatusTag';
import { templateApi } from '@/service/develop';
import { useSpaceStore } from '@/stores/space';
import type { BotTemplate } from '@/service/types';

/** 模板商店：一键从模板创建智能体 */
export function TemplatesPage() {
  const navigate = useNavigate();
  const { message } = App.useApp();
  const space = useSpaceStore((s) => s.currentSpace);
  const spaceId = space?.space_id ?? 1;
  const [category, setCategory] = useState<string>('全部');

  const { data: templates = [], isLoading } = useQuery({
    queryKey: ['templates'],
    queryFn: templateApi.list,
  });

  const categories = ['全部', ...new Set(templates.map((t) => t.category))];
  const filtered =
    category === '全部'
      ? templates
      : templates.filter((t) => t.category === category);

  const useMutationTpl = useMutation({
    mutationFn: templateApi.use,
    onSuccess: (res) => {
      message.success('已从模板创建智能体，可继续调整编排');
      navigate(`/bot/${res.bot_id}`);
    },
    onError: (e) => message.error(e.message),
  });

  if (isLoading) {
    return (
      <div className="page-loading">
        <Spin size="large" />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        title="模板商店"
        subtitle="从预设模板一键创建智能体，创建后可自由修改"
        extra={
          <Segmented
            value={category}
            onChange={(v) => setCategory(v as string)}
            options={categories}
          />
        }
      />

      {filtered.length === 0 ? (
        <EmptyState description="该分类暂无模板" />
      ) : (
        <div className="bot-grid">
          {filtered.map((tpl) => (
            <TemplateCard
              key={tpl.template_id}
              tpl={tpl}
              loading={
                useMutationTpl.isPending &&
                useMutationTpl.variables?.template_id === tpl.template_id
              }
              onUse={() =>
                useMutationTpl.mutate({
                  template_id: tpl.template_id,
                  space_id: spaceId,
                })
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}

function TemplateCard({
  tpl,
  onUse,
  loading,
}: {
  tpl: BotTemplate;
  onUse: () => void;
  loading: boolean;
}) {
  return (
    <div className="bot-card">
      <div className="bot-card-top">
        <div
          className="bot-card-emoji"
          style={{
            background: 'var(--mc-teal-bg)',
          }}
        >
          {tpl.emoji}
        </div>
        <div className="bot-card-head">
          <div className="bot-card-name">
            <span className="bot-card-name-text" title={tpl.name}>
              {tpl.name}
            </span>
            <StatusTag tone="neutral">{tpl.category}</StatusTag>
          </div>
        </div>
      </div>
      <div className="bot-card-desc">{tpl.description}</div>
      <div className="bot-card-foot">
        <span>
          {tpl.config.model_id ? `模型 ${tpl.config.model_id}` : '含预设配置'}
        </span>
        <Button type="primary" size="small" loading={loading} onClick={onUse}>
          使用模板
        </Button>
      </div>
    </div>
  );
}

export default TemplatesPage;
