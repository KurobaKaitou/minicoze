import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Form,
  Input,
  Modal,
  Popconfirm,
  Spin,
  Tooltip,
} from 'antd';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import { EmptyState } from '@/components/EmptyState';
import { StatusTag } from '@/components/StatusTag';
import { workflowApi } from '@/service/workflow';
import { useSpaceStore } from '@/stores/space';
import { formatTime } from '@/utils/format';
import type { Workflow } from '@/service/types';

export function WorkflowList() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = App.useApp();
  const space = useSpaceStore((s) => s.currentSpace);

  const [createVisible, setCreateVisible] = useState(false);
  // 空间还没加载出来时不要兜底成 1 号：那会把工作流建/查到别人的空间里。
  // space_id 是雪花 ID（i64 的字符串形态），必须 String() 归一，严禁 Number()
  const spaceId = space ? String(space.space_id) : '';

  const { data: workflows = [], isLoading } = useQuery({
    queryKey: ['workflows', spaceId],
    queryFn: () => workflowApi.list(spaceId),
    enabled: !!spaceId,
  });

  const createMutation = useMutation({
    mutationFn: workflowApi.create,
    onSuccess: (wf) => {
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
      setCreateVisible(false);
      message.success('创建成功，开始编排你的工作流吧');
      navigate(`/workflow/${wf.workflow_id}`);
    },
    onError: (e) => message.error(e.message),
  });

  const publishMutation = useMutation({
    mutationFn: (id: number) => workflowApi.publish(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
      message.success('发布成功，可在智能体技能中挂载');
    },
    onError: (e) => message.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => workflowApi.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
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
    <>
      <div className="page-header" style={{ marginBottom: 16 }}>
        <span className="page-subtitle" style={{ marginTop: 0 }}>
          共 {workflows.length} 个工作流
        </span>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          disabled={!spaceId}
          onClick={() => setCreateVisible(true)}
        >
          创建工作流
        </Button>
      </div>

      {workflows.length === 0 ? (
        <EmptyState description="还没有工作流，创建第一个开始流程编排">
          <Button
            type="primary"
            icon={<PlusOutlined />}
            disabled={!spaceId}
            onClick={() => setCreateVisible(true)}
          >
            创建工作流
          </Button>
        </EmptyState>
      ) : (
        <div className="bot-grid">
          {workflows.map((wf) => (
            <WorkflowCard
              key={wf.workflow_id}
              wf={wf}
              onOpen={() => navigate(`/workflow/${wf.workflow_id}`)}
              onPublish={() => publishMutation.mutate(wf.workflow_id)}
              onDelete={() => deleteMutation.mutate(wf.workflow_id)}
              publishing={publishMutation.isPending}
            />
          ))}
        </div>
      )}

      <Modal
        title="创建工作流"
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
            })
          }
        >
          <Form.Item
            name="name"
            label="名称"
            rules={[{ required: true, message: '请输入名称' }]}
          >
            <Input placeholder="给工作流起个名字" />
          </Form.Item>
          <Form.Item name="description" label="描述">
            <Input.TextArea placeholder="一句话介绍它的用途（选填）" rows={3} />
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
    </>
  );
}

function WorkflowCard({
  wf,
  onOpen,
  onPublish,
  onDelete,
  publishing,
}: {
  wf: Workflow;
  onOpen: () => void;
  onPublish: () => void;
  onDelete: () => void;
  publishing: boolean;
}) {
  const nodeCount = wf.graph.nodes.length;
  const lineCount = wf.graph.edges.length;

  return (
    <div className="bot-card" onClick={onOpen}>
      <div className="bot-card-top">
        <div
          className="bot-card-emoji"
          style={{
            background: 'var(--mc-blue-bg)',
          }}
        >
          🧩
        </div>
        <div className="bot-card-head">
          <div className="bot-card-name">
            <span className="bot-card-name-text" title={wf.name}>
              {wf.name}
            </span>
            <StatusTag tone={wf.status === 'published' ? 'success' : 'warning'}>
              {wf.status === 'published' ? '已发布' : '草稿'}
            </StatusTag>
          </div>
          <div className="bot-card-time">
            更新于 {formatTime(wf.updated_at)}
          </div>
        </div>
      </div>

      <div className="bot-card-desc">
        {wf.description || '暂无描述，点击进入画布编排它'}
      </div>

      <div className="bot-card-foot" onClick={(e) => e.stopPropagation()}>
        <span>
          {nodeCount} 节点 · {lineCount} 连线
        </span>
        <div className="bot-card-actions">
          <Tooltip title="编辑">
            <Button type="text" icon={<EditOutlined />} onClick={onOpen} />
          </Tooltip>
          {wf.status === 'draft' && (
            <Popconfirm title="发布工作流" okText="发布" onConfirm={onPublish}>
              <Button type="text" size="small" loading={publishing}>
                发布
              </Button>
            </Popconfirm>
          )}
          <Popconfirm
            title="删除工作流"
            description="删除后不可恢复，确定删除？"
            okText="删除"
            okButtonProps={{ danger: true }}
            onConfirm={onDelete}
          >
            <Button type="text" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </div>
      </div>
    </div>
  );
}

export default WorkflowList;
