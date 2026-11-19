import { useEffect, useMemo, useState } from 'react';
import {
  useAutoLayout,
  useClientContext,
  usePlaygroundTools,
} from '@flowgram.ai/free-layout-editor';
import { useUndoRedo } from '@flowgram.ai/free-history-plugin';
import { Button, Input, Popover, Tooltip } from 'antd';
import {
  CaretRightOutlined,
  DragOutlined,
  DownOutlined,
  QuestionCircleOutlined,
  SearchOutlined,
  UpOutlined,
} from '@ant-design/icons';
import { NODE_KIND_META, EDITOR_ONLY_TYPES } from './nodes/constants';
import { filterNodeGroups } from './node-groups';
import type { WorkflowNodeTypeValue } from './nodes/constants';
import { useEditorUiStore, editorBus } from './editor-bus';

type AddableType = Exclude<WorkflowNodeTypeValue, 'note'>;

/**
 * 虚拟按住空格：FlowGram 的画布平移条件是 isGrab() && isPressingSpaceBar
 * （core 内 mousedown 处理器），抓手模式用它把「按住拖动」变成直接拖动。
 */
function setVirtualSpaceHold(playground: unknown, pressing: boolean): void {
  const editorState = (
    playground as { editorState?: { isPressingSpaceBar: boolean } }
  ).editorState;
  if (editorState) editorState.isPressingSpaceBar = pressing;
}

/**
 * 画布悬浮工具条（Dify 同款布局）：
 *  - 左上垂直条：指针/抓手模式、添加节点（弹层）、添加注释（放置模式）、自动整理、帮助
 *  - 右下 cluster：撤销/重做（经 editorBus 暴露给 header）、缩放、适应画布
 * 全部在 FreeLayoutEditorProvider 内渲染（依赖 useClientContext / usePlaygroundTools）。
 */

/** 视口中心的画布坐标：合成伪鼠标事件走官方坐标换算 */
function viewportCenterPos(ctx: ReturnType<typeof useClientContext>): {
  x: number;
  y: number;
} {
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
      };
    }
  ).config;
  const rect = config.getClientBounds();
  return config.getPosFromMouseEvent(
    { clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2 },
    true,
  );
}

