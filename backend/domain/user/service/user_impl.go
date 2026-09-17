package service

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"fmt"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	userEntity "github.com/KurobaKaitou/minicoze/backend/domain/user/entity"
	"github.com/KurobaKaitou/minicoze/backend/domain/user/internal/dal/model"
	"github.com/KurobaKaitou/minicoze/backend/domain/user/repository"
	"github.com/KurobaKaitou/minicoze/backend/infra/idgen"
	"github.com/KurobaKaitou/minicoze/backend/pkg/errorx"
	"github.com/KurobaKaitou/minicoze/backend/pkg/lang/slices"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"github.com/KurobaKaitou/minicoze/backend/pkg/ptr"
	"github.com/KurobaKaitou/minicoze/backend/types/consts"
	"github.com/KurobaKaitou/minicoze/backend/types/errno"
	"github.com/cloudwego/hertz/pkg/common/json"
	"golang.org/x/crypto/argon2"
)

type Components struct {
	IDGen          idgen.IDGenerator
	UserRepo       repository.UserRepository
	SpaceRepo      repository.SpaceRepository
	SessionHMACKey []byte
}

func NewUserDomain(ctx context.Context, c *Components) UserService {
	return &userImpl{
		Components: c,
	}
}

type userImpl struct {
	*Components
}

func (u *userImpl) CheckSpaceMembership(ctx context.Context, spaceID int64, userID int64) error {
	if spaceID <= 0 || userID <= 0 {
		return errorx.New(errno.ErrUserInvalidParamCode, errorx.KV("msg", "invalid space or user id"))
	}
	isMember, err := u.SpaceRepo.IsSpaceMember(ctx, spaceID, userID)
	if err != nil {
		return err
	}
	if !isMember {
		return errorx.New(errno.ErrUserPermissionCode, errorx.KV("msg", "not a member of this space"))
	}
	return nil
}

func (u *userImpl) GetUserSpaceList(ctx context.Context, userID int64) (spaces []*userEntity.Space, err error) {
	userSpaces, err := u.SpaceRepo.GetSpaceList(ctx, userID)
	if err != nil {
		return nil, err
	}
	spaceIDs := slices.Transform(userSpaces, func(us *userEntity.SpaceUser) int64 {
		return us.SpaceID
	})
	spaceModels, err := u.SpaceRepo.GetSpaceByIDs(ctx, spaceIDs)
	if err != nil {
		return nil, err
	}
	uris := slices.ToMap(spaceModels, func(sm *userEntity.Space) (string, bool) {
		return sm.IconURL, false
	})
	urls := make(map[string]string, len(uris))
	// TODO fetch Icon url
	return slices.Transform(spaceModels, func(sm *userEntity.Space) *userEntity.Space {
		return spacePo2Do(sm, urls[sm.IconURL])
	}), nil
}

func (u *userImpl) GetUserSpaceBySpaceIDs(ctx context.Context, spaceIDs []int64) (spaces []*userEntity.Space, err error) {
	if len(spaceIDs) == 0 {
		return nil, errorx.New(errno.ErrUserInvalidParamCode, errorx.KV("msg", "spaceID cannot be empty"))
	}
	spaceModels, err := u.SpaceRepo.GetSpaceByIDs(ctx, spaceIDs)
	if err != nil {
		return nil, err
	}
	if len(spaceModels) == 0 {
		return []*userEntity.Space{}, nil
	}
	uris := slices.ToMap(spaceModels, func(sm *userEntity.Space) (string, bool) {
		return sm.IconURL, false
	})

	urls := make(map[string]string, len(uris))
	// TODO fetch Icon url
	return slices.Transform(spaceModels, func(sm *userEntity.Space) *userEntity.Space {
		return spacePo2Do(sm, urls[sm.IconURL])
	}), nil
}

func (u *userImpl) ChangePassword(ctx context.Context, userID int64, oldPassword string, newPassword string) (err error) {
	userModel, err := u.UserRepo.GetUserByID(ctx, userID)
	if err != nil {
		return err
	}
	valid, err := verifyPassword(oldPassword, userModel.Password)
	if err != nil {
		return err
	}
	if !valid {
		return fmt.Errorf("old password is invalid")
	}
	return u.setPassword(ctx, userID, newPassword)
}

func (u *userImpl) ResetPassword(ctx context.Context, email, newPassword string) (err error) {
	userInfo, exist, err := u.UserRepo.GetUserByEmail(ctx, email)
	if err != nil {
		return err
	}
	if !exist {
		return errorx.New(errno.ErrUserPermissionCode, errorx.KV("msg", "user not found"))
	}
	return u.setPassword(ctx, userInfo.ID, newPassword)
}

