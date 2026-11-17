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
} from '@flowgram.ai/free-layout-editor';
import { useUndoRedo } from '@flowgram.ai/free-history-plugin';
import { useAutoLayout } from '@flowgram.ai/free-layout-editor';
import { WorkflowNodePanelService } from '@flowgram.ai/free-node-panel-plugin';
import { StatusTag } from '@/components/StatusTag';
import type { EditorBridge } from './editor-props';
import { NodePanelProvider } from './node-panel-context';
import {
  CanvasContextMenu,
  type ContextMenuHandlers,
} from './canvas-context-menu';
import { openNodeDetail } from './node-events';
import '@flowgram.ai/free-layout-editor/index.css';
import {
  parseGraphSchema,
  toCanvasDocJSON,
  validateGraph,
  wfStatusOf,
  withEndpointSeeds,
  workflowApi,
} from '@/service/workflow';
import type { WorkflowVersionInfo } from '@/service/workflow';
import { formatTime } from '@/utils/format';
import { NODE_KIND_META, ADDABLE_NODE_TYPES } from './nodes/constants';
import { NODE_GROUPS } from './node-groups';
import { useEditorProps } from './editor-props';
import { TestRunDrawer } from './test-run';
import type { WorkflowGraphJSON } from '@/service/types';
import './editor.css';

/**
 * 右键菜单「详细配置」：按 nodeId 找到画布节点自身登记的打开闭包。
 * 节点未渲染时静默失败（不打断菜单交互）。
 */
function openDetailById(nodeId: string) {
  openNodeDetail(nodeId);
}

export function WorkflowEditorPage() {
  const { workflowId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = App.useApp();

  // M1a 契约：detail = { meta, draft }，画布在 draft.schema_json（JSON 文本）
  const wfQuery = useQuery({
    queryKey: ['workflow', workflowId],
    queryFn: () => workflowApi.get(workflowId ?? ''),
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
  const [historyRecords, setHistoryRecords] = useState<WorkflowVersionInfo[]>(
    [],
  );

  /** 草稿当前 commit_id：saveDraft 的乐观锁基准，保存成功后跟着返回值走 */
  const commitRef = useRef<string>('');

  // 切换工作流时同步文档数据（渲染期重置模式）；缺端点的画布自动补种 start/end
  const [syncedId, setSyncedId] = useState<string | null>(null);
  if (wfQuery.data && wfQuery.data.meta.id !== syncedId) {
    setSyncedId(wfQuery.data.meta.id);
    setInitialData(
      withEndpointSeeds(parseGraphSchema(wfQuery.data.draft.schema_json)),
    );
  }

  // commit 基准在 detail 每次到手后对齐（含发布后的重拉）；ref 不能在渲染期赋值
  useEffect(() => {
    if (wfQuery.data) commitRef.current = wfQuery.data.draft.commit_id;
  }, [wfQuery.data]);

  const latestGraphRef = useRef<WorkflowGraphJSON | null>(null);
  const handleSave = useCallback(
    async (graph: WorkflowGraphJSON) => {
      latestGraphRef.current = graph;
      setSaveState('saving');
      // 保存的是混合 schema：根 = executor Canvas（试运行直接可解析），editor 字段保真
      const schema = toCanvasDocJSON(graph);
      const attempt = () =>
        workflowApi.saveDraft({
          workflow_id: workflowId ?? '',
          schema_json: schema,
          base_commit_id: commitRef.current,
        });
      try {
        const { commit_id } = await attempt();
        commitRef.current = commit_id;
        setSaveState('saved');
      } catch {
        // 乐观锁冲突（试运行 ensureSave 可能刚推进 commit）→ 拉最新基准重试一次
        try {
          const detail = await workflowApi.get(workflowId ?? '');
          commitRef.current = detail.draft.commit_id;
          const { commit_id } = await attempt();
          commitRef.current = commit_id;
          setSaveState('saved');
        } catch (e2) {
          setSaveState('idle');
          // 自动保存失败必须让用户知道，静默吞掉会导致改动在无感知中丢失
          message.error(e2 instanceof Error ? e2.message : '自动保存失败');
        }
      }
    },
    [workflowId, message],
  );

  const historyMutation = useMutation({
    mutationFn: () => workflowApi.listVersions(workflowId ?? ''),
    onSuccess: (records) => {
      setHistoryRecords(records);
      setHistoryVisible(true);
    },
    onError: (e) => message.error(e.message),
  });

  const publishMutation = useMutation({
    mutationFn: () =>
      // commit_id 缺省：后端先落一条 kind=3 快照再以草稿当前内容生成 v{n}
      workflowApi.publish({ workflow_id: workflowId ?? '' }),
    onSuccess: ({ version }) => {
      // 发布后 meta.latest_version 变化，重拉 detail 同步状态标签
      queryClient.invalidateQueries({ queryKey: ['workflow', workflowId] });
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
      message.success(`已发布 ${version.version}，可在智能体技能中挂载`);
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
  const status = wfStatusOf(wf.meta);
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
          <span className="ide-header-name">{wf.meta.name}</span>
          <StatusTag tone={status === 'published' ? 'success' : 'warning'}>
            {status === 'published'
              ? `已发布 ${wf.meta.latest_version}`
              : '草稿'}
          </StatusTag>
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
              workflowId={workflowId ?? ''}
              commitRef={commitRef}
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
                    key={r.id}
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
                        {formatTime(r.created_at)}
                      </span>
                    </Flex>
                    <div
                      style={{
                        fontSize: 12,
                        color: 'var(--mc-text-secondary)',
                      }}
                    >
                      {r.description || '—'}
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
  // 菜单句柄由 CanvasContextMenu 反向注册，这里只负责转发 DOM 事件
  const menuRef = useRef<ContextMenuHandlers | null>(null);
  const registerHandlers = useCallback((handlers: ContextMenuHandlers) => {
    menuRef.current = handlers;
    return () => {
      menuRef.current = null;
    };
  }, []);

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

  return (
    <div
      className="wf-canvas-wrap"
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={onDrop}
      onContextMenu={(e) => menuRef.current?.open(e)}
      onClick={() => menuRef.current?.close()}
    >
      {children}
      <CanvasContextMenu
        registerHandlers={registerHandlers}
        onOpenDetail={openDetailById}
      />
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
      {NODE_GROUPS.map((group) => (
        <div key={group.key} className="wf-palette-group">
          <div className="wf-palette-group-title">{group.title}</div>
          {group.types.map((type) => {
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
      ))}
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
