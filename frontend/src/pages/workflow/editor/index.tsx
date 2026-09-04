import { useCallback, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Empty, Flex, Spin, Tag, Tooltip, Typography } from 'antd';
import {
  ArrowLeftOutlined,
  CaretRightOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import {
  EditorRenderer,
  FreeLayoutEditorProvider,
  useClientContext,
  usePlaygroundTools,
} from '@flowgram.ai/free-layout-editor';
import '@flowgram.ai/free-layout-editor/index.css';
import { workflowApi } from '@/service/workflow';
import { NODE_KIND_META, ADDABLE_NODE_TYPES } from './nodes/constants';
import { useEditorProps } from './editor-props';
import { TestRunDrawer } from './test-run';
import type { WorkflowGraphJSON } from '@/service/types';
import './editor.css';

export function WorkflowEditorPage() {
  const { workflowId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = App.useApp();

  const wfQuery = useQuery({
    queryKey: ['workflow', workflowId],
    queryFn: () => workflowApi.detail(Number(workflowId)),
    enabled: !!workflowId,
    retry: false,
  });

  const [initialData, setInitialData] = useState<WorkflowGraphJSON | null>(
    null,
  );
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>(
    'idle',
  );
  const [testRunOpen, setTestRunOpen] = useState(false);

  // 切换工作流时同步文档数据（渲染期重置模式）
  const [syncedId, setSyncedId] = useState<number | null>(null);
  if (wfQuery.data && wfQuery.data.workflow_id !== syncedId) {
    setSyncedId(wfQuery.data.workflow_id);
    setInitialData(wfQuery.data.graph);
  }

  const handleSave = useCallback(
    async (graph: WorkflowGraphJSON) => {
      setSaveState('saving');
      try {
        await workflowApi.update({ workflow_id: Number(workflowId), graph });
        setSaveState('saved');
      } catch {
        setSaveState('idle');
      }
    },
    [workflowId],
  );

  const publishMutation = useMutation({
    mutationFn: () => workflowApi.publish(Number(workflowId)),
    onSuccess: (wf) => {
      queryClient.setQueryData(['workflow', workflowId], wf);
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
      message.success('发布成功，可在智能体技能中挂载');
    },
    onError: (e) => message.error(e.message),
  });

  const editorProps = useEditorProps(
    initialData ?? { nodes: [], edges: [] },
    handleSave,
  );

  if (wfQuery.isLoading) {
    return (
      <div className="page-loading">
        <Spin size="large" />
      </div>
    );
  }

  if (wfQuery.isError || !wfQuery.data || !initialData) {
    return (
      <div className="placeholder-wrap">
        <Empty description="工作流不存在，它可能已被删除">
          <Button type="primary" onClick={() => navigate('/library')}>
            返回资源库
          </Button>
        </Empty>
      </div>
    );
  }

  const wf = wfQuery.data;
  const saveText =
    saveState === 'saving'
      ? '保存中…'
      : saveState === 'saved'
        ? '已自动保存'
        : '';

  return (
    <div className="wf-shell">
      <div className="wf-header">
        <Link to="/library" className="wf-header-back" title="返回资源库">
          <ArrowLeftOutlined />
        </Link>
        <div className="ide-header-title">
          <span className="ide-header-name">{wf.name}</span>
          <Tag color={wf.status === 'published' ? 'success' : 'warning'}>
            {wf.status === 'published' ? '已发布' : '草稿'}
          </Tag>
        </div>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {saveText}
        </Typography.Text>
        <Flex gap={8} style={{ marginLeft: 'auto' }} align="center">
          <Button
            icon={<CaretRightOutlined />}
            onClick={() => setTestRunOpen(true)}
          >
            试运行
          </Button>
          <Button
            type="primary"
            loading={publishMutation.isPending}
            onClick={() => publishMutation.mutate()}
          >
            发布
          </Button>
        </Flex>
      </div>

      <FreeLayoutEditorProvider {...editorProps}>
        <div className="wf-body">
          <NodePalette />
          <EditorRenderer className="wf-canvas" />
          <TestRunDrawer
            open={testRunOpen}
            onClose={() => setTestRunOpen(false)}
          />
        </div>
      </FreeLayoutEditorProvider>
    </div>
  );
}

/** 左侧节点面板：点击往画布添加节点（需在 Provider 内使用 useClientContext） */
function NodePalette() {
  const ctx = useClientContext();
  const tools = usePlaygroundTools();
  const [added, setAdded] = useState(0);

  const addNode = (type: (typeof ADDABLE_NODE_TYPES)[number]) => {
    const meta = NODE_KIND_META[type];
    const pos = { x: 420 + (added % 5) * 48, y: 160 + added * 40 };
    ctx.document.createWorkflowNodeByType(type, pos, {
      data: { title: meta.title },
    });
    setAdded((n) => n + 1);
    tools.fitView(false);
  };

  return (
    <div className="wf-palette">
      <div className="wf-palette-title">
        <PlusOutlined /> 添加节点
      </div>
      {ADDABLE_NODE_TYPES.map((type) => {
        const meta = NODE_KIND_META[type];
        return (
          <Tooltip key={type} title={meta.description} placement="right">
            <div className="wf-palette-item" onClick={() => addNode(type)}>
              <span
                className="wf-palette-icon"
                style={{ background: meta.color }}
              >
                {meta.icon}
              </span>
              <span>{meta.title}</span>
            </div>
          </Tooltip>
        );
      })}
    </div>
  );
}

export default WorkflowEditorPage;
