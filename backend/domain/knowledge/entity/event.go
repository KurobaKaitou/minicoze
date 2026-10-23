package entity

// EventType 知识库域的事件类型：coze 的 5 个 + 我们新增的 drop_knowledge。
type EventType string

const (
	// EventTypeIndexDocuments 批量入口：HTTP 创建文档后投递，消费者 fan-out 成 N 条 index_document
	EventTypeIndexDocuments EventType = "index_documents"
	// EventTypeIndexDocument 单文档全流程：解析 → 切片（M3 起加向量化）
	EventTypeIndexDocument EventType = "index_document"
	// EventTypeIndexSlice 单切片：只把该切片写进检索引擎（手工改切片后用，M5）
	EventTypeIndexSlice EventType = "index_slice"
	// EventTypeDeleteKnowledgeData 按 SliceIDs 删检索引擎里的副本（删文档/删切片后）
	EventTypeDeleteKnowledgeData EventType = "delete_knowledge_data"
	// EventTypeDocumentReview 预切片审阅（M6）
	EventTypeDocumentReview EventType = "document_review"
	// EventTypeDropKnowledge 删知识库：清整个 collection / index / 对象存储前缀（M3 起真正有活干）
	EventTypeDropKnowledge EventType = "drop_knowledge"
)

// EventVersionV1 当前消息契约版本。
const EventVersionV1 = 1

// Event 知识库域的事件信封。
type Event struct {
	Type           EventType   `json:"type"`
	Version        int         `json:"version"`
	KnowledgeID    int64       `json:"knowledge_id"`
	Documents      []*Document `json:"documents,omitempty"`
	Document       *Document   `json:"document,omitempty"`
	Slice          *Slice      `json:"slice,omitempty"`
	SliceIDs       []int64     `json:"slice_ids,omitempty"`
	DocumentReview *Review     `json:"document_review,omitempty"`
}

func NewIndexDocumentsEvent(knowledgeID int64, docs ...*Document) *Event {
	return &Event{
		Type:        EventTypeIndexDocuments,
		Version:     EventVersionV1,
		KnowledgeID: knowledgeID,
		Documents:   docs,
	}
}

func NewIndexDocumentEvent(knowledgeID int64, doc *Document) *Event {
	return &Event{
		Type:        EventTypeIndexDocument,
		Version:     EventVersionV1,
		KnowledgeID: knowledgeID,
		Document:    doc,
	}
}

func NewDeleteKnowledgeDataEvent(knowledgeID int64, sliceIDs []int64) *Event {
	return &Event{
		Type:        EventTypeDeleteKnowledgeData,
		Version:     EventVersionV1,
		KnowledgeID: knowledgeID,
		SliceIDs:    sliceIDs,
	}
}

func NewDropKnowledgeEvent(knowledgeID int64) *Event {
	return &Event{
		Type:        EventTypeDropKnowledge,
		Version:     EventVersionV1,
		KnowledgeID: knowledgeID,
	}
}

func NewIndexSliceEvent(knowledgeID int64, slice *Slice) *Event {
	return &Event{
		Type:        EventTypeIndexSlice,
		Version:     EventVersionV1,
		KnowledgeID: knowledgeID,
		Slice:       slice,
	}
}
