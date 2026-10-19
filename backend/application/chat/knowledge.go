package chat

import (
	"encoding/json"
	"fmt"
	"strings"

	knowledgeService "github.com/KurobaKaitou/minicoze/backend/domain/knowledge/service"
	"github.com/cloudwego/eino/schema"
)

type knowledgeBinding struct {
	KnowledgeIDs []int64 `json:"knowledge_ids"`
}

func parseKnowledgeIDs(raw string) []int64 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil
	}
	// 形状 1：裸数组
	var list []int64
	if err := json.Unmarshal([]byte(raw), &list); err == nil {
		out := make([]int64, 0, len(list))
		for _, id := range list {
			if id > 0 {
				out = append(out, id)
			}
		}
		return out
	}
	// 形状 2：{"knowledge_ids":[...]}
	var binding knowledgeBinding
	if err := json.Unmarshal([]byte(raw), &binding); err != nil {
		return nil
	}
	out := make([]int64, 0, len(binding.KnowledgeIDs))
	for _, id := range binding.KnowledgeIDs {
		if id > 0 {
			out = append(out, id)
		}
	}
	return out
}

func injectKnowledgeContext(messages []*schema.Message, citations []*knowledgeService.Citation) []*schema.Message {
	if len(citations) == 0 || len(messages) == 0 {
		return messages
	}
	var sb strings.Builder
	sb.WriteString("以下是用户问题相关的知识库资料，请优先依据这些资料回答；")
	sb.WriteString("引用某条资料时在句末标注它的编号，例如 [1]。资料不足时直说不知道，不要编造。\n\n")
	for _, c := range citations {
		fmt.Fprintf(&sb, "[%d] %s\n", c.Index, c.DocumentName)
		sb.WriteString(trimForPrompt(c.Content, 1200))
		sb.WriteString("\n\n")
	}
	contextMsg := &schema.Message{Role: schema.System, Content: sb.String()}

	out := make([]*schema.Message, 0, len(messages)+1)
	out = append(out, messages[0]) // 原有系统提示
	out = append(out, contextMsg)
	out = append(out, messages[1:]...)
	return out
}

// trimForPrompt 单条资料最多给这么多字符（400 token 的切片一般 1200 字符够用），
// 防止一次命中 5 条大切片把上下文撑爆。
func trimForPrompt(s string, max int) string {
	r := []rune(s)
	if len(r) <= max {
		return s
	}
	return string(r[:max]) + "…"
}

// knowledgeRecallPayload 推送/落库的召回卡片数据（前端拿它渲染折叠卡片）。
type knowledgeRecallPayload struct {
	Query      string                       `json:"query"`
	StatusCode int32                        `json:"status_code"`
	Citations  []*knowledgeService.Citation `json:"citations"`
	TimingsMs  map[string]int64             `json:"timings_ms,omitempty"`
	Overlap    map[string]int32             `json:"overlap,omitempty"`
	Degraded   []int64                      `json:"degraded,omitempty"`
}

// buildKnowledgeRecallContent 召回卡片的消息正文（前端把它当 JSON 解析）。
func buildKnowledgeRecallContent(recall *knowledgeService.ChatRetrieveResult, statusCode int32) string {
	if recall == nil {
		return ""
	}
	body, err := json.Marshal(knowledgeRecallPayload{
		Query:      recall.Query,
		StatusCode: statusCode,
		Citations:  recall.Citations,
		TimingsMs:  recall.TimingsMs,
		Overlap:    recall.Overlap,
		Degraded:   recall.Degraded,
	})
	if err != nil {
		return ""
	}
	return string(body)
}

func buildRetrievalMetaInfo(knowledgeIDs []int64, recall *knowledgeService.ChatRetrieveResult, statusCode int32) string {
	if len(knowledgeIDs) == 0 && recall == nil {
		return ""
	}
	meta := map[string]any{
		"retrieval": map[string]any{
			"knowledge_ids": knowledgeIDs,
			"status_code":   statusCode,
		},
	}
	if recall != nil {
		retrieval := meta["retrieval"].(map[string]any)
		retrieval["query"] = recall.Query
		retrieval["timings_ms"] = recall.TimingsMs
		if len(recall.Overlap) > 0 {
			retrieval["overlap"] = recall.Overlap
		}
		if len(recall.Degraded) > 0 {
			retrieval["degraded"] = recall.Degraded
		}
		meta["citations"] = recall.Citations
		if recall.Filtered > 0 {
			retrieval["filtered"] = recall.Filtered
		}
	}
	body, err := json.Marshal(meta)
	if err != nil {
		return ""
	}
	return string(body)
}
