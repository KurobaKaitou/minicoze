namespace go knowledge

// ============================================================
// ID 契约(改字段前务必先读这段)
//
//   * knowledge_id / document_id / slice_id / review_id:PostgreSQL IDENTITY(从 1 开始),
//     恒落在 JS 安全整数内,故【不字符串化】,JSON 边界直接给 number
//   * space_id:雪花号(如 7686555803318222848),【超过】JS 安全整数 9007199254740991,
//     故必须字符串化 —— 与 plugin 域同一约定
//   * creator_id / user_id 不出现在请求体,由应用层从 session 取
//
// 枚举取值(用 i32 传,下面这段注释就是契约):
//   FormatType:      0 Text / 1 Table / 2 Image / 3 Database(M1~M5 只实现 0)
//   KnowledgeStatus: 0 Initialization / 1 Effective / 2 Invalid
//   DocumentStatus:  0 Processing / 1 Enable / 2 Disable / 3 Deleted / 9 Failed
//                    (内部还有 -1 Init 与 4 Chunking,对外统一映射为 Processing=0)
//   DocumentType:    0 Text / 1 Table / 2 Image
//   SourceType:      0 LocalFile / 2 CustomText / 3 URL
//   SliceStatus:     0 Processing / 1 Effective / 2 Disabled
//   ChunkType:       0 Default / 1 Custom / 2 Level
//   ParsingType:     0 FastParsing / 1 AccurateParsing
// ============================================================

struct EmptyData {
}

struct ParsingStrategy {
    1: optional i32 parsing_type
    2: optional bool image_extraction
    3: optional bool table_extraction
    4: optional bool image_ocr
}

struct ChunkStrategy {
    1: optional string separator
    2: optional i32 max_tokens          // 单位 = token(BGE-M3 tokenizer)
    3: optional bool remove_extra_spaces
    4: optional bool remove_urls_emails
    5: optional i32 chunk_type
    6: optional i32 caption_type
    7: optional i32 overlap
    8: optional i32 max_level           // Markdown 标题层级最大深度
    9: optional bool save_title         // 标题是否写进切片内容
}

// DocumentSource 二选一:先调 UploadDocumentFile 拿 uri,或直接给 custom_content(前端粘贴的纯文本)
struct DocumentSource {
    1: optional string uri
    2: optional string custom_content
}

struct KnowledgeInfo {
    1: required i64 knowledge_id
    2: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
    3: required string name
    4: required string description
    5: required string icon_uri
    6: required i32 format_type
    7: required i32 status
    8: required i64 created_at
    9: required i64 updated_at
}

struct DocumentInfo {
    1: required i64 document_id
    2: required i64 knowledge_id
    3: required string name
    4: required string file_extension
    5: required i32 document_type
    6: required string uri
    7: required i64 size
    8: required i64 slice_count
    9: required i64 char_count
    10: required i32 source_type
    11: required i32 status
    12: required string fail_reason
    13: required string parse_engine
    14: required i64 created_at
    15: required i64 updated_at
}

struct SliceInfo {
    1: required i64 slice_id
    2: required i64 document_id
    3: required i64 knowledge_id
    4: required string content
    5: required string heading_path
    6: required double sequence
    7: required i32 status
    8: required i64 hit
    9: required i64 created_at
    10: required i64 updated_at
}

struct DocumentListData {
    1: required list<DocumentInfo> items
    2: required i64 total
}

struct SliceListData {
    1: required list<SliceInfo> items
    2: required i64 total
}

// ---------- 知识库本体 ----------

struct CreateKnowledgeRequest {
    1: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
    2: required string name
    3: optional string description
    4: optional string icon_uri
    5: optional i32 format_type
}

struct CreateKnowledgeResponse {
    1: required i32 code
    2: required string msg
    3: required KnowledgeInfo data
}

struct ListKnowledgeRequest {
    1: required i64 space_id (agw.js_conv = "str", api.js_conv = "true")
    2: optional string keyword
}

