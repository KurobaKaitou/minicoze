package user

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"math/big"
	"net/mail"
	"strings"
	"time"

	"github.com/KurobaKaitou/minicoze/backend/api/model/passport"
	"github.com/KurobaKaitou/minicoze/backend/application/base/ctxutil"
	"github.com/KurobaKaitou/minicoze/backend/domain/user/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/user/service"
	"github.com/KurobaKaitou/minicoze/backend/infra/cache"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/pkg/ptr"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
)

var ApplicationSVC = &ApplicationService{}

const (
	pwdResetCodeKey  = "passport:pwd_reset_code:%s" // 参数是 email,小写
	pwdResetCodeTTL  = 10 * time.Minute
	pwdResetLimitKey = "passport:pwd_reset_code:limit:%s"
	pwdResetLimitTTL = 1 * time.Minute
)

type ApplicationService struct {
	DomainSVC service.UserService
	CacheCli  cache.Cmdable
}

func isValidEmail(email string) bool {
	_, err := mail.ParseAddress(email)
	return err == nil
}

func (u *ApplicationService) ValidateSession(ctx context.Context, sessionKey string) (*entity.Session, error) {
	session, exist, err := u.DomainSVC.ValidateSession(ctx, sessionKey)
	if err != nil {
		return nil, err
	}
	if !exist {
		return nil, errorx.New(errno.ErrUserAuthenticationFailed, errorx.KV("reason", "session not exist"))
	}
	return session, nil
}

func (u *ApplicationService) Register(ctx context.Context, locale string, req *passport.RegisterRequest) (resp *passport.RegisterResponse, sessionKey string, err error) {

	if !isValidEmail(req.Email) {
		return nil, "", fmt.Errorf("invalid email")
	}

	_, err = u.DomainSVC.Create(ctx, &service.CreateUserRequest{
		Email:    req.GetEmail(),
		Password: req.GetPassword(),

		Locale: locale,
	})

	if err != nil {
		return nil, "", err
	}

	userInfo, err := u.DomainSVC.Login(ctx, req.GetEmail(), req.GetPassword())
	if err != nil {
		return nil, "", err
	}

	return &passport.RegisterResponse{
		Data: userDo2PassportTo(userInfo),
		Code: 0,
	}, userInfo.SessionKey, nil
}

func (u *ApplicationService) Login(ctx context.Context, req *passport.LoginRequest) (resp *passport.LoginResponse, sessionKey string, err error) {
	userInfo, err := u.DomainSVC.Login(ctx, req.Email, req.Password)
	if err != nil {
		return nil, "", err
	}

	return &passport.LoginResponse{
		Data: userDo2PassportTo(userInfo),
		Code: 0,
	}, userInfo.SessionKey, nil
}

func (u *ApplicationService) Logout(ctx context.Context, req *passport.LogoutRequest) (resp *passport.LogoutResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	err = u.DomainSVC.Logout(ctx, uid)
	if err != nil {
		return nil, err
	}
	return &passport.LogoutResponse{
		Code: 0,
	}, nil
}

func (u *ApplicationService) GetAccountInfo(ctx context.Context, req *passport.GetAccountInfoRequest) (resp *passport.GetAccountInfoResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	userInfo, err := u.DomainSVC.GetUserInfo(ctx, uid)
	if err != nil {
		return nil, err
	}
	return &passport.GetAccountInfoResponse{
		Data: userDo2PassportTo(userInfo),
		Code: 0,
	}, nil
}

func (u *ApplicationService) UpdateProfile(ctx context.Context, req *passport.UpdateProfileRequest) (resp *passport.UpdateProfileResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	err = u.DomainSVC.UpdateProfile(ctx, &service.UpdateProfileRequest{
		UserID:      uid,
		Name:        req.Name,
		UniqueName:  req.UniqueName,
		Description: req.Description,
		Locale:      req.Locale,
	})
	if err != nil {
		return nil, err
	}
	return &passport.UpdateProfileResponse{
		Code: 0,
	}, nil
}

func (u *ApplicationService) UpdateAvatar(ctx context.Context, mimeType string, req *passport.UpdateAvatarRequest) (resp *passport.UpdateAvatarResponse, err error) {
	var ext string
	switch mimeType {
	case "image/jpeg", "image/jpg":
		ext = "jpg"
	case "image/png":
		ext = "png"
	case "image/gif":
		ext = "gif"
	case "image/webp":
		ext = "webp"
	default:
		return nil, errorx.WrapByCode(err, errno.ErrUserInvalidParamCode,
			errorx.KV("msg", "unsupported image type"))
	}
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	url, err := u.DomainSVC.UpdateAvatar(ctx, uid, ext, req.GetAvatar())
	if err != nil {
		return nil, err
	}
	return &passport.UpdateAvatarResponse{
		Data: &passport.UpdateAvatarResponseData{
			WebURI: url,
		},
		Code: 0,
	}, nil
}

