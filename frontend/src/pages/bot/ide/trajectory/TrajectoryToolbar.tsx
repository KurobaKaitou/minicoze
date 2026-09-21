import { Input } from 'antd';
import { SearchOutlined } from '@ant-design/icons';

/** 轨迹工具栏：区域标题（嵌入时）+ 轮次折叠 + 调用数 + 搜索 */
export function TrajectoryToolbar({
  turnCount,
  callCount,
  allTurnsCollapsed,
  onToggleTurns,
  keyword,
  onKeywordChange,
  showTitle = false,
}: {
  turnCount: number;
  callCount: number;
  allTurnsCollapsed: boolean;
  onToggleTurns: () => void;
  keyword: string;
  onKeywordChange: (value: string) => void;
  /**
   * 是否在这条工具栏里显示区域标题。
   * 嵌入 IDE 时开启：这一栏就是「调用轨迹」区域的唯一标题条，
   * 不再另加一条 head，避免一个区域两条 chrome bar 白吃高度。
   */
  showTitle?: boolean;
}) {
  return (
    <div className="traj-toolbar">
      {showTitle && <span className="traj-toolbar-title">调用轨迹</span>}
      <button
        type="button"
        className="traj-toggle"
        aria-pressed={allTurnsCollapsed}
        onClick={onToggleTurns}
      >
        <span className="traj-toggle-icon">
          {allTurnsCollapsed ? '▸' : '▾'}
        </span>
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