struct ListKnowledgeResponse {
    1: required i32 code
    2: required string msg
    3: required list<KnowledgeInfo> data
}

struct GetKnowledgeRequest {
    1: required i64 knowledge_id
}

struct GetKnowledgeResponse {
    1: required i32 code
    2: required string msg
    3: required KnowledgeInfo data
}

struct UpdateKnowledgeRequest {
    1: required i64 knowledge_id
    2: optional string name
    3: optional string description
    4: optional string icon_uri
    5: optional i32 status
}

struct UpdateKnowledgeResponse {
    1: required i32 code
    2: required string msg
    3: required KnowledgeInfo data
}

struct DeleteKnowledgeRequest {
    1: required i64 knowledge_id
}

struct DeleteKnowledgeResponse {
    1: required i32 code
    2: required string msg
    3: required EmptyData data
}

// ---------- 文档 ----------

struct CreateDocumentRequest {
    1: required i64 knowledge_id
    2: required string name
    3: optional string file_extension
    4: optional i32 source_type
    5: optional DocumentSource source
    6: optional ParsingStrategy parsing_strategy
    7: optional ChunkStrategy chunk_strategy
}

struct CreateDocumentResponse {
    1: required i32 code
    2: required string msg
    3: required DocumentInfo data
}

struct ListDocumentRequest {
    1: required i64 knowledge_id
    2: optional i32 page          // 从 1 开始,默认 1
    3: optional i32 size          // 默认 20
    4: optional string keyword
}

struct ListDocumentResponse {
    1: required i32 code
    2: required string msg
    3: required DocumentListData data
}

struct UpdateDocumentRequest {
    1: required i64 document_id
    2: optional string name
}

struct UpdateDocumentResponse {
    1: required i32 code
    2: required string msg
    3: required DocumentInfo data
}

struct DeleteDocumentRequest {
    1: required i64 document_id
}

struct DeleteDocumentResponse {
    1: required i32 code
    2: required string msg
    3: required EmptyData data
}

struct UploadDocumentFileData {
    1: required string uri
    2: required i64 size
    3: required string file_extension
}

struct UploadDocumentFileResponse {
    1: required i32 code
    2: required string msg
    3: required UploadDocumentFileData data
}

// ---------- 切片 ----------

struct ListSliceRequest {
    1: required i64 document_id
    2: optional i32 page
    3: optional i32 size
}

struct ListSliceResponse {
    1: required i32 code
    2: required string msg
    3: required SliceListData data
}

struct DebugRetrieveRequest {
    1: required i64 knowledge_id
    2: required string query
    3: optional i32 top_k
    4: optional list<string> routes
}

struct DebugRetrieveHit {
    1: required i64 slice_id
    2: required i64 document_id
    3: required double score
    4: optional string content_preview
    5: optional string content
}

struct DebugRetrieveResponse {
    1: required i32 code
    2: optional DebugRetrieveData data
}
struct DebugRetrieveData {
    1: string query
    2: i32 top_k
    3: map<string, list<DebugRetrieveHit>> routes
    4: list<DebugRetrieveHit> fused
    5: map<string, i64> timings_ms
    6: optional map<string, i32> overlap
}

struct ResegmentRequest {
    1: required i64 knowledge_id
    2: required list<i64> document_ids
    3: optional ParsingStrategy parsing_strategy
    4: optional ChunkStrategy chunk_strategy
}

struct ResegmentData {
    1: required list<i64> document_ids   // 已重新入队的文档（不属于该库 / 无原件的会被跳过）
}

struct ResegmentResponse {
    1: required i32 code
    2: required string msg
    3: required ResegmentData data
}

struct CreateSliceRequest {
    1: required i64 document_id
    2: required string content
    3: optional string heading_path
}

struct CreateSliceData {
    1: required SliceInfo slice
}

