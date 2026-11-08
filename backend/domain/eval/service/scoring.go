package service

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"strings"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/eval/entity"
	jsonschema "github.com/santhosh-tekuri/jsonschema/v6"
)

const (
	judgeTimeout     = 60 * time.Second // 不拖垮串行执行器
	judgeMaxAttempts = 2                // 输出解析失败重试 1 次
	regexDetailMax   = 50
)

const judgeSystemPrompt = `你是严格的评测评审员。依据评分标准对被测回答打一个 0-100 的整数分。` +
	`只输出一个 JSON 对象：{"score": <0-100 整数>, "reason": "评分理由"}，不要输出任何其他内容。`

// scoreInput 评分输入；expected 是 run 创建时冻结的期望快照（keyword 回退词源 + judge 参考要点）
type scoreInput struct {
	question            string
	answer              string
	expected            *entity.Expectation
	defaultJudgeModelID int64 // 判分器 ModelID 缺省时回退到 run 级 judge 模型
}

// verdict 单个判分器的裁决
type verdict struct {
	score  int // 0-100
	pass   bool
	detail string // 单判分器依据，由 runScorers 拼进 reason
	err    error  // 判分器自身故障（配置非法 / 模型调用失败），≠ 答错
}

// caseVerdict 用例级聚合裁决
type caseVerdict struct {
	score  int  // 各判分器均分（四舍五入）
	pass   bool // 一票否决：全部判分器通过才算通过
	reason string
}

// runScorers 执行用例的全部判分器并聚合。
// 任一判分器自身故障 → 返回 error，由调用方把该条结果标为 error（不冤枉回答）。
func runScorers(ctx context.Context, scorers []*entity.Scorer, in scoreInput, judge JudgeClient) (caseVerdict, error) {
	var (
		total int
		pass  = true
		parts = make([]string, 0, len(scorers))
	)
	for _, s := range scorers {
		if s == nil {
			continue
		}
		v := scoreOne(ctx, s, in, judge)
		if v.err != nil {
			return caseVerdict{}, fmt.Errorf("scorer %s: %w", s.Type, v.err)
		}
		total += v.score
		if !v.pass {
			pass = false
		}
		parts = append(parts, fmt.Sprintf("%s %s", s.Type, v.detail))
	}
	if len(parts) == 0 {
		return caseVerdict{}, fmt.Errorf("无有效判分器")
	}
	return caseVerdict{
		score:  int(math.Round(float64(total) / float64(len(parts)))),
		pass:   pass,
		reason: strings.Join(parts, "；"),
	}, nil
}

func scoreOne(ctx context.Context, s *entity.Scorer, in scoreInput, judge JudgeClient) verdict {
	switch s.Type {
	case entity.ScorerKeyword:
		return scoreKeyword(s, in)
	case entity.ScorerRegex:
		return scoreRegex(s, in.answer)
	case entity.ScorerJSONSchema:
		return scoreJSONSchema(s, in.answer)
	case entity.ScorerLLMJudge:
		return scoreLLMJudge(ctx, s, in, judge)
	default:
		return verdict{err: fmt.Errorf("未知判分器类型 %q", s.Type)}
	}
}

