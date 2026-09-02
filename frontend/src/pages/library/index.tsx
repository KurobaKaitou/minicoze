import { Empty } from 'antd';

/**
 * 资源库占位页：P1/P2 将在此聚合
 * 工作流 / 知识库 / 数据库 / 插件 / 提示词 五类资源的管理入口
 */
export function LibraryPage() {
  return (
    <div className="placeholder-wrap">
      <Empty
        description={
          <div style={{ lineHeight: 2, textAlign: 'left', fontSize: 13 }}>
            <b>资源库 · 建设中</b>
            <br />
            规划中的资源类型：
            <br />
            · 工作流（P1，FlowGram 可视化画布）
            <br />
            · 知识库（P2，文本/表格，向量检索）
            <br />
            · 数据库（P2，单表 + 记录管理）
            <br />
            · 插件（P2，OpenAPI / cURL 导入）
            <br />· 提示词库（P2）
          </div>
        }
      />
    </div>
  );
}
