import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Input } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import {
  useClientContext,
  useService,
  WorkflowOperationBaseService,
  type WorkflowNodeEntity,
} from '@flowgram.ai/free-layout-editor';
import { NODE_KIND_META, type WorkflowNodeTypeValue } from './nodes/constants';
import { filterNodeGroups } from './node-groups';
import type { WorkflowGraphJSON } from '@/service/types';

/** 菜单尺寸（用于边缘翻转，避免溢出窗口） */
const MENU_WIDTH = 232;
const MENU_MAX_HEIGHT = 320;

interface MenuState {
  /** 视口坐标（定位用） */
  x: number;
  y: number;
  /** 画布坐标（创建节点用） */
  canvasPos: { x: number; y: number };
  nodeId: string | null;
  nodeTitle: string;
  /** 开始/结束等系统节点：不提供删除/复制入口（删了加不回来） */
  deleteDisable: boolean;
  copyDisable: boolean;
}

/** 父容器用来驱动菜单开合的句柄 */
export interface ContextMenuHandlers {
  open: (e: React.MouseEvent) => void;
  close: () => void;
}

interface Props {
  /** 由父容器注册到自身的 contextmenu / click 事件上 */
  registerHandlers: (handlers: ContextMenuHandlers) => void | (() => void);
  /** 打开节点详细配置（复用画布节点工具条的入口） */
  onOpenDetail?: (nodeId: string) => void;
}

/**
 * 画布右键菜单：对齐 coze-studio 的画布交互
 * - 空白处右键：搜索 + 分组「添加节点」面板，选中后在光标处创建节点
 * - 节点上右键：详细配置 / 复制 / 删除
 */
