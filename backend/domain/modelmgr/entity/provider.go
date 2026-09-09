package entity

type ProviderStatus int32

const (
	ProviderStatusDisabled ProviderStatus = 1
	ProviderStatusEnabled  ProviderStatus = 2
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
