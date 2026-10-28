package dal

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/domain/user/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/user/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/user/internal/dal/query"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"gorm.io/gorm"
)

func NewUserDAO(db *gorm.DB) *UserDAO {
	return &UserDAO{
		query: query.Use(db),
	}
}

type UserDAO struct {
	query *query.Query
}

func (dao *UserDAO) CreateUserWithSpace(ctx context.Context, userDO *entity.User, spaceDO *entity.Space, spaceUserDO *entity.SpaceUser) error {
	return dao.query.Transaction(func(tx *query.Query) error {
		if spaceDO != nil {
			if err := tx.Space.WithContext(ctx).Create(spaceDo2Po(spaceDO)); err != nil {
				return fmt.Errorf("create space: %w", err)
			}
		}
		if err := tx.User.WithContext(ctx).Create(userDo2Po(userDO)); err != nil {
			return fmt.Errorf("create user: %w", err)
		}
		if err := tx.SpaceUser.WithContext(ctx).Create(spaceUserDo2Po(spaceUserDO)); err != nil {
			return fmt.Errorf("add space user: %w", err)
		}
		return nil
	})
}

func (dao *UserDAO) ChangePassword(ctx context.Context, userID int64, password string) error {
	_, err := dao.query.User.WithContext(ctx).Where(dao.query.User.ID.Eq(userID)).Updates(
		map[string]interface{}{
			"password":   password,
			"updated_at": time.Now().UnixMilli(),
		},
	)
	return err
}

func (dao *UserDAO) UpdateAvatar(ctx context.Context, userID int64, iconURI string) error {
	_, err := dao.query.User.WithContext(ctx).Where(dao.query.User.ID.Eq(userID)).Updates(
		map[string]interface{}{
			"icon_uri":   iconURI,
			"updated_at": time.Now().UnixMilli(),
		})
	return err
}

func (dao *UserDAO) UpdateProfile(ctx context.Context, userID int64, updates map[string]interface{}) error {
	_, err := dao.query.User.WithContext(ctx).Where(dao.query.User.ID.Eq(userID)).Updates(updates)
	return err
}

func (dao *UserDAO) GetUserBySessionKey(ctx context.Context, sessionKey string) (*entity.User, bool, error) {
	userPO, err := dao.query.User.WithContext(ctx).Where(dao.query.User.SessionKey.Eq(sessionKey)).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	return userPo2Do(userPO), true, nil
}

func (dao *UserDAO) GetUserByID(ctx context.Context, userID int64) (*entity.User, error) {
	userPO, err := dao.query.User.WithContext(ctx).Where(dao.query.User.ID.Eq(userID)).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, errorx.New(errno.ErrUserNotFoundCode)
	}
	if err != nil {
		return nil, err
	}
	return userPo2Do(userPO), nil
}

func (dao *UserDAO) ClearSessionKey(ctx context.Context, userID int64) error {
	_, err := dao.query.User.WithContext(ctx).Where(dao.query.User.ID.Eq(userID)).UpdateColumn(dao.query.User.SessionKey, "")
	return err
}

func (dao *UserDAO) UpdateSessionKey(ctx context.Context, userID int64, sessionKey string) error {
	_, err := dao.query.User.WithContext(ctx).Where(dao.query.User.ID.Eq(userID)).Updates(
		map[string]interface{}{
			"session_key": sessionKey,
			"updated_at":  time.Now().UnixMilli(),
		},
	)
	return err
}

func (dao *UserDAO) CheckUniqueNameExist(ctx context.Context, uniqueName string) (bool, error) {
	_, err := dao.query.User.WithContext(ctx).Select(dao.query.User.ID).Where(
		dao.query.User.UniqueName.Eq(uniqueName),
	).First()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

func (dao *UserDAO) GetUserByEmail(ctx context.Context, email string) (*entity.User, bool, error) {
	userPO, err := dao.query.User.WithContext(ctx).Where(dao.query.User.Email.Eq(email)).First()
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, false, nil
		}
		return nil, false, err
	}
	return userPo2Do(userPO), true, err
}

func (dao *UserDAO) CheckEmailExist(ctx context.Context, email string) (bool, error) {
	_, exist, err := dao.GetUserByEmail(ctx, email)
	if !exist {
		return false, err
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

func (dao *UserDAO) CreateUser(ctx context.Context, userDO *entity.User) error {
	userPO := userDo2Po(userDO)
	return dao.query.User.WithContext(ctx).Create(userPO)
}

func userDo2Po(userDO *entity.User) *model.User {
	return &model.User{
		ID:           userDO.ID,
		Name:         userDO.Name,
		UniqueName:   userDO.UniqueName,
		Email:        userDO.Email,
		Password:     userDO.Password,
		Description:  userDO.Description,
		IconURI:      userDO.IconURI,
		UserVerified: userDO.UserVerified,
		Locale:       userDO.Locale,
		SessionKey:   userDO.SessionKey,
	}
}

func userPo2Do(userPO *model.User) *entity.User {
	return &entity.User{
		ID:           userPO.ID,
		Name:         userPO.Name,
		UniqueName:   userPO.UniqueName,
		Email:        userPO.Email,
		Password:     userPO.Password,
		Description:  userPO.Description,
		IconURI:      userPO.IconURI,
		UserVerified: userPO.UserVerified,
		Locale:       userPO.Locale,
		SessionKey:   userPO.SessionKey,
		CreatedAt:    userPO.CreatedAt,
		UpdatedAt:    userPO.UpdatedAt,
	}

}
