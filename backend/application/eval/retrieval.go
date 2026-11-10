package eval

import (
	"context"
	"fmt"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/api/model/eval"
	"github.com/KurobaKaitou/minicoze/backend/application/base/ctxutil"
	"github.com/KurobaKaitou/minicoze/backend/domain/eval/entity"
	evalService "github.com/KurobaKaitou/minicoze/backend/domain/eval/service"
	knowledgeService "github.com/KurobaKaitou/minicoze/backend/domain/knowledge/service"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"github.com/KurobaKaitou/minicoze/backend/pkg/ptr"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

func (s *ApplicationService) CreateEvalRetrievalRun(ctx context.Context, req *eval.CreateEvalRetrievalRunRequest) (resp *eval.CreateEvalRunResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	datasetDO, err := s.DomainSVC.GetDataset(ctx, req.GetDatasetID())
	if err != nil {
		return nil, err
	}
	if err := s.UserSVC.CheckSpaceMembership(ctx, datasetDO.SpaceID, uid); err != nil {
		return nil, err
	}
	if datasetDO.Mode != 2 {
		return nil, errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", "retrieval run requires a retrieval dataset (mode = 2)"))
	}
	config := resolveRetrievalConfig(retrieveConfigTo2Do(req.GetRetrieval()), datasetDO.Retrieval)
	if err := validateRetrievalConfig(config, datasetDO.KnowledgeIDs); err != nil {
		return nil, err
	}
	cases, err := s.DomainSVC.ListCases(ctx, datasetDO.ID, true)
	if err != nil {
		return nil, err
	}
	if len(cases) == 0 {
		return nil, errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", "dataset has no enabled case"))
	}
	labeled := int32(0)
	for _, caseDO := range cases {
		if hasRelevantLabelsLocal(caseDO.Labels) {
			labeled++
		}
	}
	if labeled == 0 {
		return nil, errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", "no labeled case (检索指针只统计已标注用例，请先在用例上标注相关切片)"))
	}
	runDO, err := s.DomainSVC.CreateRun(ctx, evalService.CreateRunParams{
		SpaceID:   datasetDO.SpaceID,
		DatasetID: datasetDO.ID,
		AgentID:   datasetDO.AgentID,
		Mode:      int16(entity.DatasetModeRetrieval),
		MetricK:   config.K,
		Config:    buildRetrievalRunConfig(config, cases),
		CaseTotal: labeled,
		CreatorID: uid,
	})
	if err != nil {
		return nil, err
	}
	go s.executeRetrievalRun(context.WithoutCancel(ctx), runDO.ID, datasetDO, config)
	return &eval.CreateEvalRunResponse{Code: 0, Data: runDo2To(runDO)}, nil
}

func (s *ApplicationService) executeRetrievalRun(ctx context.Context, runID int64, datasetDO *entity.Dataset, config *entity.RetrievalConfig) {
	runDO, err := s.DomainSVC.GetRun(ctx, runID)
	if err != nil {
		logs.CtxWarnf(ctx, "[eval] retrieval run %d load failed: %v", runID, err)
		return
	}
	cases, err := s.DomainSVC.ListCases(ctx, runDO.DatasetID, true)
	if err != nil {
		_ = s.DomainSVC.FailRun(ctx, runID, truncateReason(err.Error()))
		return
	}
	if err := s.DomainSVC.StepRunRunning(ctx, runID); err != nil {
		logs.CtxWarnf(ctx, "[eval] retrieval %d mark running: %v", runID, err)
		return
	}

	labelsByCase := map[int64][]*entity.ChunkLabel{}
	if runDO.Config != nil {
		for _, caseConfig := range runDO.Config.Cases {
			if caseConfig != nil {
				labelsByCase[caseConfig.CaseID] = caseConfig.Labels
			}
		}
	}

	var (
		metricHit  int32
		scoreSum   int32
		mrrSum     int64
		recallHits int64
		recallAll  int64
		ndcgSum    int64
		labeled    int32
	)
	k := int(config.K)
	for _, caseDO := range cases {
		current, getErr := s.DomainSVC.GetRun(ctx, runID)
		if getErr != nil || current.Status == entity.RunStatusCancelled {
			logs.CtxWarnf(ctx, "[eval] retrieval run %d stopped at case %d", runID, caseDO.ID)
			return
		}
		labels := labelsByCase[caseDO.ID]
		if labels == nil {
			labels = caseDO.Labels
		}
		resultDO, m := s.runOneRetrievalCase(ctx, runDO, caseDO, labels, datasetDO.KnowledgeIDs, config, k)
		if resultDO == nil {
			continue
		}
		if resultDO.Status == int16(entity.ResultStatusError) {
			if err := s.DomainSVC.CreateResult(ctx, resultDO); err != nil {
				logs.CtxWarnf(ctx, "[eval] retrieve run %d case %d save result: %v", runID, caseDO.ID, err)
			}
			continue
		}
		if hasRelevantLabelsLocal(labels) {
			labeled++
			if m.HitRank > 0 {
				metricHit++
				mrrSum += 10000 / int64(m.HitRank)
			}
			scoreSum += int32(resultDO.Score)
			recallHits += int64(m.RecallHits)
			recallAll += int64(m.RecallTotal)
			ndcgSum += int64(m.NDCG1e4)
		}
		if err := s.DomainSVC.CreateResult(ctx, resultDO); err != nil {
			logs.CtxWarnf(ctx, "[eval] retrieve run %d case %d save result: %v", runID, caseDO.ID, err)
		}
	}
	if err := s.DomainSVC.FinishRetrievalRun(ctx, runID, evalService.FinishRetrievalParams{
		LabeledTotal:   labeled,
		MetricHit:      metricHit,
		ScoreSum:       scoreSum,
		MrrSum:         mrrSum,
		RecallHitsSum:  recallHits,
		RecallTotalSum: recallAll,
		NDCGSum:        ndcgSum,
	}); err != nil {
		logs.CtxWarnf(ctx, "[eval] retrieval run %d finish %v", runID, err)
	}
}

func (s *ApplicationService) runOneRetrievalCase(ctx context.Context, runDO *entity.Run, caseDO *entity.Case, labels []*entity.ChunkLabel, knowledgeIDs []int64, config *entity.RetrievalConfig, k int) (*entity.Result, entity.RetrievalCaseMetrics) {
	startAt := time.Now()
	recall, err := s.KnowledgeSVC.RetrieveForChat(ctx, knowledgeService.ChatRetrieveParams{
		KnowledgeIDs: knowledgeIDs,
		Query:        caseDO.Input,
		TopK:         config.TopK,
		MinRerank:    ptr.Of(float32(config.MinRerank)),
	})
	if err != nil {
		return &entity.Result{
			RunID:     runDO.ID,
			CaseID:    caseDO.ID,
			Status:    int16(entity.ResultStatusError),
			Reason:    truncateReason("retrieve: " + err.Error()),
			LatencyMs: time.Since(startAt).Milliseconds(),
		}, entity.RetrievalCaseMetrics{}
	}

	docGrade := map[int64]int16{}
	for _, label := range labels {
		if label != nil && label.Grade > docGrade[label.DocumentID] {
			docGrade[label.DocumentID] = label.Grade
		}
	}
	sliceGrade := map[int64]int16{}
	for _, label := range labels {
		if label != nil {
			sliceGrade[label.SliceID] = label.Grade
		}
	}

	hits := make([]*entity.RetrievalHit, 0, k)
	for _, c := range recall.Citations {
		if len(hits) >= k {
			break
		}
		grade := entity.GradeUnlabeled
		if g, ok := sliceGrade[c.SliceID]; ok {
			grade = g
		} else if config.DocLevel {
			if g, ok := docGrade[c.DocumentID]; ok {
				grade = g
			}
		}
		hits = append(hits, &entity.RetrievalHit{
			SliceID:    c.SliceID,
			DocumentID: c.DocumentID,
			Score:      float64(c.Score),
			Grade:      grade,
		})
	}

	resultDO := &entity.Result{
		RunID:     runDO.ID,
		CaseID:    caseDO.ID,
		Retrieved: hits,
		LatencyMs: time.Since(startAt).Milliseconds(),
	}

	if !hasRelevantLabelsLocal(labels) {
		resultDO.Status = int16(entity.ResultStatusSkipped)
		resultDO.Reason = "未标注（不进检索指标分母）"
		return resultDO, entity.RetrievalCaseMetrics{}
	}
	retrievalCase := entity.EvalRetrievalCase(labels, hits, k, config.DocLevel)
	resultDO.HitRank = ptr.Of(int32(retrievalCase.HitRank))
	resultDO.NDCG = ptr.Of(int32(retrievalCase.NDCG1e4))
	resultDO.RecallHits = int32(retrievalCase.RecallHits)
	resultDO.RecallTotal = int32(retrievalCase.RecallTotal)
	resultDO.Score = int16(retrievalCase.Score)
	if retrievalCase.Passed {
		resultDO.Status = int16(entity.ResultStatusPassed)
	} else {
		resultDO.Status = int16(entity.ResultStatusFailed)
	}
	resultDO.Reason = truncateReason(fmt.Sprintf(
		"hit@%d rank=%d · recall %d/%d · nDCG %.2f",
		k, retrievalCase.HitRank, retrievalCase.RecallHits, retrievalCase.RecallTotal, float64(retrievalCase.NDCG1e4)/10000))
	return resultDO, retrievalCase
}

func resolveRetrievalConfig(reqConfig, datasetConfig *entity.RetrievalConfig) *entity.RetrievalConfig {
	config := &entity.RetrievalConfig{TopK: 10, K: 5, MinRerank: 0.3}
	apply := func(src *entity.RetrievalConfig) {
		if src == nil {
			return
		}
		if src.TopK > 0 {
			config.TopK = src.TopK
		}
		if src.K > 0 {
			config.K = src.K
		}
		if src.MinRerank > 0 {
			config.MinRerank = src.MinRerank
		}
		if src.Routes != nil {
			config.Routes = src.Routes
		}
		if src.DocLevel {
			config.DocLevel = true // 只能「开启」，不会被请求里的 false 覆盖掉
		}
	}
	apply(datasetConfig)
	apply(reqConfig)
	return config
}

func validateRetrievalConfig(config *entity.RetrievalConfig, knowledgeIDs []int64) error {
	if len(knowledgeIDs) == 0 {
		return errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", "retrieval dataset requires knowledge_ids"))
	}
	if config.TopK <= 0 || config.K <= 0 {
		return errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", "top_k / k must be positive"))
	}
	if config.K > config.TopK {
		return errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", "k must be <= top_k"))
	}
	if len(config.Routes) > 0 {
		return errorx.New(errno.ErrEvalInvalidParamCode, errorx.KV("msg", "custom routes not supported yet; omit routes to use the chat RAG pipeline"))
	}
	return nil
}

func hasRelevantLabelsLocal(labels []*entity.ChunkLabel) bool {
	for _, label := range labels {
		if label != nil && label.Grade > entity.GradeIrrelevant {
			return true
		}
	}
	return false
}

func buildRetrievalRunConfig(config *entity.RetrievalConfig, cases []*entity.Case) *entity.RunConfig {
	caseConfigs := slices.Transform(cases, func(caseDO *entity.Case) *entity.CaseConfig {
		return &entity.CaseConfig{
			CaseID: caseDO.ID,
			Labels: caseDO.Labels,
		}
	})
	return &entity.RunConfig{Retrieval: config, Cases: caseConfigs}
}
