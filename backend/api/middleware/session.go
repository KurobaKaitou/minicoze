package middleware

import (
	"context"

	"github.com/KurobaKaitou/minicoze/backend/api/internal/httputil"
	"github.com/KurobaKaitou/minicoze/backend/application/user"
	"github.com/KurobaKaitou/minicoze/backend/domain/user/entity"
	"github.com/KurobaKaitou/minicoze/backend/pkg/ctxcache"
	"github.com/KurobaKaitou/minicoze/backend/pkg/logs"
	"github.com/KurobaKaitou/minicoze/backend/types/consts"
	"github.com/cloudwego/hertz/pkg/app"
)

var noNeedSessionAuthCheckPath = map[string]bool{
	"/api/auth/register": true,
	"/api/auth/login":    true,
}

func SessionAuthMW() app.HandlerFunc {
	return func(c context.Context, ctx *app.RequestContext) {
		if noNeedSessionAuthCheckPath[string(ctx.GetRequest().URI().Path())] {
			ctx.Next(c)
			return
		}
		s := ctx.Cookie(entity.SessionKey)
		if len(s) == 0 {
			logs.Errorf("[SessionAuthMW] session id is nil")
			httputil.Unauthorized(ctx, "missing session_key in cookie")
			return
		}
		session, err := user.ApplicationSVC.ValidateSession(c, string(s))
		if err != nil {
			logs.Errorf("[SessionAuthMW] session id is invalid: %v", err)
			httputil.InternalError(c, ctx, err)
			return
		}
		if session != nil {
			ctxcache.Store(c, consts.SessionDataKeyInCtx, session)
		}
		ctx.Next(c)
	}
}
