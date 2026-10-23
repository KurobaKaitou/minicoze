package repository

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/knowledge/internal/dal"
	"gorm.io/gorm"
)

func NewKnowledgeRepo(db *gorm.DB) KnowledgeRepository {
	return dal.NewKnowledgeDAO(db)
}

func NewDocumentRepo(db *gorm.DB) DocumentRepository {
	return dal.NewDocumentDAO(db)
}

func NewSliceRepo(db *gorm.DB) SliceRepository {
	return dal.NewSliceDAO(db)
}

func NewReviewRepo(db *gorm.DB) ReviewRepository {
	return dal.NewReviewDAO(db)
}

type KnowledgeRepository interface {
	// Create 写入知识库本体
	Create(ctx context.Context, knowledgeDO *entity.Knowledge) error

	// GetByID 不存在返回 (nil, ErrKnowledgeNotFound)
	GetByID(ctx context.Context, knowledgeID int64) (*entity.Knowledge, error)

	// ListBySpace 按 updated_at 倒序；keyword 非空时按 name 模糊匹配
	ListBySpace(ctx context.Context, spaceID int64, keyword string) ([]*entity.Knowledge, error)

	// Update 只改传入的列（name/description/iconURI/status 中的非空项由 service 决定）
	Update(ctx context.Context, knowledgeID int64, name, description, iconURI string, status int16) error

	// Delete 软删知识库，并级联软删其全部文档与切片（同事务）
	Delete(ctx context.Context, knowledgeID int64) error

	// ListDropped 补偿扫描用：已软删但还需要清副本的知识库（status=2）
	ListDropped(ctx context.Context, staleBefore int64, limit int) ([]int64, error)

	// MarkDropped 副本已清（drop_knowledge 消费成功后置 status=3），避免被补偿扫描反复重投
	MarkDropped(ctx context.Context, knowledgeID int64) error
}

type DocumentRepository interface {
	// Create 写入文档行；成功后回填 documentDO.ID
	Create(ctx context.Context, documentDO *entity.Document) error

	GetByID(ctx context.Context, documentID int64) (*entity.Document, error)

	// ListByKnowledge 返回 (本页数据, 总数)；offset/limit 由 service 从 page/size 换算
	ListByKnowledge(ctx context.Context, knowledgeID int64, keyword string, offset, limit int) ([]*entity.Document, int64, error)

	// UpdateName 只改 name
	UpdateName(ctx context.Context, documentID int64, name string) error

	// UpdateURI 回填对象存储 key（上传成功后调用）
	UpdateURI(ctx context.Context, documentID int64, uri string, size, charCount int64) error

	// Delete 软删文档，并级联软删其切片（同事务）
	Delete(ctx context.Context, documentID int64) error

	// StartChunking 抢处理权（I1 的 PG CAS）；false = 有 worker 正在处理或已完成 → 直接 ACK
	StartChunking(ctx context.Context, documentID int64, staleBefore int64) (bool, error)

	// FinishChunking 索引成功：写 parse_engine / slice_count / char_count 并置 status=1（I4 最后一步）
	FinishChunking(ctx context.Context, documentID int64, parseEngine string, sliceCount, charCount int64) error

	// MarkFailed 索引失败（不可重试）：置 status=9 + fail_reason（I6）
	MarkFailed(ctx context.Context, documentID int64, reason string) error

	// ListStale 补偿扫描用：status 卡在 0/4 且 updated_at 早于 staleBefore 的文档
	ListStale(ctx context.Context, staleBefore int64, limit int) ([]*entity.Document, error)

	ResetForReindex(ctx context.Context, documentID int64, parseRule *entity.DocumentParseRule) error

	SetStatus(ctx context.Context, documentID int64, status int16) error
}

type SliceRepository interface {
	// ListByDocument 按 sequence 升序；M1 表是空的，接口先就位
	ListByDocument(ctx context.Context, documentID int64, offset, limit int) ([]*entity.Slice, int64, error)

	ListIDsByDocument(ctx context.Context, documentID int64) ([]int64, error)

	// ReplaceByDocument 原子替换某文档的切片（软删旧 + 插新，同事务），返回被软删的旧切片 ID
	ReplaceByDocument(ctx context.Context, documentID int64, slices []*entity.Slice) (oldSliceIDs []int64, err error)

	// UpdateStatus 批量改切片状态（M3：0 处理中 → 1 生效）
	UpdateStatus(ctx context.Context, sliceIDs []int64, status int16) error

	ListByIDs(ctx context.Context, sliceIDs []int64) ([]*entity.Slice, error)

	// Create 新建一条切片（ID / Sequence 由 service 层算好）
	Create(ctx context.Context, sliceDO *entity.Slice) error
	// GetByID 取单条；不存在返回 (nil, nil)，由上层决定要不要报错
	GetByID(ctx context.Context, sliceID int64) (*entity.Slice, error)
	// UpdateContent 只改可编辑字段（正文 / 标题路径）
	UpdateContent(ctx context.Context, sliceID int64, content, headingPath string) error
	// DeleteByID 软删（deleted_at）；检索侧副本由 delete_knowledge_data 事件清
	DeleteByID(ctx context.Context, sliceID int64) error
	// MaxSequence 该文档当前最大序号，手工新增时用它 +1
	MaxSequence(ctx context.Context, documentID int64) (float64, error)
}

type ReviewRepository interface {
	GetByURI(ctx context.Context, knowledgeID int64, uri string) (*entity.Review, error)
	Upsert(ctx context.Context, reviewDO *entity.Review) error
	UpdateStatus(ctx context.Context, reviewID int64, status entity.ReviewStatus) error
}
