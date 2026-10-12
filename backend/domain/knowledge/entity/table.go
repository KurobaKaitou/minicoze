package entity

// TableColumn 对应 knowledge_document.table_info（jsonb）里的一个列定义，
// 字段名对齐 IDL 的 document_bases[].table_meta。
type TableColumn struct {
	ID                 string `json:"id"`
	ColumnName         string `json:"column_name"`
	IsSemantic         bool   `json:"is_semantic"`
	Sequence           string `json:"sequence"`
	ColumnType         string `json:"column_type"`
	ContainsEmptyValue bool   `json:"contains_empty_value"`
	Desc               string `json:"desc"`
}
