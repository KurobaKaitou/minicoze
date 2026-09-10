package entity

type ProviderStatus int32

const (
	ProviderStatusEnabled  ProviderStatus = 1
	ProviderStatusDisabled ProviderStatus = 2
)

type Provider struct {
	ID          int64
	Name        string
	Protocol    string
	APIProtocol string
	BaseURL     string
	APIKey      string
	Status      ProviderStatus

	CreatedAt int64 // creation time
	UpdatedAt int64 // update time
}

func ProviderStatusFromEnabled(enabled bool) ProviderStatus {
	if enabled {
		return ProviderStatusEnabled
	}
	return ProviderStatusDisabled
}
