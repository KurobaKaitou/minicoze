import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Spin,
} from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { StatusTag } from '@/components/StatusTag';
import { appApi } from '@/service/develop';
import { workflowApi } from '@/service/workflow';
import { useSpaceStore } from '@/stores/space';
import { formatTime } from '@/utils/format';

/** 应用页：以工作流为业务逻辑的业务应用 */
export function AppsPage() {
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const space = useSpaceStore((s) => s.currentSpace);
  // 空间没加载出来时不要兜底成 1 号：那会把应用建/查到别人的空间里
  const spaceId = space ? String(space.space_id) : '';

  const [createVisible, setCreateVisible] = useState(false);
  const { data: apps = [], isLoading } = useQuery({
    queryKey: ['apps', spaceId],
    queryFn: () => appApi.list(spaceId),
    enabled: !!spaceId,
  });
  // M1a 契约：workflow list 是 { items, total } 分页壳
  const { data: workflowList } = useQuery({
    queryKey: ['workflows', spaceId],
    queryFn: () => workflowApi.list(spaceId),
    enabled: !!spaceId,
  });
  const workflows = workflowList?.items ?? [];

  // app.workflow_ids 还是 mock 时代的 number；工作流 id 已字符串化，按文本比较
  const workflowName = (id: number | string) =>
    workflows.find((w) => String(w.id) === String(id))?.name ?? `#${id}`;

  const createMutation = useMutation({
    mutationFn: appApi.create,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['apps'] });
      setCreateVisible(false);
      message.success('应用已创建');
    },
    onError: (e) => message.error(e.message),
  });

  const publishMutation = useMutation({
    mutationFn: (id: number) => appApi.publish(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['apps'] });
      message.success('发布成功');
    },
    onError: (e) => message.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => appApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['apps'] });
      message.success('已删除');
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
        title="应用"
        subtitle="以工作流为业务逻辑搭建业务应用，发布后可通过 API 调用"
        extra={
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setCreateVisible(true)}
          >
            创建应用
          </Button>
        }
      />

      {apps.length === 0 ? (
        <EmptyState description="还没有应用，把工作流组合成面向业务的应用">
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => setCreateVisible(true)}
          >
            创建应用
          </Button>
        </EmptyState>
      ) : (
        <div className="bot-grid">
          {apps.map((app) => (
            <div key={app.app_id} className="bot-card">
              <div className="bot-card-top">
                <div
                  className="bot-card-emoji"
                  style={{
                    background: 'var(--mc-warning-bg)',
                  }}
                >
                  🚀
                </div>
                <div className="bot-card-head">
                  <div className="bot-card-name">
                    <span className="bot-card-name-text" title={app.name}>
                      {app.name}
                    </span>
                    <StatusTag
                      tone={app.status === 'published' ? 'success' : 'warning'}
                    >
                      {app.status === 'published' ? '已发布' : '草稿'}
                    </StatusTag>
                  </div>
                  <div className="bot-card-time">
                    更新于 {formatTime(app.updated_at)}
                  </div>
                </div>
              </div>
              <div className="bot-card-desc">
                {app.description || '暂无描述'}
              </div>
              <div className="bot-card-foot">
                <span>
                  {app.workflow_ids.length > 0
                    ? app.workflow_ids.map(workflowName).join('、')
                    : '未绑定工作流'}
                </span>
                <div className="bot-card-actions">
                  {app.status === 'draft' && (
                    <Popconfirm
                      title="发布应用"
                      okText="发布"
                      onConfirm={() => publishMutation.mutate(app.app_id)}
                    >
                      <Button type="text" size="small">
                        发布
                      </Button>
                    </Popconfirm>
                  )}
                  <Popconfirm
                    title="删除应用"
                    okText="删除"
                    okButtonProps={{ danger: true }}
                    onConfirm={() => deleteMutation.mutate(app.app_id)}
                  >
                    <Button type="text" danger icon={<DeleteOutlined />} />
                  </Popconfirm>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        title="创建应用"
        open={createVisible}
        onCancel={() => setCreateVisible(false)}
        footer={null}
        destroyOnHidden
      >
        <Form
          layout="vertical"
          requiredMark={false}
          onFinish={(values) =>
            createMutation.mutate({
              space_id: spaceId,
              name: values.name,
              description: values.description ?? '',
              workflow_ids: values.workflow_ids ?? [],
            })
          }
        >
          <Form.Item
            name="name"
            label="名称"
            rules={[{ required: true, message: '请输入名称' }]}
          >
            <Input placeholder="如：智能周报助手" />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea placeholder="一句话介绍（选填）" rows={2} />
          </Form.Item>
          <Form.Item name="workflow_ids" label="绑定工作流（业务逻辑）">
            <Select
              mode="multiple"
              placeholder="选择一个或多个工作流"
              options={workflows.map((w) => ({
                value: w.id,
                label: w.name,
              }))}
            />
          </Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            block
            loading={createMutation.isPending}
          >
            创建
          </Button>
        </Form>
      </Modal>
    </div>
  );
}

export default AppsPage;
