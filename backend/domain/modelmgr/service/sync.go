package service

import (
	"context"
	"strings"

	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
)

func f64(v float64) *float64 { return &v }

func defaultParamMeta() []entity.Parameter {
	return []entity.Parameter{
		{Name: "temperature", Label: "温度", Type: "float",
			Min: f64(0), Max: f64(2), Default: f64(0.7)},
		{Name: "top_p", Label: "Top P", Type: "float",
			Min: f64(0), Max: f64(1), Default: f64(0.9)},
		{Name: "max_tokens", Label: "最大回复长度", Type: "int",
			Min: f64(1), Max: f64(8192), Default: f64(2048)},
	}
}

func guessModelType(name string) entity.ModelType {
	lower := strings.ToLower(name)
	switch {
	case strings.Contains(lower, "embed"), strings.Contains(lower, "bge"):
		return entity.ModelTypeEmbedding
	case strings.Contains(lower, "rerank"):
		return entity.ModelTypeRerank
	default:
		return entity.ModelTypeLLM
	}
}

type ModelListFetcher interface {
	ListModels(ctx context.Context, provider entity.Provider) ([]entity.RemoteModel, error)
}