func (u *userImpl) setPassword(ctx context.Context, userID int64, newPassword string) (err error) {
	if len(newPassword) < 8 {
		return errorx.New(errno.ErrUserInvalidParamCode, errorx.KV("msg", "password too short"))
	}
	hashed, err := hashPassword(newPassword)
	if err != nil {
		return err
	}
	return u.UserRepo.ChangePassword(ctx, userID, hashed)
}

func (u *userImpl) UpdateAvatar(ctx context.Context, userID int64, ext string, avatar []byte) (url string, err error) {
	avatarKey := "user_avatar/" + strconv.FormatInt(userID, 10) + "." + ext
	err = u.UserRepo.UpdateAvatar(ctx, userID, avatarKey)
	if err != nil {
		return "", err
	}
	return avatarKey, nil
}

func (u *userImpl) ValidateProfileUpdate(ctx context.Context, req *ValidateProfileUpdateRequest) (resp *ValidateProfileUpdateResponse, err error) {
	if req.UniqueName == nil && req.Email == nil {
		return nil, errorx.New(errno.ErrUserInvalidParamCode, errorx.KV("msg", "missing parameter"))
	}
	if req.UniqueName != nil {
		uniqueName := ptr.From(req.UniqueName)
		charNum := utf8.RuneCountInString(uniqueName)
		if charNum < 4 || charNum > 20 {
			return &ValidateProfileUpdateResponse{
				Code: UniqueNameTooShortOrTooLong,
				Msg:  "unique name length should be between 4 and 20",
			}, nil
		}
		exist, err := u.UserRepo.CheckUniqueNameExist(ctx, uniqueName)
		if err != nil {
			return nil, err
		}
		if exist {
			return &ValidateProfileUpdateResponse{
				Code: UniqueNameExist,
				Msg:  "unique name existed",
			}, nil
		}
	}
	return &ValidateProfileUpdateResponse{
		Code: ValidateSuccess,
		Msg:  "success",
	}, nil
}

func (u *userImpl) UpdateProfile(ctx context.Context, req *UpdateProfileRequest) (err error) {
	updates := map[string]interface{}{
		"updated_at": time.Now().UnixMilli(),
	}
	if req.UniqueName != nil {
		resp, err := u.ValidateProfileUpdate(ctx, &ValidateProfileUpdateRequest{
			UniqueName: req.UniqueName,
		})
		if err != nil {
			return err
		}
		if resp.Code != ValidateSuccess {
			return errorx.New(errno.ErrUserInvalidParamCode, errorx.KV("msg", resp.Msg))
		}
		updates["unique_name"] = ptr.From(req.UniqueName)
	}
	if req.Name != nil {
		updates["name"] = ptr.From(req.Name)
	}
	if req.Description != nil {
		updates["description"] = ptr.From(req.Description)
	}
	if req.Locale != nil {
		updates["locale"] = ptr.From(req.Locale)
	}
	err = u.UserRepo.UpdateProfile(ctx, req.UserID, updates)
	if err != nil {
		return err
	}

	return nil
}

func (u *userImpl) ValidateSession(ctx context.Context, sessionKey string) (session *userEntity.Session, exist bool, err error) {
	sessionModel, err := u.verifySessionKey(sessionKey)
	if err != nil {
		return nil, false, fmt.Errorf("session key verification failed: %w", err)
	}
	// retrieve user information from the database
	userModel, exist, err := u.UserRepo.GetUserBySessionKey(ctx, sessionKey)
	if err != nil {
		return nil, false, err
	}
	if !exist {
		return nil, false, nil
	}

	return &userEntity.Session{
		UserID:    userModel.ID,
		Locale:    userModel.Locale,
		UserEmail: userModel.Email,
		CreatedAt: sessionModel.CreatedAt,
		ExpiresAt: sessionModel.ExpiresAt,
	}, true, nil

}

func (u *userImpl) GetUserInfo(ctx context.Context, userID int64) (user *userEntity.User, err error) {
	if userID <= 0 {
		return nil, fmt.Errorf("userId must be greater than zero")
	}
	userModel, err := u.UserRepo.GetUserByID(ctx, userID)
	if err != nil {
		return nil, err
	}
	return userModel, nil
}

