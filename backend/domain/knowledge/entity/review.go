package entity

// ReviewStatus 预切片审阅状态。
type ReviewStatus int16

const ReviewDefaultVersion = 1
const (
	ReviewStatusProcessing ReviewStatus = 0 // 处理中
	ReviewStatusCompleted  ReviewStatus = 1 // 已完成
	ReviewStatusFailed     ReviewStatus = 2 // 失败
	ReviewStatusExpired    ReviewStatus = 3 // 已过期
)

type Review struct {
	ID            int64
	KnowledgeID   int64
	SpaceID       int64
	Name          string
	FileExtension string
	URI           string
	FormatType    FormatType
	Status        ReviewStatus
	ChunkRespURI  string
	CreatorID     int64
	CreatedAt     int64
	UpdatedAt     int64
}
