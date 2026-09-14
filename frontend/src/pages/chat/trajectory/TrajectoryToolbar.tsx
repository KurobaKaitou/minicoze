import { Input } from 'antd';
import { SearchOutlined } from '@ant-design/icons';

/** 轨迹工具栏：轮次/调用折叠、搜索（对齐 harness 的 TrajectoryToolbar） */
export function TrajectoryToolbar({
  turnCount,
  callCount,
  allTurnsCollapsed,
  onToggleTurns,
  keyword,
  onKeywordChange,
}: {
  turnCount: number;
  callCount: number;
  allTurnsCollapsed: boolean;
  onToggleTurns: () => void;
  keyword: string;
  onKeywordChange: (value: string) => void;
}) {
  return (
    <div className="traj-toolbar">
      <button
        type="button"
        className="traj-toggle"
        aria-pressed={allTurnsCollapsed}
        onClick={onToggleTurns}
      >
        <span className="traj-toggle-icon">{allTurnsCollapsed ? '▸' : '▾'}</span>
        轮次
        <span className="traj-toggle-count">{turnCount}</span>
      </button>

      <span className="traj-toolbar-stat">
        调用 <span className="traj-toolbar-num">{callCount}</span>
      </span>

      <div className="traj-search">
        <SearchOutlined className="traj-search-icon" />
        <Input
          size="small"
          variant="borderless"
          allowClear
          placeholder="搜索轨迹"
          value={keyword}
          onChange={(e) => onKeywordChange(e.target.value)}
        />
      </div>
    </div>
  );
}

export default TrajectoryToolbar;