func (u *ApplicationService) ChangePassword(ctx context.Context, req *passport.ChangePasswordRequest) (resp *passport.ChangePasswordResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	err = u.DomainSVC.ChangePassword(ctx, uid, req.GetOldPassword(), req.GetNewPassword())
	if err != nil {
		return nil, err
	}
	return &passport.ChangePasswordResponse{
		Code: 0,
	}, nil
}

func (u *ApplicationService) RequestPasswordReset(ctx context.Context, req *passport.RequestPasswordResetRequest) (resp *passport.RequestPasswordResetResponse, err error) {
	session := ctxutil.GetUserSessionFromCtx(ctx)
	if session == nil {
		return nil, errorx.New(errno.ErrUserAuthenticationFailed, errorx.KV("reason", "session data is nil"))
	}
	if !strings.EqualFold(session.UserEmail, req.GetEmail()) {
		return nil, errorx.New(errno.ErrUserPermissionCode, errorx.KV("msg", "email mismatch"))
	}
	email := strings.ToLower(req.GetEmail())
	// limit
	limitKey := fmt.Sprintf(pwdResetLimitKey, email)
	n, err := u.CacheCli.Incr(ctx, limitKey).Result()
	if err != nil {
		return nil, err
	}
	if n == 1 {
		u.CacheCli.Expire(ctx, limitKey, pwdResetLimitTTL)
	} else {
		return nil, errorx.New(errno.ErrUserInvalidParamCode, errorx.KV("msg", "request too frequently,try later"))
	}
	code, err := genVerifyCode()
	if err != nil {
		return nil, err
	}
	key := fmt.Sprintf(pwdResetCodeKey, email)
	if err := u.CacheCli.Set(ctx, key, code, pwdResetCodeTTL).Err(); err != nil {
		return nil, errorx.WrapByCode(err, errno.ErrUserInvalidParamCode, errorx.KV("msg", "save verification code failed"))
	}
	return &passport.RequestPasswordResetResponse{
		Code: 0,
	}, nil
}

func (u *ApplicationService) ConfirmPasswordReset(ctx context.Context, req *passport.ConfirmPasswordResetRequest) (resp *passport.RequestPasswordResetResponse, err error) {
	email := strings.ToLower(req.GetEmail())
	key := fmt.Sprintf(pwdResetCodeKey, email)
	code, err := u.CacheCli.Get(ctx, key).Result()
	if errors.Is(err, cache.Nil) {
		return nil, errorx.New(errno.ErrUserInvalidParamCode, errorx.KV("msg", "code expired"))
	}
	if err != nil {
		return nil, err
	}
	if code != req.GetVerificationCode() {
		return nil, errorx.New(errno.ErrUserInvalidParamCode, errorx.KV("msg", "invalid code"))
	}
	err = u.DomainSVC.ResetPassword(ctx, email, req.GetNewPassword())
	if err != nil {
		return nil, err
	}
	return &passport.RequestPasswordResetResponse{
		Code: 0,
	}, nil
}

func (u *ApplicationService) GetSpaceList(ctx context.Context, req *passport.GetSpaceListRequest) (resp *passport.GetSpaceListResponse, err error) {
	uid := ctxutil.MustGetUIDFromCtx(ctx)
	spaces, err := u.DomainSVC.GetUserSpaceList(ctx, uid)
	if err != nil {
		return nil, err
	}
	spaceInfos := slices.Transform(spaces, func(spaceDO *entity.Space) *passport.SpaceInfo {
		return &passport.SpaceInfo{
			SpaceID:     spaceDO.ID,
			Name:        spaceDO.Name,
			Description: spaceDO.Description,
			SpaceType:   spaceDO.SpaceType.String(),
			OwnerUserID: spaceDO.OwnerID,
		}
	})
	return &passport.GetSpaceListResponse{
		Code: 0,
		Data: spaceInfos,
	}, nil
}

func genVerifyCode() (string, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(1_000_000))
	if err != nil {
		return "", err
	}
	return fmt.Sprintf("%06d", n.Int64()), nil
}

func userDo2PassportTo(userDo *entity.User) *passport.User {
	var locale *string
	if userDo.Locale != "" {
		locale = ptr.Of(userDo.Locale)
	}

	return &passport.User{
		ID:          userDo.ID,
		Name:        userDo.Name,
		UniqueName:  userDo.UniqueName,
		Email:       userDo.Email,
		Description: userDo.Description,
		AvatarURL:   userDo.IconURL,
		Locale:      locale,
		CreateAt:    userDo.CreatedAt / 1000,
	}
}
