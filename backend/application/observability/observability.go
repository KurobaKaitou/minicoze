package observability

import (
	"context"
	"strconv"
	"strings"

	"github.com/KurobaKaitou/minicoze/backend/api/model/observability"
	apiObs "github.com/KurobaKaitou/minicoze/backend/api/model/observability"
	"github.com/KurobaKaitou/minicoze/backend/application/base/ctxutil"
	agentService "github.com/KurobaKaitou/minicoze/backend/domain/agent/single/service"
	conversationEntity "github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	conversationService "github.com/KurobaKaitou/minicoze/backend/domain/conversation/service"
	modelmgrService "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"
	userService "github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

var ApplicationSVC = &ApplicationService{}

type ApplicationService struct {
	ConversationSVC conversationService.ConversationService
	UserSVC         userService.UserService
	AgentSVC        agentService.SingleAgentService
	ModelSVC        modelmgrService.ModelService
}

func (s *ApplicationService) CostSummary(ctx context.Context, req *observability.CostSummaryRequest) (resp *observability.CostSummaryResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	spaceID := req.GetSpaceID()
	if spaceID <= 0 {
		return nil, errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "space id is required"))
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, spaceID, uid); err != nil {
		return nil, err
	}
	groupBy := strings.TrimSpace(req.GetGroupBy())
	switch groupBy {
	case "", "day", "agent", "model":
	default:
		return nil, errorx.New(errno.ErrConversationInvalidParamCode, errorx.KV("msg", "group by must be one of day / agent / model"))
	}
	buckets, err := s.ConversationSVC.CostSummary(ctx, conversationEntity.CostSummaryParams{
		SpaceID: spaceID,
		FromMs:  req.GetFromMs(),
		ToMs:    req.GetToMs(),
		GroupBy: groupBy,
	})
	if err != nil {
		return nil, err
	}
	labels := s.bucketLabels(ctx, spaceID, groupBy)
	data := make([]*apiObs.CostBucket, 0, len(buckets))
	for _, bucket := range buckets {
		item := &apiObs.CostBucket{
			Key:             bucket.Key,
			Runs:            bucket.Runs,
			InputTokens:     bucket.InputTokens,
			OutputTokens:    bucket.OutputTokens,
			CacheReadTokens: bucket.CacheReadTokens,
			Cost:            bucket.Cost,
		}
		if label := labels[bucket.Key]; label != "" {
			item.Label = &label
		}
		data = append(data, item)
	}
	return &apiObs.CostSummaryResponse{
		Code: 0,
		Data: data,
	}, nil
}

func (s *ApplicationService) bucketLabels(ctx context.Context, spaceID int64, groupBy string) map[string]string {
	out := make(map[string]string)
	switch groupBy {
	case "agent":
		draftDOs, err := s.AgentSVC.ListDrafts(ctx, spaceID)
		if err != nil {
			return out
		}
		for _, draftDO := range draftDOs {
			out[strconv.FormatInt(draftDO.AgentID, 10)] = draftDO.Name
		}
	case "model":
		modelDOs, err := s.ModelSVC.ListModelWithProvider(ctx)
		if err != nil {
			return out
		}
		for _, modelDO := range modelDOs {
			out[strconv.FormatInt(modelDO.Model.ID, 10)] = modelDO.Model.DisplayName
		}
	}
	return out
}