struct CreateSliceResponse {
    1: required i32 code
    2: required string msg
    3: required CreateSliceData data
}

struct UpdateSliceRequest {
    1: required i64 slice_id
    2: required string content
    3: optional string heading_path
}

struct UpdateSliceData {
    1: required SliceInfo slice
}

struct UpdateSliceResponse {
    1: required i32 code
    2: required string msg
    3: required UpdateSliceData data
}

struct DeleteSliceRequest {
    1: required i64 slice_id
}

struct DeleteSliceResponse {
    1: required i32 code
    2: required string msg
}

// pre slice review

struct PreSliceInfo {
    1: required double seq
    2: optional string heading_path
    3: optional string context_summary
    4: required string content
}

struct GetDocumentReviewRequest {
    1: required i64 document_id
}

struct DocumentReviewData {
    1: required i64 document_id
    2: required i32 status
    3: optional string engine
    4: optional i32 markdown_chars
    5: required list<PreSliceInfo> slices
}

struct ConfirmDocumentReviewData {
    1: required i32 slice_count
}

struct GetDocumentReviewResponse {
    1: required i32 code
    2: required string msg
    3: required DocumentReviewData data
}

struct ConfirmDocumentReviewRequest {
    1: required i64 document_id
    2: required list<PreSliceInfo> slices
}

struct ConfirmDocumentReviewResponse {
    1: required i32 code
    2: required string msg
    3: required ConfirmDocumentReviewData data
}

service KnowledgeService {
    CreateKnowledgeResponse CreateKnowledge(1: CreateKnowledgeRequest request) (api.post = "/api/knowledge/create")

    ListKnowledgeResponse ListKnowledge(1: ListKnowledgeRequest request) (api.get = "/api/knowledge/list")

    GetKnowledgeResponse GetKnowledge(1: GetKnowledgeRequest request) (api.get = "/api/knowledge/detail")

    UpdateKnowledgeResponse UpdateKnowledge(1: UpdateKnowledgeRequest request) (api.post = "/api/knowledge/update")

    DeleteKnowledgeResponse DeleteKnowledge(1: DeleteKnowledgeRequest request) (api.post = "/api/knowledge/delete")

    CreateDocumentResponse CreateDocument(1: CreateDocumentRequest request) (api.post = "/api/knowledge/document/create")

    ListDocumentResponse ListDocument(1: ListDocumentRequest request) (api.get = "/api/knowledge/document/list")

    UpdateDocumentResponse UpdateDocument(1: UpdateDocumentRequest request) (api.post = "/api/knowledge/document/update")

    DeleteDocumentResponse DeleteDocument(1: DeleteDocumentRequest request) (api.post = "/api/knowledge/document/delete")

    UploadDocumentFileResponse UploadDocumentFile(1: EmptyData request) (api.post = "/api/knowledge/document/upload")

    ListSliceResponse ListSlice(1: ListSliceRequest request) (api.get = "/api/knowledge/slice/list")

    DebugRetrieveResponse DebugRetrieve(1: DebugRetrieveRequest request) (api.post = "/api/knowledge/debug/retrieve")

    ResegmentResponse Resegment(1: ResegmentRequest request) (api.post = "/api/knowledge/document/resegment")

    CreateSliceResponse CreateSlice(1: CreateSliceRequest request) (api.post = "/api/knowledge/slice/create")

    UpdateSliceResponse UpdateSlice(1: UpdateSliceRequest request) (api.post = "/api/knowledge/slice/update")

    DeleteSliceResponse DeleteSlice(1: DeleteSliceRequest request) (api.post = "/api/knowledge/slice/delete")

    GetDocumentReviewResponse GetDocumentReview(1: GetDocumentReviewRequest request) (api.get = "/api/knowledge/document/review")

    ConfirmDocumentReviewResponse ConfirmDocumentReview(1: ConfirmDocumentReviewRequest request) (api.post = "/api/knowledge/document/review/confirm")
}