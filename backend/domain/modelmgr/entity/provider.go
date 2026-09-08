package entity

type ProviderStatus int32

const (
	ProviderStatusDisabled ProviderStatus = 0
	ProviderStatusEnabled  ProviderStatus = 1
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
