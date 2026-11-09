package entity

import (
	"math"
	"sort"
)

type ChunkLabel struct {
	SliceID    int64 `json:"slice_id"`
	DocumentID int64 `json:"document_id,omitempty"`
	Grade      int16 `json:"grade"`
}

const (
	GradeIrrelevant     int16 = 0
	GradeRelevant       int16 = 1
	GradeHighlyRelevant int16 = 2
)

type RetrievalConfig struct {
	TopK      int32    `json:"top_k,omitempty"`
	K         int32    `json:"k,omitempty"`
	Routes    []string `json:"routes"`
	MinRerank float64  `json:"min_rerank,omitempty"`
	DocLevel  bool     `json:"doc_level,omitempty"`
}

type RetrievalHit struct {
	SliceID    int64   `json:"slice_id"`
	DocumentID int64   `json:"document_id,omitempty"`
	Score      float64 `json:"score,omitempty"`
	Grade      int16   `json:"grade"`
}

const GradeUnlabeled int16 = -1

type RetrievalCaseMetrics struct {
	HitRank     int
	NDCG1e4     int
	RecallHits  int
	RecallTotal int
	Score       int
	Passed      bool
}

func hasRelevantLabels(labels []*ChunkLabel) bool {
	for _, label := range labels {
		if label != nil && label.Grade > GradeIrrelevant {
			return true
		}
	}
	return false
}

func labelKey(label *ChunkLabel, docLevel bool) int64 {
	if docLevel {
		return label.DocumentID
	}
	return label.SliceID
}

func hitKey(hit *RetrievalHit, docLevel bool) int64 {
	if docLevel {
		return hit.DocumentID
	}
	return hit.SliceID
}

func EvalRetrievalCase(labels []*ChunkLabel, hits []*RetrievalHit, k int, docLevel bool) RetrievalCaseMetrics {
	gradeByKey := make(map[int64]int16)
	relevantKeys := make(map[int64]struct{})
	var idealGrades []int
	for _, label := range labels {
		if label == nil || label.Grade <= GradeIrrelevant {
			continue
		}
		key := labelKey(label, docLevel)
		if prev, ok := gradeByKey[key]; !ok || label.Grade > prev {
			gradeByKey[key] = label.Grade
		}
		relevantKeys[key] = struct{}{}
		idealGrades = append(idealGrades, int(label.Grade))
	}
	metric := RetrievalCaseMetrics{RecallTotal: len(relevantKeys)}
	if metric.RecallTotal == 0 {
		return metric
	}

	dcg := 0.0
	hitKeys := make(map[int64]struct{})
	for i, h := range hits {
		if i >= k {
			break
		}
		if h == nil {
			continue
		}
		key := hitKey(h, docLevel)
		rel := gradeByKey[key]
		if h.Grade != GradeUnlabeled && !docLevel {
			rel = h.Grade
		}
		if rel > GradeIrrelevant {
			if _, seen := hitKeys[key]; !seen {
				hitKeys[key] = struct{}{}
			}
			if metric.HitRank == 0 {
				metric.HitRank = i + 1
			}
			dcg += (math.Pow(2, float64(rel)) - 1) / math.Log2(float64(i+2))
		}
	}
	metric.RecallHits = len(hits)
	metric.Passed = metric.HitRank > 0
	if metric.HitRank > 0 {
		mrr := 10000 / metric.HitRank
		_ = mrr
	}

	sort.Sort(sort.Reverse(sort.IntSlice(idealGrades)))
	if len(idealGrades) > k {
		idealGrades = idealGrades[:k]
	}
	idcg := 0.0
	for i, g := range idealGrades {
		idcg += (math.Pow(2, float64(g)) - 1) / math.Log2(float64(i+2))
	}
	if idcg > 0 {
		metric.NDCG1e4 = int(math.Round(dcg / idcg * 10000))
		metric.Score = int(math.Round(dcg / idcg * 100))
	}
	return metric
}