func (u *userImpl) Create(ctx context.Context, req *CreateUserRequest) (user *userEntity.User, err error) {
	exist, err := u.UserRepo.CheckEmailExist(ctx, req.Email)
	if err != nil {
		return nil, err
	}
	if exist {
		return nil, fmt.Errorf("user with email %s already exists", req.Email)
	}
	hashedPassword, err := hashPassword(req.Password)
	if err != nil {
		return nil, err
	}
	name := req.Name
	if name == "" {
		name = strings.Split(req.Email, "@")[0]
	}
	userID, err := u.IDGen.GenID(ctx)
	if err != nil {
		return nil, fmt.Errorf("failed to generate user id: %w", err)
	}

	now := time.Now().UnixMilli()
	spaceID := req.SpaceID
	if spaceID <= 0 {
		var sid int64
		sid, err = u.IDGen.GenID(ctx)
		if err != nil {
			return nil, fmt.Errorf("failed to generate space id: %w", err)
		}

		err = u.SpaceRepo.CreateSpace(ctx, &userEntity.Space{
			ID:          sid,
			Name:        "Personal Space",
			Description: "This is your personal space",
			IconURL:     "",
			OwnerID:     userID,
			CreatorID:   userID,
			CreatedAt:   now,
			UpdatedAt:   now,
		})
		if err != nil {
			return nil, fmt.Errorf("create personal space failed: %w", err)
		}
		spaceID = sid
	}
	newUser := &userEntity.User{
		ID:           userID,
		Name:         name,
		UniqueName:   u.getUniqueNameFormEmail(ctx, req.Email),
		Email:        req.Email,
		Password:     hashedPassword,
		Description:  req.Description,
		UserVerified: false,
		Locale:       req.Locale,
		CreatedAt:    now,
		UpdatedAt:    now,
	}
	err = u.UserRepo.CreateUser(ctx, newUser)
	if err != nil {
		return nil, fmt.Errorf("failed to create user: %w", err)
	}
	err = u.SpaceRepo.AddSpaceUser(ctx, &userEntity.SpaceUser{
		SpaceID:   spaceID,
		UserID:    userID,
		RoleType:  1,
		CreatedAt: now,
		UpdatedAt: now,
	})
	if err != nil {
		return nil, fmt.Errorf("failed to add user to space: %w", err)
	}
	userDO, err := u.UserRepo.GetUserByID(ctx, newUser.ID)
	if err != nil {
		return nil, err
	}
	return userDO, nil
}

func (u *userImpl) Login(ctx context.Context, email, password string) (user *userEntity.User, err error) {
	userModel, exist, err := u.UserRepo.GetUserByEmail(ctx, email)
	if err != nil {
		return nil, err
	}
	if !exist {
		return nil, fmt.Errorf("user not found")
	}
	valid, err := verifyPassword(password, userModel.Password)
	if err != nil {
		return nil, err
	}
	if !valid {
		return nil, fmt.Errorf("invalid password")
	}
	uniqueSessionID, err := u.IDGen.GenID(ctx)
	if err != nil {
		return nil, fmt.Errorf("failed to generate unique session id: %w", err)
	}
	sessionKey, err := u.generateSessionKey(uniqueSessionID)
	if err != nil {
		return nil, err
	}

	// Update user session key
	err = u.UserRepo.UpdateSessionKey(ctx, userModel.ID, sessionKey)
	if err != nil {
		return nil, err
	}
	userModel.SessionKey = sessionKey

	return userModel, err
}

func (u *userImpl) Logout(ctx context.Context, userID int64) (err error) {
	err = u.UserRepo.ClearSessionKey(ctx, userID)
	if err != nil {
		return err
	}
	return nil
}

func (u *userImpl) getUniqueNameFormEmail(ctx context.Context, email string) string {
	arr := strings.Split(email, "@")
	if len(arr) != 2 {
		return email
	}
	username := arr[0]
	exist, err := u.UserRepo.CheckUniqueNameExist(ctx, username)
	if err != nil {
		logs.CtxWarnf(ctx, "check unique name %s exist error: %v", username, err)
		return email
	}
	if exist {
		logs.CtxWarnf(ctx, "unique name %s already exists", username)
		return email
	}
	return username
}

type argon2Params struct {
	memory      uint32
	iterations  uint32
	parallelism uint8
	saltLength  uint32
	keyLength   uint32
}

var defaultArgon2Params = &argon2Params{
	memory:      64 * 1024, // 64MB
	iterations:  3,
	parallelism: 4,
	saltLength:  16,
	keyLength:   32,
}

type Session struct {
	ID        int64     `json:"id"`
	CreatedAt time.Time `json:"created_at"`
	ExpiresAt time.Time `json:"expires_at"`
}