export function CanvasToolbar({
  notePlacing,
  onToggleNotePlacing,
}: {
  notePlacing: boolean;
  onToggleNotePlacing: () => void;
}) {
  const ctx = useClientContext();
  const tools = usePlaygroundTools();
  const autoLayout = useAutoLayout();
  const setUndoRedo = useEditorUiStore((s) => s.setUndoRedo);
  const { canUndo, canRedo, undo, redo } = useUndoRedo();
  const [zoom, setZoom] = useState(1);
  const [cursorState, setCursorState] = useState<'SELECT' | 'GRAB'>('SELECT');
  const [addOpen, setAddOpen] = useState(false);
  const [keyword, setKeyword] = useState('');

  // zoom / cursorState 不主动推事件，轮询最低成本同步展示
  useEffect(() => {
    const timer = setInterval(() => {
      setZoom(Math.round(tools.zoom * 100));
      const state = String(tools.cursorState) as 'SELECT' | 'GRAB';
      setCursorState(state);
    }, 400);
    return () => clearInterval(timer);
  }, [tools]);

  // 撤销/重做能力与句柄暴露给 header（editorBus；部分注册——unregister 会清掉
  // EditorServicesBridge 注册的 getCurrentGraph/ensureSaved/locateNode，不能整表清除）
  useEffect(() => {
    setUndoRedo(canUndo, canRedo);
    editorBus.register({ undo, redo });
  }, [canUndo, canRedo, undo, redo, setUndoRedo]);

  const createNodeAtCenter = (type: AddableType) => {
    const meta = NODE_KIND_META[type];
    ctx.document.createWorkflowNodeByType(type, viewportCenterPos(ctx), {
      data: { title: meta.title },
    });
    setAddOpen(false);
    setKeyword('');
  };

  const groups = useMemo(
    () =>
      filterNodeGroups(keyword, (t) => NODE_KIND_META[t]).map((g) => ({
        ...g,
        types: g.types.filter((t) => !EDITOR_ONLY_TYPES.includes(t as never)),
      })),
    [keyword],
  );

  const setMode = (mode: 'SELECT' | 'GRAB') => {
    tools.setCursorState(mode as never);
    setVirtualSpaceHold(ctx.playground, mode === 'GRAB');
    setCursorState(mode);
  };

  return (
    <>
      {/* 左上：模式 / 添加 / 注释 / 整理 / 帮助 */}
      <div className="canvas-float-bar">
        <Tooltip title="指针模式（选中/框选）" placement="right">
          <Button
            type="text"
            className={`float-bar-btn${cursorState === 'SELECT' ? ' active' : ''}`}
            icon={<CaretRightOutlined rotate={-45} />}
            onClick={() => setMode('SELECT')}
          />
        </Tooltip>
        <Tooltip title="抓手模式（平移画布）" placement="right">
          <Button
            type="text"
            className={`float-bar-btn${cursorState === 'GRAB' ? ' active' : ''}`}
            icon={<DragOutlined />}
            onClick={() => setMode('GRAB')}
          />
        </Tooltip>
        <Popover
          open={addOpen}
          onOpenChange={setAddOpen}
          trigger="click"
          placement="rightTop"
          content={
            <div
              className="node-picker"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <Input
                size="small"
                prefix={<SearchOutlined />}
                placeholder="搜索节点"
                autoFocus
                allowClear
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
              <div className="node-picker-body">
                {groups.map((group) => (
                  <div key={group.key} className="wf-palette-group">
                    <div className="wf-palette-group-title">{group.title}</div>
                    {group.types.map((type) => {
                      const meta = NODE_KIND_META[type as AddableType];
                      return (
                        <Tooltip
                          key={type}
                          title={meta.description}
                          placement="right"
                        >
                          <div
                            className="wf-palette-item"
                            onClick={() =>
                              createNodeAtCenter(type as AddableType)
                            }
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
            </div>
          }
        >
          <Tooltip title="添加节点" placement="right">
            <Button type="text" className="float-bar-btn" icon={<PlusIcon />} />
          </Tooltip>
        </Popover>
        <Tooltip
          title={notePlacing ? '点击画布放置便签（Esc 取消）' : '添加注释便签'}
          placement="right"
        >
          <Button
            type="text"
            className={`float-bar-btn${notePlacing ? ' active' : ''}`}
            icon={<span className="float-bar-note-icon">📝</span>}
            onClick={onToggleNotePlacing}
          />
        </Tooltip>
        <Tooltip title="自动整理布局" placement="right">
          <Button
            type="text"
            className="float-bar-btn"
            icon={<span className="float-bar-note-icon">🔀</span>}
            onClick={() => autoLayout()}
          />
        </Tooltip>
        <HelpPopover />
      </div>

      {/* 右下：缩放 cluster（撤销/重做在 header，经 editorBus） */}
      <div className="canvas-zoom-cluster">
        <Button
          size="small"
          type="text"
          disabled={!canUndo}
          onClick={() => editorBus.undo()}
          title="撤销"
        >
          ↶
        </Button>
        <Button
          size="small"
          type="text"
          disabled={!canRedo}
          onClick={() => editorBus.redo()}
          title="重做"
        >
          ↷
        </Button>
        <span className="canvas-toolbar-divider" />
        <Button
          size="small"
          type="text"
          onClick={() => tools.zoomout()}
          disabled={tools.zoom <= 0.25}
          title="缩小"
        >
          <DownOutlined style={{ fontSize: 11 }} />
        </Button>
        <span className="canvas-toolbar-zoom">{zoom}%</span>
        <Button
          size="small"
          type="text"
          onClick={() => tools.zoomin()}
          disabled={tools.zoom >= 2}
          title="放大"
        >
          <UpOutlined style={{ fontSize: 11 }} />
        </Button>
        <span className="canvas-toolbar-divider" />
        <Button
          size="small"
          type="text"
          onClick={() => tools.fitView(false)}
          title="适应画布"
        >
          ⛶
        </Button>
      </div>
    </>
  );
}

function PlusIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M7 1v12M1 7h12"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function HelpPopover() {
  return (
    <Popover
      title="快捷操作"
      placement="rightTop"
      trigger="click"
      content={
        <div className="canvas-help-list">
          {[
            ['双击节点', '打开详细配置面板'],
            ['拖线到空白', '弹出面板添加节点并自动连线'],
            ['拖线到节点', '连接该节点（松手自动吸附端口）'],
            ['右键空白', '在光标处添加节点'],
            ['右键节点', '详细配置 / 复制 / 删除'],
            ['Delete 键', '删除选中节点'],
            ['空格 + 拖动', '抓手模式下平移画布'],
          ].map(([key, desc]) => (
            <div key={key} className="canvas-help-row">
              <b>{key}</b>
              <span>{desc}</span>
            </div>
          ))}
        </div>
      }
    >
      <Button
        type="text"
        className="float-bar-btn"
        icon={<QuestionCircleOutlined />}
        title="快捷键与操作说明"
      />
    </Popover>
  );
}
