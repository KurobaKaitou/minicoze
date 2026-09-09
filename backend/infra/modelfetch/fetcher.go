package modelfetch

import (
	"context"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
	"github.com/KurobaKaitou/minicoze/backend/infra/modelfetch/impl/openai"
)

type protocolFetcher interface {
	ListModels(ctx context.Context, provider entity.Provider) ([]entity.RemoteModel, error)
}

type Fetcher struct {
	protocolFetchers map[entity.Protocol]protocolFetcher
}

func New() *Fetcher {
	return &Fetcher{
		protocolFetchers: map[entity.Protocol]protocolFetcher{
			entity.ProtocolOpenAI: openai.New(),
		},
	}
}

func (f *Fetcher) ListModels(ctx context.Context, provider entity.Provider) ([]entity.RemoteModel, error) {
	impl, ok := f.protocolFetchers[entity.Protocol(provider.Protocol)]
	if !ok {
		return nil, fmt.Errorf("provider %s not found", provider.Protocol)
	}
	return impl.ListModels(ctx, provider)
}
