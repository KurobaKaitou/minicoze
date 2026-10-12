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

package consts

import "time"

const (
	SessionDataKeyInCtx = "session_data_key_in_ctx"

	UseSSL      = "USE_SSL"
	SSLCertFile = "SSL_CERT_FILE"
	SSLKeyFile  = "SSL_KEY_FILE"
)

const (
	CtxLogIDKey = "log-id"

	MQTypeKey = "MINICOZE_MQ_TYPE"   // nsq
	MQServer  = "MINICOZE_MQ_SERVER" // 127.0.0.1:4150（后端直连 nsqd）

	MQTopicKnowledge        = "minicoze_knowledge"
	MQConsumeGroupKnowledge = "cg_knowledge"
)

const (
	SessionMaxAgeSecond    = 30 * 24 * 60 * 60
	DefaultSessionDuration = SessionMaxAgeSecond * time.Second
)
