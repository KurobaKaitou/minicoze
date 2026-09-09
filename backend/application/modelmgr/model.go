package modelmgr

import "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/service"

var ApplicationSVC = &ApplicationService{}

type ApplicationService struct {
	DomainSVC service.ModelService
}
