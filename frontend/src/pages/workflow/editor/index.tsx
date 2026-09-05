import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Drawer,
  Empty,
  Flex,
  Modal,
  Spin,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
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
  useService,
  WorkflowOperationBaseService,
} from '@flowgram.ai/free-layout-editor';
import { useUndoRedo } from '@flowgram.ai/free-history-plugin';
import { useAutoLayout } from '@flowgram.ai/free-layout-editor';
import { WorkflowNodePanelService } from '@flowgram.ai/free-node-panel-plugin';
import type { EditorBridge } from './editor-props';
import { NodePanelProvider } from './node-panel-context';
import '@flowgram.ai/free-layout-editor/index.css';
import { validateGraph, workflowApi } from '@/service/workflow';
import { formatTime } from '@/utils/format';
import type { WorkflowPublishRecord } from '@/service/types';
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
  const [publishIssues, setPublishIssues] = useState<
    { nodeId: string; nodeTitle: string; message: string }[] | null
  >(null);
  const [historyVisible, setHistoryVisible] = useState(false);
  const [historyRecords, setHistoryRecords] = useState<WorkflowPublishRecord[]>(
    [],
  );

  // 切换工作流时同步文档数据（渲染期重置模式）
  const [syncedId, setSyncedId] = useState<number | null>(null);
  if (wfQuery.data && wfQuery.data.workflow_id !== syncedId) {
    setSyncedId(wfQuery.data.workflow_id);
    setInitialData(wfQuery.data.graph);
  }

  const latestGraphRef = useRef<WorkflowGraphJSON | null>(null);
  const handleSave = useCallback(
    async (graph: WorkflowGraphJSON) => {
      latestGraphRef.current = graph;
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

  const historyMutation = useMutation({
    mutationFn: () => workflowApi.publishHistory(Number(workflowId)),
    onSuccess: (records) => {
      setHistoryRecords(records);
      setHistoryVisible(true);
    },
    onError: (e) => message.error(e.message),
  });

  const publishMutation = useMutation({
    mutationFn: () => workflowApi.publish(Number(workflowId)),
    onSuccess: (wf) => {
      queryClient.setQueryData(['workflow', workflowId], wf);
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
      message.success('发布成功，可在智能体技能中挂载');
    },
    onError: (e) => message.error(e.message),
  });

  // 拖线松手未连接目标 → 由 React 层唤起「添加节点」面板（onDragLineEnd 无 ctx）
  const dragLineEndRef = useRef<EditorBridge | null>(null);
  const editorProps = useEditorProps(
    initialData ?? { nodes: [], edges: [] },
    handleSave,
    dragLineEndRef,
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
            onClick={() => setTestRunOpen((v) => !v)}
          >
            试运行
          </Button>
          <Button onClick={() => historyMutation.mutate()}>历史</Button>
          <Button
            type="primary"
            loading={publishMutation.isPending}
            onClick={() => {
              const issues = validateGraph(
                latestGraphRef.current ?? { nodes: [], edges: [] },
              );
              if (issues.length > 0) {
                setPublishIssues(issues);
                return;
              }
              publishMutation.mutate();
            }}
          >
            发布
          </Button>
        </Flex>
      </div>

      <FreeLayoutEditorProvider {...editorProps}>
        <NodePanelProvider>
          <EditorServicesBridge bridgeRef={dragLineEndRef} />
          <div className="wf-body">
            <NodePalette />
            <CanvasDropArea>
              <EditorRenderer className="wf-canvas" />
              <CanvasToolbar />
            </CanvasDropArea>
            <TestRunDrawer
              open={testRunOpen}
              onClose={() => setTestRunOpen(false)}
            />
          </div>

          <Modal
            title="发布校验未通过"
            open={!!publishIssues}
            onCancel={() => setPublishIssues(null)}
            footer={
              <Button type="primary" onClick={() => setPublishIssues(null)}>
                知道了
              </Button>
            }
            width={460}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(publishIssues ?? []).map((issue, i) => (
                <div
                  key={i}
                  style={{
                    border: '1px solid var(--mc-border)',
                    borderRadius: 4,
                    padding: '8px 12px',
                  }}
                >
                  <b>{issue.nodeTitle}</b>
                  <div
                    style={{ fontSize: 12, color: 'var(--mc-text-tertiary)' }}
                  >
                    {issue.message}
                  </div>
                </div>
              ))}
            </div>
          </Modal>

          <Drawer
            title="发布历史"
            placement="right"
            width={380}
            open={historyVisible}
            onClose={() => setHistoryVisible(false)}
            destroyOnHidden
          >
            {historyRecords.length === 0 ? (
              <Empty
                description="还没有发布记录"
                image={Empty.PRESENTED_IMAGE_SIMPLE}
              />
            ) : (
              <div
                style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
              >
                {historyRecords.map((r) => (
                  <div
                    key={r.record_id}
                    style={{
                      border: '1px solid var(--mc-border)',
                      borderRadius: 4,
                      padding: '8px 12px',
                    }}
                  >
                    <Flex justify="space-between">
                      <b>{r.version}</b>
                      <span
                        style={{
                          fontSize: 12,
                          color: 'var(--mc-text-tertiary)',
                        }}
                      >
                        {formatTime(r.published_at)}
                      </span>
                    </Flex>
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--mc-text-secondary)',
                      }}
                    >
                      {r.operator} · {r.remark}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Drawer>
        </NodePanelProvider>
      </FreeLayoutEditorProvider>
    </div>
  );
}

/** 画布拖放区：接收左侧面板拖入的节点 + 右键菜单（空白加节点/节点操作） */
function CanvasDropArea({ children }: { children: React.ReactNode }) {
  const ctx = useClientContext();
  const operationService = useService<{
    deleteNode: (n: unknown) => void;
  }>(WorkflowOperationBaseService);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    canvasPos: { x: number; y: number };
    nodeId: string | null;
    nodeType: string;
    nodeTitle: string;
  } | null>(null);

  const mouseToCanvas = (e: React.MouseEvent) => {
    const config = (
      ctx.playground as unknown as {
        config: {
          getPosFromMouseEvent: (e: MouseEvent) => { x: number; y: number };
        };
      }
    ).config;
    return config.getPosFromMouseEvent(e.nativeEvent);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const type = e.dataTransfer.getData(
      'application/minicoze-node',
    ) as (typeof ADDABLE_NODE_TYPES)[number];
    if (!type || !ADDABLE_NODE_TYPES.includes(type)) return;
    const pos = mouseToCanvas(e);
    ctx.document.createWorkflowNodeByType(type, pos, {
      data: { title: NODE_KIND_META[type].title },
    });
  };

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const pos = mouseToCanvas(e);
    const nodeEl = (e.target as HTMLElement).closest(
      '[data-node-id]',
    ) as HTMLElement | null;
    const nodeId = nodeEl?.dataset.nodeId ?? null;
    const node = nodeId
      ? ctx.document.getAllNodes().find((n) => String(n.id) === nodeId)
      : undefined;
    const jsonData = node?.toJSON() as
      { data?: { title?: string } } | undefined;
    setMenu({
      x: e.clientX,
      y: e.clientY,
      canvasPos: pos,
      nodeId,
      nodeType: String(node?.flowNodeType ?? ''),
      nodeTitle: String(jsonData?.data?.title ?? nodeId ?? ''),
    });
  };

  const closeMenu = () => setMenu(null);

  const copyNode = (nodeId: string) => {
    const json = ctx.document.toJSON() as WorkflowGraphJSON;
    const source = json.nodes.find((n) => n.id === nodeId);
    if (!source) return;
    ctx.document.createWorkflowNodeByType(
      source.type,
      { x: source.position.x + 40, y: source.position.y + 40 },
      { data: { ...source.data, title: `${source.data?.title ?? ''} 副本` } },
    );
  };

  const deleteNodeById = (nodeId: string) => {
    const node = ctx.document
      .getAllNodes()
      .find((n) => String(n.id) === nodeId);
    if (node) operationService.deleteNode(node);
  };

  return (
    <div
      className="wf-canvas-wrap"
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={onDrop}
      onContextMenu={onContextMenu}
      onClick={closeMenu}
    >
      {children}
      {menu && (
        <div
          className="canvas-context-menu"
          style={{ left: menu.x, top: menu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {menu.nodeId ? (
            <>
              <div className="canvas-context-menu-title">{menu.nodeTitle}</div>
              <div
                className="canvas-context-menu-item"
                onClick={() => {
                  copyNode(menu.nodeId!);
                  closeMenu();
                }}
              >
                📋 复制节点
              </div>
              <div
                className="canvas-context-menu-item danger"
                onClick={() => {
                  deleteNodeById(menu.nodeId!);
                  closeMenu();
                }}
              >
                🗑️ 删除节点
              </div>
            </>
          ) : (
            <>
              <div className="canvas-context-menu-title">添加节点</div>
              {ADDABLE_NODE_TYPES.map((type) => (
                <div
                  key={type}
                  className="canvas-context-menu-item"
                  onClick={() => {
                    ctx.document.createWorkflowNodeByType(
                      type,
                      menu.canvasPos,
                      {
                        data: { title: NODE_KIND_META[type].title },
                      },
                    );
                    closeMenu();
                  }}
                >
                  <span
                    className="wf-palette-icon"
                    style={{ background: NODE_KIND_META[type].color }}
                  >
                    {NODE_KIND_META[type].icon}
                  </span>
                  {NODE_KIND_META[type].title}
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** 左侧节点面板：拖拽入画布添加节点（点击为兜底），需在 Provider 内使用 useClientContext */
function NodePalette() {
  const ctx = useClientContext();
  const tools = usePlaygroundTools();
  const [added, setAdded] = useState(0);

  const createNodeAt = (
    type: (typeof ADDABLE_NODE_TYPES)[number],
    position: { x: number; y: number },
  ) => {
    const meta = NODE_KIND_META[type];
    ctx.document.createWorkflowNodeByType(type, position, {
      data: { title: meta.title },
    });
    setAdded((n) => n + 1);
  };

  const addNodeFallback = (type: (typeof ADDABLE_NODE_TYPES)[number]) => {
    createNodeAt(type, { x: 420 + (added % 5) * 48, y: 160 + added * 40 });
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
            <div
              className="wf-palette-item"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/minicoze-node', type);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => addNodeFallback(type)}
            >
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

/** 把 Provider 内的服务桥接给 editorProps 的回调（onDragLineEnd 无 ctx 参数） */
function EditorServicesBridge({
  bridgeRef,
}: {
  bridgeRef: { current: EditorBridge | null };
}) {
  const panelService = useService<WorkflowNodePanelService>(
    WorkflowNodePanelService,
  );
  useEffect(() => {
    bridgeRef.current = {
      async onDragLineEnd(params: {
        mousePos: { x: number; y: number };
        fromPort?: unknown;
      }) {
        if (!params.fromPort) return;
        await panelService.call({
          panelPosition: params.mousePos,
          fromPort: params.fromPort as never,
          enableBuildLine: true,
        });
      },
    };
  }, [panelService, bridgeRef]);
  return null;
}

/** 画布工具条：缩放 / 适应画布 / 撤销重做 / 自动布局（原版同款交互） */
function CanvasToolbar() {
  const tools = usePlaygroundTools();
  const autoLayout = useAutoLayout();
  const { canUndo, canRedo, undo, redo } = useUndoRedo();
  const [zoom, setZoom] = useState(1);

  // 缩放值变化不会主动推事件，轮询最低成本同步展示
  useEffect(() => {
    const timer = setInterval(() => setZoom(Math.round(tools.zoom * 100)), 500);
    return () => clearInterval(timer);
  }, [tools]);

  return (
    <div className="canvas-toolbar">
      <Button
        size="small"
        type="text"
        onClick={() => tools.zoomout()}
        disabled={tools.zoom <= 0.25}
      >
        -
      </Button>
      <span className="canvas-toolbar-zoom">{zoom}%</span>
      <Button
        size="small"
        type="text"
        onClick={() => tools.zoomin()}
        disabled={tools.zoom >= 2}
      >
        +
      </Button>
      <span className="canvas-toolbar-divider" />
      <Button size="small" type="text" onClick={() => tools.fitView(false)}>
        适应画布
      </Button>
      <span className="canvas-toolbar-divider" />
      <Button
        size="small"
        type="text"
        disabled={!canUndo}
        onClick={() => undo()}
      >
        撤销
      </Button>
      <Button
        size="small"
        type="text"
        disabled={!canRedo}
        onClick={() => redo()}
      >
        重做
      </Button>
      <span className="canvas-toolbar-divider" />
      <Button size="small" type="text" onClick={() => autoLayout()}>
        自动布局
      </Button>
    </div>
  );
}

export default WorkflowEditorPage;
