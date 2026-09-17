package entity

type UserRoleType int32

const (
	Owner  UserRoleType = 1
	Admin  UserRoleType = 2
	Member UserRoleType = 3
)

type SpaceUser struct {
	ID       int64
	SpaceID  int64
	UserID   int64
	RoleType UserRoleType

	CreatedAt int64
	UpdatedAt int64
}
