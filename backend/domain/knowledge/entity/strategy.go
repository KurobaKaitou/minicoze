package entity

// 解析类型（对应 IDL 的 ParsingType）
const (
	ParsingTypeFast     = 0
	ParsingTypeAccurate = 1
)

// 切片类型（对应 IDL 的 ChunkType）
const (
	ChunkTypeDefault = 0 // 用内置默认档
	ChunkTypeCustom  = 1 // 用调用方传的参数
	ChunkTypeLevel   = 2 // 强制按 Markdown 标题层级切
)

// ParsingStrategy 解析策略，字段名对齐 IDL。
type ParsingStrategy struct {
	ParsingType     int32 `json:"parsing_type"` // 0 FastParsing / 1 AccurateParsing
	ImageExtraction bool  `json:"image_extraction"`
	TableExtraction bool  `json:"table_extraction"`
	ImageOCR        bool  `json:"image_ocr"`
}

// ChunkStrategy 切片策略，字段名对齐 IDL（是 max_tokens / max_level，不是 chunk_size / max_depth）。
type ChunkStrategy struct {
	Separator         string `json:"separator"`
	MaxTokens         int32  `json:"max_tokens"` // 单位 = token
	RemoveExtraSpaces bool   `json:"remove_extra_spaces"`
	RemoveUrlsEmails  bool   `json:"remove_urls_emails"`
	ChunkType         int32  `json:"chunk_type"`   // 0 Default / 1 Custom / 2 Level
	CaptionType       int32  `json:"caption_type"` // 0 Auto / 1 Manual
	Overlap           int32  `json:"overlap"`
	MaxLevel          int32  `json:"max_level"`  // Markdown 标题层级最大深度
	SaveTitle         bool   `json:"save_title"` // 标题是否写进切片内容
}

// DocumentParseRule 对应 knowledge_document.parse_rule（jsonb）。
type DocumentParseRule struct {
	ParsingStrategy *ParsingStrategy `json:"parsing_strategy,omitempty"`
	ChunkStrategy   *ChunkStrategy   `json:"chunk_strategy,omitempty"`
}

func DefaultChunkStrategy() *ChunkStrategy {
	return &ChunkStrategy{
		MaxTokens: 400,
		Overlap:   15,
		ChunkType: ChunkTypeLevel,
		MaxLevel:  3,
		SaveTitle: true,
	}
}
