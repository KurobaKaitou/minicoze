package modelfetch

import (
	"context"
	"fmt"

	"github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
)

type ProtocolFetcher interface {
	ListModels(ctx context.Context, provider entity.Provider) ([]entity.RemoteModel, error)
}

type Fetcher struct {
	protocolFetchers map[entity.Protocol]ProtocolFetcher
}

func New(fetchers map[entity.Protocol]ProtocolFetcher) *Fetcher {
	return &Fetcher{protocolFetchers: fetchers}
}

func (f *Fetcher) ListModels(ctx context.Context, provider entity.Provider) ([]entity.RemoteModel, error) {
	impl, ok := f.protocolFetchers[entity.Protocol(provider.Protocol)]
	if !ok {
		return nil, fmt.Errorf("provider %s not found", provider.Protocol)
	}
	return impl.ListModels(ctx, provider)
}
