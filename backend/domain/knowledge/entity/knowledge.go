package entity

type KnowledgeStatus int16

const (
	KnowledgeStatusInitialization KnowledgeStatus = 0 // 初始化
	KnowledgeStatusEffective      KnowledgeStatus = 1 // 生效
	KnowledgeStatusInvalid        KnowledgeStatus = 2 // 失效
	// KnowledgeStatusDropped 副本已清：drop_knowledge 消费成功后置成它。
	// 用途：让补偿扫描只捞 status=2 的行 —— 不清掉就会被每 15 分钟重投一次、永不停
	KnowledgeStatusDropped KnowledgeStatus = 3
)

type FormatType int16

const (
	FormatTypeText     FormatType = 0 // 文本
	FormatTypeTable    FormatType = 1 // 表格（与阶段 7 合并）
	FormatTypeImage    FormatType = 2 // 图片（M6）
	FormatTypeDatabase FormatType = 3 // 数据库（阶段 7，暂不实现）
)

type Knowledge struct {
	ID          int64
	Name        string
	CreatorID   int64
	SpaceID     int64
	Status      KnowledgeStatus
	Description string
	IconURI     string
	FormatType  FormatType
	CreatedAt   int64
	UpdatedAt   int64
}