export function CanvasContextMenu({ registerHandlers, onOpenDetail }: Props) {
  const ctx = useClientContext();
  const operationService = useService<{
    deleteNode: (n: WorkflowNodeEntity) => void;
  }>(WorkflowOperationBaseService);

  const [menu, setMenu] = useState<MenuState | null>(null);
  const [keyword, setKeyword] = useState('');
  const menuRef = useRef<HTMLDivElement | null>(null);

  /** 把鼠标事件换算成画布坐标 */
  const mouseToCanvas = useCallback(
    (e: React.MouseEvent) =>
      (
        ctx.playground as unknown as {
          config: {
            getPosFromMouseEvent: (ev: MouseEvent) => { x: number; y: number };
          };
        }
      ).config.getPosFromMouseEvent(e.nativeEvent),
    [ctx.playground],
  );

  const close = useCallback(() => setMenu(null), []);

  const open = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const nodeEl = (e.target as HTMLElement).closest(
        '[data-node-id]',
      ) as HTMLElement | null;
      const nodeId = nodeEl?.dataset.nodeId ?? null;
      const node = nodeId
        ? ctx.document.getAllNodes().find((n) => String(n.id) === nodeId)
        : undefined;
      const json = node?.toJSON() as { data?: { title?: string } } | undefined;
      const meta = node?.getNodeMeta() as
        | { deleteDisable?: boolean; copyDisable?: boolean }
        | undefined;
      setKeyword('');
      setMenu({
        x: e.clientX,
        y: e.clientY,
        canvasPos: mouseToCanvas(e),
        nodeId,
        nodeTitle: String(json?.data?.title ?? nodeId ?? ''),
        deleteDisable: Boolean(meta?.deleteDisable),
        copyDisable: Boolean(meta?.copyDisable),
      });
    },
    [ctx.document, mouseToCanvas],
  );

  useEffect(
    () => registerHandlers({ open, close }) as unknown as () => void,
    [registerHandlers, open, close],
  );

  // 全局关闭：菜单外任意点击 / 滚轮 / Esc / 窗口失焦
  useEffect(() => {
    if (!menu) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    // 捕获阶段先于 React 事件触发，必须排除菜单内部点击，
    // 否则菜单会在 click 落地前就被卸载，导致菜单项点不动。
    const onDown = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      close();
    };
    const onWheel = (e: WheelEvent) => {
      // 菜单内滚动自己消费；菜单外滚动交给画布缩放，同时关闭菜单
      if (menuRef.current?.contains(e.target as Node)) return;
      close();
    };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('wheel', onWheel, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('wheel', onWheel, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', close);
    };
  }, [menu, close]);

  const groups = useMemo(
    () => filterNodeGroups(keyword, (type) => NODE_KIND_META[type]),
    [keyword],
  );

  /**
   * 菜单打开时，在菜单自身节点上以原生非被动方式拦截 wheel。
   *
   * 原因：editor-props 开了 playground.preventGlobalGesture，FlowGram 会在
   * document.body 上挂一个 { passive: false } 的 wheel 手势，
   * PinchEngine.wheelChange 对经过的 wheel 一律 preventDefault()。
   * 菜单是 #root 的后代（#root 又在 body 内），wheel 冒泡必然到达 body 被吞掉，
   * 原生滚动因此失效。React 的 onWheel 走冒泡+被动，无法阻止，
   * 只能在这里同步 stopPropagation 让事件到不了 body。
   */
  useEffect(() => {
    const el = menuRef.current;
    if (!menu || !el) return undefined;
    const stop = (e: WheelEvent) => e.stopPropagation();
    el.addEventListener('wheel', stop, { passive: false });
    return () => el.removeEventListener('wheel', stop);
  }, [menu]);

  /** 在右键处的画布坐标创建节点（分组菜单已选类型，无需再唤起面板） */
  const addNode = (type: WorkflowNodeTypeValue) => {
    if (!menu) return;
    ctx.document.createWorkflowNodeByType(type, menu.canvasPos, {
      data: { title: NODE_KIND_META[type].title },
    });
    close();
  };

  const copyNode = (nodeId: string) => {
    const json = ctx.document.toJSON() as WorkflowGraphJSON;
    const source = json.nodes.find((n) => n.id === nodeId);
    if (!source) return;
    ctx.document.createWorkflowNodeByType(
      source.type,
      { x: source.position.x + 40, y: source.position.y + 40 },
      { data: { ...source.data, title: `${source.data?.title ?? ''} 副本` } },
    );
    close();
  };

  const deleteNodeById = (nodeId: string) => {
    const node = ctx.document
      .getAllNodes()
      .find((n) => String(n.id) === nodeId);
    // 守卫：deleteDisable（开始/结束）在这里也会被裸 removeNode 绕过，必须先过 canRemove
    if (node && ctx.document.canRemove(node)) operationService.deleteNode(node);
    close();
  };

  if (!menu) return null;

  // 边缘检测：右侧/下方空间不足时翻转，保证菜单完整可见
  const flipX = menu.x + MENU_WIDTH + 8 > window.innerWidth;
  const flipY = menu.y + MENU_MAX_HEIGHT + 8 > window.innerHeight;
  const left = flipX ? Math.max(8, menu.x - MENU_WIDTH) : menu.x;
  const top = flipY ? Math.max(8, menu.y - MENU_MAX_HEIGHT) : menu.y;

  const total = groups.reduce((n, g) => n + g.types.length, 0);

  return (
    <div
      ref={menuRef}
      className="canvas-context-menu"
      style={{ left, top, width: MENU_WIDTH, maxHeight: MENU_MAX_HEIGHT }}
      onContextMenu={(e) => e.preventDefault()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {menu.nodeId ? (
        <>
          <div className="canvas-context-menu-title" title={menu.nodeTitle}>
            {menu.nodeTitle}
          </div>
          {onOpenDetail && (
            <div
              className="canvas-context-menu-item"
              onClick={() => {
                onOpenDetail(menu.nodeId!);
                close();
              }}
            >
              详细配置
            </div>
          )}
          {!menu.copyDisable && (
            <div
              className="canvas-context-menu-item"
              onClick={() => copyNode(menu.nodeId!)}
            >
              复制节点
            </div>
          )}
          {!menu.deleteDisable && (
            <div
              className="canvas-context-menu-item danger"
              onClick={() => deleteNodeById(menu.nodeId!)}
            >
              删除节点
            </div>
          )}
        </>
      ) : (
        <>
          <div className="canvas-context-menu-head">
            <Input
              size="small"
              prefix={<SearchOutlined />}
              placeholder="搜索节点"
              autoFocus
              allowClear
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              onKeyDown={(e) => {
                // 阻断画布快捷键（如 Delete 删节点）
                e.stopPropagation();
                if (e.key === 'Escape') close();
              }}
            />
          </div>
          <div className="canvas-context-menu-list">
            {groups.map((group) => (
              <div key={group.key} className="canvas-context-menu-group">
                <div className="canvas-context-menu-group-title">
                  {group.title}
                </div>
                {group.types.map((type) => {
                  const meta = NODE_KIND_META[type];
                  return (
                    <div
                      key={type}
                      className="canvas-context-menu-item"
                      onClick={() => addNode(type)}
                    >
                      <span
                        className="canvas-context-menu-icon"
                        style={{ background: meta.color }}
                      >
                        {meta.icon}
                      </span>
                      <span className="canvas-context-menu-text">
                        {meta.title}
                      </span>
                    </div>
                  );
                })}
              </div>
            ))}
            {total === 0 && (
              <div className="canvas-context-menu-empty">没有匹配的节点</div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
