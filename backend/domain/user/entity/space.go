package entity

type SpaceType int32

const (
	SpaceTypePersonal SpaceType = 1
	SpaceTypeTeam     SpaceType = 2
)

func (s SpaceType) String() string {
	switch s {
	case SpaceTypePersonal:
		return "personal"
	case SpaceTypeTeam:
		return "team"
	default:
		return "unknow"
	}
}

func SpaceTypeFromString(s string) (SpaceType, bool) {
	switch s {
	case "personal":
		return SpaceTypePersonal, true
	case "team":
		return SpaceTypeTeam, true
	default:
		return 0, false
	}
}

type Space struct {
	ID          int64
	Name        string
	Description string
	IconURL     string
	SpaceType   SpaceType
	OwnerID     int64
	CreatorID   int64
	CreatedAt   int64
	UpdatedAt   int64
}
