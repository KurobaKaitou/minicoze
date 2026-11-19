import { Drawer, Empty, Button } from 'antd';
import { AimOutlined } from '@ant-design/icons';
import { editorBus } from './editor-bus';
import type { GraphIssue } from '@/service/workflow';

interface Props {
  open: boolean;
  issues: GraphIssue[];
  onClose: () => void;
  /** 关闭抽屉并回到画布继续编辑 */
  onEdit: () => void;
}

/**
 * 发布前检查清单（Dify 同款交互）：validateGraph 的每条问题一行，
 * 可定位的点击「定位」选中并居中到画布节点，逐条修完再发布。
 */
export function ChecklistDrawer({ open, issues, onClose, onEdit }: Props) {
  return (
    <Drawer
      title={`检查清单 · ${issues.length} 个问题`}
      placement="right"
      width={420}
      open={open}
      onClose={onClose}
      destroyOnHidden
      footer={
        <Button block onClick={onEdit}>
          返回画布修改
        </Button>
      }
    >
      {issues.length === 0 ? (
        <Empty
          description="检查通过，可以发布"
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      ) : (
        <div className="checklist">
          {issues.map((issue, i) => {
            const locatable = issue.nodeId !== '';
            return (
              <div key={i} className="checklist-item">
                <div className="checklist-item-body">
                  <div className="checklist-item-title">
                    {issue.nodeTitle || '画布'}
                  </div>
                  <div className="checklist-item-msg">{issue.message}</div>
                </div>
                {locatable && (
                  <Button
                    size="small"
                    icon={<AimOutlined />}
                    onClick={() => {
                      const ok = editorBus.locateNode(issue.nodeId);
                      if (!ok) return;
                    }}
                  >
                    定位
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Drawer>
  );
}
