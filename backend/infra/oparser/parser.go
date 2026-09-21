package oparser

import (
	"context"
	"fmt"

	pluginEntity "github.com/KurobaKaitou/minicoze/backend/domain/plugin/entity"
)

func New(openAPI OpenAPIParser, curl CurlParser) Parser {
	return &parser{
		openAPI: openAPI,
		curl:    curl,
	}
}

type ParsedPlugin struct {
	Title       string
	Description string
	BaseURL     string
	Tools       []*pluginEntity.Tool
}

type Parser interface {
	Parse(ctx context.Context, source, spec string) (*ParsedPlugin, error)
}

type parser struct {
	openAPI OpenAPIParser
	curl    CurlParser
}

type OpenAPIParser interface {
	Parse(ctx context.Context, doc []byte) (*ParsedPlugin, error)
}

type CurlParser interface {
	Parse(ctx context.Context, cmd string) (*ParsedPlugin, error)
}

func (p *parser) Parse(ctx context.Context, source, spec string) (*ParsedPlugin, error) {
	switch source {
	case "openapi":
		return p.openAPI.Parse(ctx, []byte(spec))
	case "curl":
		return p.curl.Parse(ctx, spec)
	default:
		return nil, fmt.Errorf("unsupported plugin source: %s", source)
	}
}
