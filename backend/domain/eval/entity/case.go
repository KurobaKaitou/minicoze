package entity

import (
	"fmt"
	"regexp"
	"strings"
)

type CaseSource int16

const (
	CaseSourceManual   CaseSource = 1
	CaseSourceFeedback CaseSource = 2
)

type Expectation struct {
	Keywords []string `json:"keywords,omitempty"`
	MustNot  []string `json:"must_not,omitempty"`
	Points   []string `json:"points,omitempty"`
}

type ScorerType string

const (
	ScorerKeyword    ScorerType = "keyword"
	ScorerRegex      ScorerType = "regex"
	ScorerJSONSchema ScorerType = "json_schema"
	ScorerLLMJudge   ScorerType = "llm_judge"
)

type Scorer struct {
	Type      ScorerType `json:"type"`
	All       []string   `json:"all,omitempty"`
	MinRatio  *float64   `json:"min_ratio,omitempty"`
	Pattern   string     `json:"pattern,omitempty"`
	Schema    string     `json:"schema,omitempty"`
	ModelID   int64      `json:"model_id,omitempty"`
	Threshold int32      `json:"threshold,omitempty"`
	Rubric    string     `json:"rubric,omitempty"`
}

func (s Scorer) Valid() error {
	switch s.Type {
	case ScorerKeyword:
		if len(s.All) == 0 && s.MinRatio == nil {
			return fmt.Errorf("scorer keyword: all 或 min_ratio 至少填一个")
		}
		if s.MinRatio != nil && (*s.MinRatio <= 0 || *s.MinRatio > 1) {
			return fmt.Errorf("scorer keyword: min_ratio 必须落在 (0,1]")
		}
	case ScorerRegex:
		if strings.TrimSpace(s.Pattern) == "" {
			return fmt.Errorf("scorer regex: pattern 不能为空")
		}
		if _, err := regexp.Compile(s.Pattern); err != nil {
			return fmt.Errorf("scorer regex: pattern 非法: %w", err)
		}
	case ScorerJSONSchema:
		if strings.TrimSpace(s.Schema) == "" {
			return fmt.Errorf("scorer json_schema: schema 不能为空")
		}
	case ScorerLLMJudge:
		if strings.TrimSpace(s.Rubric) == "" {
			return fmt.Errorf("scorer llm_judge: rubric 不能为空")
		}
		if s.Threshold < 0 || s.Threshold > 100 {
			return fmt.Errorf("scorer llm_judge: threshold 必须落在 [0,100]")
		}
	default:
		return fmt.Errorf("scorer: 未知类型 %q", s.Type)
	}
	return nil
}

// Case 评测用例
type Case struct {
	ID              int64
	DatasetID       int64
	SpaceID         int64
	Input           string
	Expected        *Expectation
	Scorers         []*Scorer
	Weight          int16
	Source          CaseSource
	SourceMessageID int64
	Labels          []*ChunkLabel
	Enabled         bool
	CreatedAt       int64
	UpdatedAt       int64
}

// Validate 用例落库前的统一校验
func (c *Case) Validate() error {
	if strings.TrimSpace(c.Input) == "" {
		return fmt.Errorf("case: input 不能为空")
	}
	for i, scorer := range c.Scorers {
		if scorer == nil {
			return fmt.Errorf("case: 第 %d 个 scorer 为空", i+1)
		}
		if err := scorer.Valid(); err != nil {
			return fmt.Errorf("case: 第 %d 个 %w", i+1, err)
		}
	}
	return nil
}