// Generate a secure session key
func (u *userImpl) generateSessionKey(sessionID int64) (string, error) {
	// Create the default session structure (without the user ID, which will be set in the Login method)
	session := Session{
		ID:        sessionID,
		CreatedAt: time.Now(),
		ExpiresAt: time.Now().Add(consts.DefaultSessionDuration),
	}

	// Serialize session data
	sessionData, err := json.Marshal(session)
	if err != nil {
		return "", err
	}

	// Calculate HMAC signatures to ensure integrity
	h := hmac.New(sha256.New, u.SessionHMACKey)
	h.Write(sessionData)
	signature := h.Sum(nil)

	// Combining session data and signatures
	finalData := append(sessionData, signature...)

	// Base64 encoding final result
	return base64.RawURLEncoding.EncodeToString(finalData), nil
}

func (u *userImpl) verifySessionKey(sessionKey string) (*Session, error) {
	data, err := base64.RawURLEncoding.DecodeString(sessionKey)
	if err != nil {
		return nil, fmt.Errorf("failed to decode session key: %w", err)
	}
	if len(data) < 32 {
		return nil, fmt.Errorf("session data too short")
	}
	sessionData := data[:len(data)-32]
	signature := data[len(data)-32:]

	// verify signature
	h := hmac.New(sha256.New, u.SessionHMACKey)
	h.Write(sessionData)
	expectedSignature := h.Sum(nil)
	if !hmac.Equal(signature, expectedSignature) {
		return nil, fmt.Errorf("invalid session signature")
	}
	var session Session
	err = json.Unmarshal(sessionData, &session)
	if err != nil {
		return nil, fmt.Errorf("invalid session data: %w", err)
	}

	// Check if the session has expired
	if time.Now().After(session.ExpiresAt) {
		return nil, fmt.Errorf("session expired")
	}

	return &session, nil
}

func hashPassword(password string) (string, error) {
	p := defaultArgon2Params

	// Generate random salt values
	salt := make([]byte, p.saltLength)
	_, err := rand.Read(salt)
	if err != nil {
		return "", err
	}

	// Calculate the hash value using the Argon2id algorithm
	hash := argon2.IDKey(
		[]byte(password),
		salt,
		p.iterations,
		p.memory,
		p.parallelism,
		p.keyLength,
	)

	// Encoding to base64 format
	b64Salt := base64.RawStdEncoding.EncodeToString(salt)
	b64Hash := base64.RawStdEncoding.EncodeToString(hash)

	// Format: $argon2id $v = 19 $m = 65536, t = 3, p = 4 $< salt > $< hash >
	encoded := fmt.Sprintf("$argon2id$v=19$m=%d,t=%d,p=%d$%s$%s",
		p.memory, p.iterations, p.parallelism, b64Salt, b64Hash)

	return encoded, nil
}

// Verify that the passwords match
func verifyPassword(password, encodedHash string) (bool, error) {
	// Parse the encoded hash string
	parts := strings.Split(encodedHash, "$")
	if len(parts) != 6 {
		return false, fmt.Errorf("invalid encoded hash")
	}
	var p argon2Params
	_, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &p.memory, &p.iterations, &p.parallelism)
	if err != nil {
		return false, err
	}
	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil {
		return false, err
	}
	p.saltLength = uint32(len(salt))
	decodedHash, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil {
		return false, err
	}
	p.keyLength = uint32(len(decodedHash))

	// Calculate the hash value using the same parameters and salt values
	computedHash := argon2.IDKey(
		[]byte(password),
		salt,
		p.iterations,
		p.memory,
		p.parallelism,
		p.keyLength,
	)
	// Compare the calculated hash value with the stored hash value
	return subtle.ConstantTimeCompare(decodedHash, computedHash) == 1, nil
}

func userPo2Do(model *model.User, iconURL string) *userEntity.User {
	return &userEntity.User{
		ID:           model.ID,
		Name:         model.Name,
		UniqueName:   model.UniqueName,
		Email:        model.Email,
		Password:     model.Password,
		Description:  model.Description,
		IconURI:      model.IconURI,
		IconURL:      iconURL,
		UserVerified: model.UserVerified,
		Locale:       model.Locale,
		SessionKey:   model.SessionKey,
		CreatedAt:    model.CreatedAt,
		UpdatedAt:    model.UpdatedAt,
	}
}

func spacePo2Do(model *userEntity.Space, iconURL string) *userEntity.Space {
	return &userEntity.Space{
		ID:          model.ID,
		Name:        model.Name,
		Description: model.Description,
		IconURL:     iconURL,
		SpaceType:   userEntity.SpaceTypePersonal,
		OwnerID:     model.OwnerID,
		CreatorID:   model.CreatorID,
		CreatedAt:   model.CreatedAt,
		UpdatedAt:   model.UpdatedAt,
	}
}