// scoreKeyword 关键词命中。
// 关键词列表取 Scorer.All；为空时回退冻结期望的 Keywords（让「只配 min_ratio」也有意义）。
// score = 100 × 命中比例（四舍五入）。
// pass：显式配了 All → 全命中（min_ratio ≤ 1 时比例约束被全命中覆盖，恒成立）；
//
//	只配 min_ratio（关键词来自回退）→ 比例 ≥ min_ratio。
func scoreKeyword(s *entity.Scorer, in scoreInput) verdict {
	keywords := normalizeKeywords(s.All)
	fromScorer := len(keywords) > 0
	if !fromScorer && in.expected != nil {
		keywords = normalizeKeywords(in.expected.Keywords)
	}
	if len(keywords) == 0 {
		return verdict{score: 0, pass: false, detail: "未配置有效关键词"}
	}
	lower := strings.ToLower(in.answer)
	matched, missed := 0, make([]string, 0, len(keywords))
	for _, kw := range keywords {
		if strings.Contains(lower, strings.ToLower(kw)) {
			matched++
		} else {
			missed = append(missed, kw)
		}
	}
	ratio := float64(matched) / float64(len(keywords))
	pass := matched == len(keywords) // 缺省：全命中
	if !fromScorer && s.MinRatio != nil {
		pass = ratio >= *s.MinRatio // 只配比例下限时按比例判定
	}
	detail := fmt.Sprintf("命中 %d/%d", matched, len(keywords))
	if len(missed) > 0 {
		detail += "，缺失：" + strings.Join(missed, "、")
	}
	return verdict{score: int(math.Round(ratio * 100)), pass: pass, detail: detail}
}

// scoreRegex 正则命中：命中 100 / 未中 0。
// pattern 在用例保存时已由 Scorer.Valid() 校验，这里编译失败按判分器故障处理。
func scoreRegex(s *entity.Scorer, answer string) verdict {
	re, err := regexp.Compile(s.Pattern)
	if err != nil {
		return verdict{err: fmt.Errorf("pattern 编译失败: %w", err)}
	}
	loc := re.FindStringIndex(answer)
	if loc == nil {
		return verdict{score: 0, pass: false, detail: "未匹配"}
	}
	frag := answer[loc[0]:loc[1]]
	if r := []rune(frag); len(r) > regexDetailMax {
		frag = string(r[:regexDetailMax]) + "…"
	}
	return verdict{score: 100, pass: true, detail: fmt.Sprintf("命中 %q", frag)}
}

// scoreJSONSchema 回答须为符合 schema 的 JSON：剥围栏 → 解析 → 校验。
// 回答本身不合法 → 判 0 不通过；schema 配置非法 → 判分器故障（err）。
func scoreJSONSchema(s *entity.Scorer, answer string) verdict {
	raw := stripJSONFences(answer)
	var instance any
	if err := json.Unmarshal([]byte(raw), &instance); err != nil {
		return verdict{score: 0, pass: false, detail: "回答不是合法 JSON：" + firstLine(err.Error())}
	}
	doc, err := jsonschema.UnmarshalJSON(strings.NewReader(s.Schema))
	if err != nil {
		return verdict{err: fmt.Errorf("schema 不是合法 JSON: %w", err)}
	}
	compiler := jsonschema.NewCompiler()
	if err := compiler.AddResource("schema.json", doc); err != nil {
		return verdict{err: fmt.Errorf("schema 资源添加失败: %w", err)}
	}
	sch, err := compiler.Compile("schema.json")
	if err != nil {
		return verdict{err: fmt.Errorf("schema 编译失败: %w", err)}
	}
	if err := sch.Validate(instance); err != nil {
		return verdict{score: 0, pass: false, detail: "JSON 校验未通过：" + firstLine(err.Error())}
	}
	return verdict{score: 100, pass: true, detail: "JSON Schema 校验通过"}
}

// scoreLLMJudge 调 judge 模型打分；输出解析失败重试 1 次，仍失败视为判分器故障。
func scoreLLMJudge(ctx context.Context, s *entity.Scorer, in scoreInput, judge JudgeClient) verdict {
	if judge == nil {
		return verdict{err: fmt.Errorf("judge 客户端未注入")}
	}
	modelID := s.ModelID
	if modelID <= 0 {
		modelID = in.defaultJudgeModelID
	}
	if modelID <= 0 {
		return verdict{err: fmt.Errorf("未指定 judge 模型（判分器 model_id 与 run.judge_model_id 均为空）")}
	}
	ctx, cancel := context.WithTimeout(ctx, judgeTimeout)
	defer cancel()

	user := judgeUserPrompt(s.Rubric, in)
	var lastErr error
	for attempt := 0; attempt < judgeMaxAttempts; attempt++ {
		text, err := judge.Complete(ctx, modelID, judgeSystemPrompt, user)
		if err == nil {
			var ans judgeAnswer
			if ans, err = parseJudgeAnswer(text); err == nil {
				return judgeVerdict(ans, s.Threshold)
			}
		}
		lastErr = err
	}
	return verdict{err: lastErr}
}

