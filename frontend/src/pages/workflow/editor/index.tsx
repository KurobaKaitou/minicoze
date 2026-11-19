import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App,
  Button,
  Drawer,
  Dropdown,
  Empty,
  Flex,
  Form,
  Input,
  Modal,
  Spin,
  Tooltip,
  Typography,
} from 'antd';
import {
  ArrowLeftOutlined,
  CaretRightOutlined,
  MoreOutlined,
  RedoOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import {
  EditorRenderer,
  FreeLayoutEditorProvider,
  useClientContext,
  useService,
} from '@flowgram.ai/free-layout-editor';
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
import { useEditorProps } from './editor-props';
import { TestRunDrawer } from './test-run';
import { CanvasToolbar } from './canvas-toolbar';
import { ChecklistDrawer } from './ChecklistDrawer';
import { editorBus, useEditorUiStore } from './editor-bus';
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
  const { message, modal } = App.useApp();
  const nodePanelOpen = useEditorUiStore((s) => s.nodePanelOpen);
  const testRunOpen = useEditorUiStore((s) => s.testRunOpen);
  const setTestRunOpen = useEditorUiStore((s) => s.setTestRunOpen);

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
  const [saveState, setSaveState] = useState<
    'idle' | 'saving' | 'saved' | 'error'
  >('idle');
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  /** 检查清单：发布前校验的问题清单（Dify 同款交互） */
  const [publishIssues, setPublishIssues] = useState<
    { nodeId: string; nodeTitle: string; message: string }[] | null
  >(null);
  /** 发布确认弹窗（含发布说明） */
  const [publishFormOpen, setPublishFormOpen] = useState(false);
  /** 便签放置模式：点击工具条后画布下一次点击落便签 */
  const [notePlacing, setNotePlacing] = useState(false);
  const [historyVisible, setHistoryVisible] = useState(false);
  const [historyRecords, setHistoryRecords] = useState<WorkflowVersionInfo[]>(
    [],
  );

  /** 草稿当前 commit_id：saveDraft 的乐观锁基准，保存成功后跟着返回值走 */
  const commitRef = useRef<string>('');

  // 切换工作流时同步文档数据（渲染期重置模式）；缺端点的画布自动补种 start/end
  const [syncedId, setSyncedId] = useState<string | null>(null);
  // 画布节点数（自动保存回调维护）：只剩端点时显示空画布引导
  const [nodeCount, setNodeCount] = useState(0);
  if (wfQuery.data && wfQuery.data.meta.id !== syncedId) {
    setSyncedId(wfQuery.data.meta.id);
    const seeded = withEndpointSeeds(
      parseGraphSchema(wfQuery.data.draft.schema_json),
    );
    setInitialData(seeded);
    setNodeCount(seeded.nodes.length);
  }

  // commit 基准在 detail 每次到手后对齐（含发布后的重拉）；ref 不能在渲染期赋值
  useEffect(() => {
    if (wfQuery.data) commitRef.current = wfQuery.data.draft.commit_id;
  }, [wfQuery.data]);

  const latestGraphRef = useRef<WorkflowGraphJSON | null>(null);
  const handleSave = useCallback(
    async (graph: WorkflowGraphJSON) => {
      latestGraphRef.current = graph;
      setNodeCount(graph.nodes.length);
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
        setLastSavedAt(Date.now());
      } catch {
        // 乐观锁冲突（试运行 ensureSave 可能刚推进 commit）→ 拉最新基准重试一次
        try {
          const detail = await workflowApi.get(workflowId ?? '');
          commitRef.current = detail.draft.commit_id;
          const { commit_id } = await attempt();
          commitRef.current = commit_id;
          setSaveState('saved');
          setLastSavedAt(Date.now());
        } catch (e2) {
          setSaveState('error');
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

  /** 导出当前画布为 JSON 文件（混合 schema 原文，可直接再导入） */
  const exportGraphJSON = () => {
    const schema = latestGraphRef.current
      ? toCanvasDocJSON(latestGraphRef.current)
      : (wfQuery.data?.draft.schema_json ?? '');
    const blob = new Blob([schema], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${wfQuery.data?.meta.name ?? 'workflow'}.canvas.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importFileRef = useRef<HTMLInputElement | null>(null);
  const onImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !workflowId) return;
    let graph: WorkflowGraphJSON;
    try {
      graph = parseGraphSchema(await file.text());
    } catch {
      message.error('文件不是合法 JSON');
      return;
    }
    if (graph.nodes.length === 0) {
      message.error('文件里没有可识别的画布节点');
      return;
    }
    const issues = validateGraph(graph);
    modal.confirm({
      title: '导入画布',
      width: 460,
      content:
        `文件包含 ${graph.nodes.length} 个节点，将覆盖当前草稿。` +
        (issues.length > 0
          ? `（注意：校验发现 ${issues.length} 个问题，导入后可继续修改）`
          : ''),
      okText: '导入',
      onOk: async () => {
        try {
          // 乐观锁：拉最新基准再覆盖
          const detail = await workflowApi.get(workflowId);
          const { commit_id } = await workflowApi.saveDraft({
            workflow_id: workflowId,
            schema_json: toCanvasDocJSON(graph),
            base_commit_id: detail.draft.commit_id,
          });
          commitRef.current = commit_id;
          await queryClient.invalidateQueries({
            queryKey: ['workflow', workflowId],
          });
          message.success('画布已导入');
        } catch (err) {
          message.error(err instanceof Error ? err.message : '导入失败');
        }
      },
    });
  };

  const publishMutation = useMutation({
    mutationFn: ({
      description,
      commitId,
    }: {
      description: string;
      commitId: string;
    }) =>
      // 发布精确 commit：校验过的就是即将发布的（快照不可变语义）
      workflowApi.publish({
        workflow_id: workflowId ?? '',
        commit_id: commitId,
        description,
      }),
    onSuccess: ({ version }) => {
      // 发布后 meta.latest_version 变化，重拉 detail 同步状态标签
      queryClient.invalidateQueries({ queryKey: ['workflow', workflowId] });
      queryClient.invalidateQueries({ queryKey: ['workflows'] });
      setPublishFormOpen(false);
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
  /** 自动保存状态：收拢在名称右侧，失败时给一键重试（保存的改动不能无声丢失） */
  const saveIndicator =
    saveState === 'saving' ? (
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        保存中…
      </Typography.Text>
    ) : saveState === 'saved' && lastSavedAt ? (
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        已保存 {formatTime(lastSavedAt)}
      </Typography.Text>
    ) : saveState === 'error' ? (
      <Typography.Text
        type="danger"
        style={{ fontSize: 12, cursor: 'pointer' }}
        onClick={() => {
          if (latestGraphRef.current) handleSave(latestGraphRef.current);
        }}
      >
        保存失败 · 点击重试
      </Typography.Text>
    ) : null;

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
        {saveIndicator}
        <Flex gap={8} style={{ marginLeft: 'auto' }} align="center">
          <HeaderUndoRedo />
          <Button
            icon={<CaretRightOutlined />}
            onClick={() => setTestRunOpen(!testRunOpen)}
          >
            预览
          </Button>
          <Button onClick={() => historyMutation.mutate()}>历史</Button>
          <Dropdown
            trigger={['click']}
            menu={{
              items: [
                { key: 'export', label: '导出画布 JSON' },
                { key: 'import', label: '导入画布 JSON' },
              ],
              onClick: ({ key }) => {
                if (key === 'export') exportGraphJSON();
                if (key === 'import') importFileRef.current?.click();
              },
            }}
          >
            <Button icon={<MoreOutlined />} title="更多操作" />
          </Dropdown>
          <Button
            type="primary"
            loading={publishMutation.isPending}
            onClick={async () => {
              // 校验实时画布（刷新后 latestGraphRef 可能为空，不能兜底成空图）
              const graph =
                editorBus.getCurrentGraph() as WorkflowGraphJSON | null;
              if (!graph) {
                message.warning('编辑器尚未就绪，请稍后再试');
                return;
              }
              const issues = validateGraph(graph);
              if (issues.length > 0) {
                setPublishIssues(issues);
                return;
              }
              setPublishFormOpen(true);
            }}
          >
            发布
          </Button>
        </Flex>
      </div>
      {/* DSL 导入的隐藏文件选择器 */}
      <input
        ref={importFileRef}
        type="file"
        accept="application/json,.json"
        style={{ display: 'none' }}
        onChange={onImportFile}
      />

      <FreeLayoutEditorProvider {...editorProps}>
        <NodePanelProvider>
          <EditorServicesBridge
            bridgeRef={dragLineEndRef}
            workflowId={workflowId ?? ''}
            commitRef={commitRef}
          />
          <div
            className={`wf-body${testRunOpen ? ' testrun-open' : ''}${nodePanelOpen ? ' panel-open' : ''}`}
          >
            <CanvasDropArea
              showGuide={nodeCount <= 2}
              notePlacing={notePlacing}
              onPlaceNote={() => setNotePlacing(false)}
            >
              <EditorRenderer className="wf-canvas" />
              <CanvasToolbar
                notePlacing={notePlacing}
                onToggleNotePlacing={() => setNotePlacing((v) => !v)}
              />
            </CanvasDropArea>
          </div>
          {/* 试运行底部抽屉（Dify 预览样式）：画布上下压缩但仍可见高亮联动 */}
          <TestRunDrawer
            open={testRunOpen}
            onClose={() => setTestRunOpen(false)}
            workflowId={workflowId ?? ''}
            commitRef={commitRef}
          />

          {/* 发布前检查清单：问题逐条定位到画布节点 */}
          <ChecklistDrawer
            open={!!publishIssues}
            issues={publishIssues ?? []}
            onClose={() => setPublishIssues(null)}
            onEdit={() => setPublishIssues(null)}
          />

          {/* 发布确认：发布说明随版本快照落库（publish.description） */}
          <Modal
            title="发布工作流"
            open={publishFormOpen}
            onCancel={() => setPublishFormOpen(false)}
            footer={null}
            width={440}
            destroyOnHidden
          >
            <Form
              layout="vertical"
              onFinish={async (values) => {
                try {
                  // 先保存（画布当前状态）拿 commit，发布的就是刚校验过的图
                  const commitId = await editorBus.ensureSaved();
                  publishMutation.mutate({
                    description: values.description ?? '',
                    commitId,
                  });
                } catch (e) {
                  message.error(e instanceof Error ? e.message : '保存失败');
                }
              }}
            >
              <Form.Item name="description" label="发布说明">
                <Input.TextArea
                  rows={3}
                  maxLength={200}
                  placeholder="这一版改了什么（可选，会记录在发布历史里）"
                />
              </Form.Item>
              <Button
                type="primary"
                htmlType="submit"
                block
                loading={publishMutation.isPending}
              >
                发布
              </Button>
            </Form>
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

/** 画布拖放区：便签放置 / 右键菜单（空白加节点/节点操作） */
function CanvasDropArea({
  children,
  showGuide,
  notePlacing,
  onPlaceNote,
}: {
  children: React.ReactNode;
  showGuide: boolean;
  notePlacing: boolean;
  onPlaceNote: () => void;
}) {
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

  /** 引导卡片里的快捷添加按钮：固定落在默认视区中央 */
  const addGuideNode = (type: (typeof ADDABLE_NODE_TYPES)[number]) => {
    ctx.document.createWorkflowNodeByType(
      type,
      { x: 420, y: 200 },
      {
        data: { title: NODE_KIND_META[type].title },
      },
    );
  };

  return (
    <div
      className={`wf-canvas-wrap${notePlacing ? ' note-placing' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={onDrop}
      onContextMenu={(e) => {
        if (notePlacing) return;
        menuRef.current?.open(e);
      }}
      onClick={(e) => {
        if (notePlacing) {
          // 落便签并退出放置模式；落在已有节点上无妨（位置可能重叠，用户可拖开）
          const pos = mouseToCanvas(e);
          ctx.document.createWorkflowNodeByType('note', pos, {
            data: { title: '便签', content: '', color: 'yellow' },
          });
          onPlaceNote();
          return;
        }
        menuRef.current?.close();
      }}
    >
      {children}
      {notePlacing && (
        <div className="note-placing-tip">点击画布放置便签 · Esc 取消</div>
      )}
      {showGuide && !notePlacing && (
        <div className="canvas-guide">
          <div className="canvas-guide-title">
            用左上工具条添加节点，开始编排
          </div>
          <div className="canvas-guide-sub">
            连出流程：开始 → 处理 → 结束；也可以拖线松手快速加节点
          </div>
          <Flex gap={8} justify="center">
            {(['llm', 'text', 'condition'] as const).map((t) => (
              <Button key={t} size="small" onClick={() => addGuideNode(t)}>
                + {NODE_KIND_META[t].title}
              </Button>
            ))}
          </Flex>
        </div>
      )}
      <CanvasContextMenu
        registerHandlers={registerHandlers}
        onOpenDetail={openDetailById}
      />
    </div>
  );
}

/** header 的撤销/重做：能力句柄由 CanvasToolbar 注册到 editorBus（useUndoRedo 仅 Provider 内可用） */
function HeaderUndoRedo() {
  const { canUndo, canRedo } = useEditorUiStore();
  return (
    <>
      <Tooltip title="撤销">
        <Button
          size="small"
          type="text"
          icon={<UndoOutlined />}
          disabled={!canUndo}
          onClick={() => editorBus.undo()}
        />
      </Tooltip>
      <Tooltip title="重做">
        <Button
          size="small"
          type="text"
          icon={<RedoOutlined />}
          disabled={!canRedo}
          onClick={() => editorBus.redo()}
        />
      </Tooltip>
    </>
  );
}

/** header 的撤销/重做：能力句柄由 CanvasToolbar 注册到 editorBus（useUndoRedo 仅 Provider 内可用） */
function EditorServicesBridge({
  bridgeRef,
  workflowId,
  commitRef,
}: {
  bridgeRef: { current: EditorBridge | null };
  workflowId: string;
  commitRef: { current: string };
}) {
  const panelService = useService<WorkflowNodePanelService>(
    WorkflowNodePanelService,
  );
  const ctx = useClientContext();
  useEffect(() => {
    // 定位：选中 + 画布滚动到节点中心（scroll 增量按视口中心换算，方向实测校准）
    const locateNode = (nodeId: string): boolean => {
      const node = ctx.document
        .getAllNodes()
        .find((n) => String(n.id) === nodeId);
      if (!node) return false;
      try {
        const config = (
          ctx.playground as unknown as {
            config: {
              getClientBounds(): {
                x: number;
                y: number;
                width: number;
                height: number;
              };
              getPosFromMouseEvent(
                e: { clientX: number; clientY: number },
                withScale?: boolean,
              ): { x: number; y: number };
              updateConfig(props: Record<string, unknown>): void;
              scrollData?: { scrollX: number; scrollY: number };
              zoom: number;
            };
          }
        ).config;
        const b = (
          node as unknown as {
            bounds: { x: number; y: number; width: number; height: number };
          }
        ).bounds;
        const rect = config.getClientBounds();
        const center = config.getPosFromMouseEvent(
          {
            clientX: rect.x + rect.width / 2,
            clientY: rect.y + rect.height / 2,
          },
          true,
        );
        const dx = b.x + b.width / 2 - center.x;
        const dy = b.y + b.height / 2 - center.y;
        config.updateConfig({
          scrollX: (config.scrollData?.scrollX ?? 0) + dx,
          scrollY: (config.scrollData?.scrollY ?? 0) + dy,
        });
      } catch {
        // 滚动失败不阻塞：至少保持选中反馈
      }
      try {
        (node as unknown as { selected?: boolean }).selected = true;
      } catch {
        // 选中失败不阻塞
      }
      return true;
    };
    // 发布前保存（乐观锁重试一次）
    const ensureSaved = async (): Promise<string> => {
      const graph = ctx.document.toJSON() as WorkflowGraphJSON;
      const schema = toCanvasDocJSON(graph);
      const attempt = () =>
        workflowApi.saveDraft({
          workflow_id: workflowId,
          schema_json: schema,
          base_commit_id: commitRef.current,
        });
      try {
        const { commit_id } = await attempt();
        commitRef.current = commit_id;
        return commit_id;
      } catch {
        const detail = await workflowApi.get(workflowId);
        commitRef.current = detail.draft.commit_id;
        const { commit_id } = await attempt();
        commitRef.current = commit_id;
        return commit_id;
      }
    };
    editorBus.register({
      locateNode,
      getCurrentGraph: () => ctx.document.toJSON(),
      ensureSaved,
    });
    bridgeRef.current = {
      async onDragLineEnd(params: {
        mousePos: { x: number; y: number };
        fromPort?: unknown;
        toPort?: unknown;
      }) {
        // toPort 非空 = 松手已连上目标端口（连线已建立），只对"落在空白"弹面板
        if (!params.fromPort || params.toPort) return;
        await panelService.call({
          panelPosition: params.mousePos,
          fromPort: params.fromPort as never,
          enableBuildLine: true,
        });
      },
    };
  }, [panelService, bridgeRef, ctx, workflowId, commitRef]);
  return null;
}

export default WorkflowEditorPage;
