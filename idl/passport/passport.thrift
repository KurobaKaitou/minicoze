namespace go passport

// 空响应数据，保持统一的 { code, msg, data } 响应结构
struct EmptyData {
}

struct User {
    // Align with the original interface field name
    1: required i64 id (agw.js_conv = "str", api.js_conv = "true")
    2: required string name
    3: required string unique_name
    4: required string email
    5: required string description
    6: required string avatar_url
    7: optional string locale
    8: i64 create_at // unix timestamp in seconds
}
// Register
struct RegisterRequest {
    1: required string email
    2: required string password
    3: required string name
}

struct RegisterResponse {
    1: required i32 code
    2: required string msg
    3: required User data
}

// Login
struct LoginRequest {
    1: required string email
    2: required string password
}

struct LoginResponse {
    1: required i32 code
    2: required string msg
    3: required User data
}

// Logout
struct LogoutRequest {

}

struct LogoutResponse {
    1: required i32 code
    2: required string msg
    3: EmptyData data
}

// Current user
struct GetAccountInfoRequest {
}

struct GetAccountInfoResponse {
    1: required i32 code
    2: required string msg
    3: required User data
}

// Update profile
struct UpdateProfileRequest {
    1: optional string name
    2: optional string unique_name
    3: optional string description
    4: optional string locale
}

struct UpdateProfileResponse {
    1: required i32 code
    2: required string msg
    3: required User data
}
// Update Avatar
struct UpdateAvatarRequest {
    1: required binary avatar (api.form = "avatar")
}

struct UpdateAvatarResponseData {
    1: required string web_uri
}
struct UpdateAvatarResponse {
    1: required i32 code
    2: required string msg
    3: required UpdateAvatarResponseData data
}

// Change password
struct ChangePasswordRequest {
    1: required string old_password
    2: required string new_password
}

struct ChangePasswordResponse {
    1: required i32 code
    2: required string msg
    3: required EmptyData data
}

// Forget password
// Step 1: Send verification code to email
struct RequestPasswordResetRequest {
    1: required string email
}

struct RequestPasswordResetResponse {
    1: required i32 code
    2: required string msg
    3: required EmptyData data
}

// Step 2: Use verification code to set new password
struct ConfirmPasswordResetRequest {
    1: required string email
    2: required string verification_code
    3: required string new_password
}

struct ConfirmPasswordResetResponse {
    1: required i32 code
    2: required string msg
    3: required EmptyData data
}

struct SpaceInfo {
    1: required i64 space_id (api.js_conv = "1"),
    2: required string name,
    3: required string description,
    4: required string space_type,   // personal / team
    5: required i64 owner_user_id (api.js_conv = "1"),
}

struct GetSpaceListRequest {
    1: optional string search_word                      // Search term
    5: optional i32 page                                // paging information
    6: optional i32 size                                // Paging size -- if page and size are not passed on, it is considered not paging
}

struct GetSpaceListResponse {
    1: required i32 code,
    2: required string msg,
    3: required list<SpaceInfo> data,
}

service PassportService {
    RegisterResponse Register(1: RegisterRequest request) (api.post = "/api/auth/register")

    LoginResponse Login(1: LoginRequest request) (api.post = "/api/auth/login")

    LogoutResponse Logout(1: LogoutRequest request) (api.post = "/api/auth/logout")

    GetAccountInfoResponse GetAccountInfo(1: GetAccountInfoRequest request) (api.get = "/api/account/info")

    GetSpaceListResponse GetSpaceList(1: GetSpaceListRequest request) (api.get = "/api/space/list")

    UpdateProfileResponse UpdateProfile(1: UpdateProfileRequest request) (api.put = "/api/account/info")

    UpdateAvatarResponse UpdateAvatar(1: UpdateAvatarRequest request) (api.post = "/api/account/info/avatar", api.serializer = "form")

    ChangePasswordResponse ChangePassword(1: ChangePasswordRequest request) (api.post = "/api/account/info/password")

    RequestPasswordResetResponse RequestPasswordReset(1: RequestPasswordResetRequest request) (api.post = "/api/auth/password_reset/request")

    ConfirmPasswordResetResponse ConfirmPasswordReset(1: ConfirmPasswordResetRequest request) (api.post = "/api/auth/password_reset/confirm")
}