package entity

type DocumentStatus int16

const (
	DocumentStatusInit      DocumentStatus = -1 // 初始化
	DocumentStatusUploading DocumentStatus = 0  // 上传中
	DocumentStatusChunking  DocumentStatus = 4  // 分片中
	DocumentStatusEnable    DocumentStatus = 1  // 生效
	DocumentStatusDisable   DocumentStatus = 2  // 停用
	DocumentStatusDeleted   DocumentStatus = 3  // 已删
	DocumentStatusReview    DocumentStatus = 5  // 审阅
	DocumentStatusFailed    DocumentStatus = 9  // 失败
)

type DocumentType int16

const (
	DocumentTypeText  DocumentType = 0
	DocumentTypeTable DocumentType = 1
	DocumentTypeImage DocumentType = 2
)

// SourceType 文档来源。
type SourceType int16

const (
	SourceTypeLocalFile  SourceType = 0 // 本地文件上传
	SourceTypeCustomText SourceType = 2 // 自定义文本（前端粘贴）
	SourceTypeURL        SourceType = 3 // URL 抓取（我们新增）
)

// 解析引擎标识。
const (
	ParseEngineBuiltin = "builtin"
	ParseEngineMinerU  = "mineru"
)

type Document struct {
	ID            int64              `json:"id"`
	KnowledgeID   int64              `json:"knowledge_id"`
	Name          string             `json:"name"`
	FileExtension string             `json:"file_extension"`
	DocumentType  DocumentType       `json:"document_type"`
	URI           string             `json:"uri"`
	Size          int64              `json:"size"`
	SliceCount    int64              `json:"slice_count"`
	CharCount     int64              `json:"char_count"`
	CreatorID     int64              `json:"creator_id"`
	SpaceID       int64              `json:"space_id"`
	SourceType    SourceType         `json:"source_type"`
	Status        DocumentStatus     `json:"status"`
	FailReason    string             `json:"fail_reason,omitempty"`
	ParseEngine   string             `json:"parse_engine,omitempty"`
	ParseRule     *DocumentParseRule `json:"parse_rule,omitempty"`
	TableInfo     []*TableColumn     `json:"table_info,omitempty"`
	CreatedAt     int64              `json:"created_at"`
	UpdatedAt     int64              `json:"updated_at"`
}
