package entity

type SliceStatus int16

const (
	SliceStatusProcessing SliceStatus = 0
	SliceStatusEffective  SliceStatus = 1
	SliceStatusDisabled   SliceStatus = 2
)

// Slice 检索的最小单位；ID 同时是 Milvus 主键与 ES 的 _id。
type Slice struct {
	ID             int64
	KnowledgeID    int64
	DocumentID     int64
	Content        string  // 原文，永远存这里（给人看、给 LLM 读）
	ContextSummary string  // 上下文增强；索引进 Milvus/ES 的文本 = ContextSummary + Content
	ParentContent  string  // 父块全文（小块召回、父块喂 LLM）；空表示就是自己
	HeadingPath    string  // 标题路径，如 "手册 > 安装 > Windows"
	Sequence       float64 // 对应 numeric(20,5)，从 1 开始
	CreatorID      int64
	SpaceID        int64
	Status         SliceStatus
	FailReason     string
	Hit            int64
	CreatedAt      int64
	UpdatedAt      int64
}
