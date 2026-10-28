/*
 * Copyright 2025 coze-dev Authors
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

package domain

import (
	"net"
	"net/url"
	"strings"

	"github.com/cloudwego/hertz/pkg/app"
)

const (
	HeaderKeyOfOrigin = "Origin"
	HeaderKeyOfHost   = "Host"
)

func GetOriginHost(c *app.RequestContext) string {
	if origin := c.Request.Header.Get(HeaderKeyOfOrigin); origin != "" && origin != "null" {
		if u, err := url.Parse(origin); err == nil && u.Hostname() != "" {
			return u.Hostname()
		}
	}
	host := c.Request.Header.Get(HeaderKeyOfHost)
	if host == "" {
		host = string(c.Request.URI().Host())
	}
	if host == "" {
		return ""
	}
	if host, _, err := net.SplitHostPort(host); err == nil {
		return host
	}
	return strings.TrimSuffix(host, ":")
}