type judgeAnswer struct {
	Score  int    `json:"score"`
	Reason string `json:"reason"`
}

func parseJudgeAnswer(text string) (judgeAnswer, error) {
	var ans judgeAnswer
	raw := extractJSONObject(stripJSONFences(text))
	if err := json.Unmarshal([]byte(raw), &ans); err != nil {
		return ans, fmt.Errorf("输出不是合法 JSON: %w", err)
	}
	return ans, nil
}

func judgeVerdict(ans judgeAnswer, threshold int32) verdict {
	score := ans.Score
	if score < 0 {
		score = 0
	}
	if score > 100 {
		score = 100
	}
	return verdict{
		score:  score,
		pass:   score >= int(threshold),
		detail: fmt.Sprintf("%d 分（阈值 %d）：%s", score, threshold, strings.TrimSpace(ans.Reason)),
	}
}

// judgeUserPrompt 组装 user 消息：评分标准 + 冻结期望（人读的期望给 judge 当参考要点）+ 问题 + 回答
func judgeUserPrompt(rubric string, in scoreInput) string {
	var b strings.Builder
	b.WriteString("【评分标准】\n")
	b.WriteString(strings.TrimSpace(rubric))
	b.WriteString("\n")
	if exp := in.expected; exp != nil {
		if kws := normalizeKeywords(exp.Keywords); len(kws) > 0 {
			b.WriteString("\n【期望包含的关键词】\n" + strings.Join(kws, "、") + "\n")
		}
		if len(exp.Points) > 0 {
			b.WriteString("\n【要点清单】\n")
			for _, p := range exp.Points {
				if p = strings.TrimSpace(p); p != "" {
					b.WriteString("- " + p + "\n")
				}
			}
		}
		if mns := normalizeKeywords(exp.MustNot); len(mns) > 0 {
			b.WriteString("\n【禁止出现】\n" + strings.Join(mns, "、") + "\n")
		}
	}
	b.WriteString("\n【用户问题】\n" + in.question + "\n")
	b.WriteString("\n【被测回答】\n" + in.answer)
	return b.String()
}

// ---- 共用小工具 ----

func normalizeKeywords(list []string) []string {
	out := make([]string, 0, len(list))
	for _, kw := range list {
		if kw = strings.TrimSpace(kw); kw != "" {
			out = append(out, kw)
		}
	}
	return out
}

// stripJSONFences 剥掉 ``` ... ``` 围栏取内容；无围栏原样返回（去首尾空白）
func stripJSONFences(s string) string {
	s = strings.TrimSpace(s)
	start := strings.Index(s, "```")
	if start < 0 {
		return s
	}
	rest := s[start+3:]
	if idx := strings.IndexAny(rest, "\r\n"); idx >= 0 {
		rest = rest[idx+1:] // 跳过语言标记行
	}
	end := strings.LastIndex(rest, "```")
	if end < 0 {
		return strings.TrimSpace(rest)
	}
	return strings.TrimSpace(rest[:end])
}

// extractJSONObject 截取首个 { 到最后一个 } 的片段，兜底模型在 JSON 外加说明文字的场景
func extractJSONObject(s string) string {
	i, j := strings.Index(s, "{"), strings.LastIndex(s, "}")
	if i >= 0 && j > i {
		return s[i : j+1]
	}
	return s
}

// firstLine 取多行错误信息的第一行，避免 reason 里塞进长串
func firstLine(s string) string {
	if idx := strings.IndexAny(s, "\r\n"); idx >= 0 {
		s = s[:idx]
	}
	return strings.TrimSpace(s)
}
