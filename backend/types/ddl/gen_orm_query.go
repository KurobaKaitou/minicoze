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

package main

import (
	"fmt"
	"log"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"

	agentEntity "github.com/KurobaKaitou/minicoze/backend/domain/agent/single/entity"
	conversationEntity "github.com/KurobaKaitou/minicoze/backend/domain/conversation/entity"
	evalEntity "github.com/KurobaKaitou/minicoze/backend/domain/eval/entity"
	knowledgeEntity "github.com/KurobaKaitou/minicoze/backend/domain/knowledge/entity"
	modelEntity "github.com/KurobaKaitou/minicoze/backend/domain/modelmgr/entity"
	pluginEntity "github.com/KurobaKaitou/minicoze/backend/domain/plugin/entity"
	workflowEntity "github.com/KurobaKaitou/minicoze/backend/domain/workflow/entity"
	"github.com/joho/godotenv"
	"gorm.io/driver/postgres"
	"gorm.io/gen"
	"gorm.io/gorm"
	"gorm.io/gorm/schema"
)

var path2Table2Columns2Model = map[string]map[string]map[string]any{
	"domain/user/internal/dal/query": {
		"user":       {},
		"space":      {},
		"space_user": {},
	},
	"domain/modelmgr/internal/dal/query": {
		"model_instance": {
			"capability": &modelEntity.Capability{},
			"parameters": &[]modelEntity.Parameter{},
			"pricing":    &modelEntity.Pricing{},
		},
		"model_provider": {},
	},
	"domain/conversation/internal/dal/query": {
		"conversation": {},
		"run_record": {
			"usage":         &conversationEntity.Usage{},
			"model_pricing": &conversationEntity.ModelPricing{},
		},
		"trace_span": {},
		"message":    {},
	},
	"domain/agent/single/internal/dal/query": {
		"single_agent_draft": {
			"model_info":      &agentEntity.ModelInfo{},
			"onboarding_info": &agentEntity.OnboardingInfo{},
		},
		"single_agent_version": {
			"model_info":      &agentEntity.ModelInfo{},
			"onboarding_info": &agentEntity.OnboardingInfo{},
		},
		"single_agent_publish": {
			"connectors": &[]string{},
		},
	},
	"domain/plugin/internal/dal/query": {
		"plugin_draft": {
			"auth": &pluginEntity.PluginAuth{},
		},
		"plugin_tool": {
			"schema": &pluginEntity.ToolSchema{},
		},
	},
	"domain/knowledge/internal/dal/query": {
		"knowledge": {},
		"knowledge_document": {
			"parse_rule": &knowledgeEntity.DocumentParseRule{},
			"table_info": &[]knowledgeEntity.TableColumn{},
		},
		"knowledge_document_review": {},
		"knowledge_document_slice":  {},
	},
	"domain/prompt/internal/dal/query": {
		"prompt_resource": {},
	},
	"domain/eval/internal/dal/query": {
		"eval_dataset": {
			"knowledge_ids": &[]int64{},
			"retrieval":     &evalEntity.RetrievalConfig{},
		},
		"eval_case": {
			"expected": &evalEntity.Expectation{},
			"scorers":  &[]evalEntity.Scorer{},
			"labels":   &[]evalEntity.ChunkLabel{},
		},
		"eval_run": {
			"config": &evalEntity.RunConfig{},
		},
		"eval_result": {
			"retrieved": &[]evalEntity.RetrievalHit{},
		},
	},
	"domain/workflow/internal/dal/query": {
		"workflow_meta": {},
		"workflow_draft": {
			"schema_json": &workflowEntity.Canvas{},
		},
		"workflow_snapshot": {
			"schema_json": &workflowEntity.Canvas{},
		},
		"workflow_version": {
			"schema_json": &workflowEntity.Canvas{},
		},
		"workflow_reference": {},
		"workflow_execution": {
			"input":  &workflowEntity.JSONObject{},
			"output": &workflowEntity.JSONObject{},
		},
		"node_execution": {
			"input":  &workflowEntity.JSONObject{},
			"output": &workflowEntity.JSONObject{},
		},
	},
}

var fieldNullablePath = map[string]bool{}

func main() {
	_ = godotenv.Load(filepath.Join("..", "docker", ".env"))
	dsn := os.Getenv("POSTGRES_DSN")
	os.Setenv("LANG", "en_US.UTF-8")
	if dsn == "" {
		log.Fatal("POSTGRES_DSN is required")
	}
	gormDB, err := gorm.Open(postgres.Open(dsn), &gorm.Config{
		NamingStrategy: schema.NamingStrategy{
			SingularTable: true,
		},
	})
	if err != nil {
		log.Fatalf("gorm.Open failed, err=%v", err)
	}

	rootPath, err := findProjectRoot()
	if err != nil {
		log.Fatalf("failed to find project root: %v", err)
	}

	for path, mapping := range path2Table2Columns2Model {

		g := gen.NewGenerator(gen.Config{
			OutPath:       filepath.Join(rootPath, path),
			Mode:          gen.WithoutContext | gen.WithDefaultQuery | gen.WithQueryInterface,
			FieldNullable: fieldNullablePath[path],
		})

		parts := strings.Split(path, "/")
		modelPath := strings.Join(append(parts[:len(parts)-1], g.Config.ModelPkgPath), "/")

		g.UseDB(gormDB)
		g.WithOpts(gen.FieldType("deleted_at", "gorm.DeletedAt"))

		var resolveType func(typ reflect.Type, required bool) string
		resolveType = func(typ reflect.Type, required bool) string {
			switch typ.Kind() {
			case reflect.Ptr:
				return resolveType(typ.Elem(), false)
			case reflect.Slice:
				return "[]" + resolveType(typ.Elem(), required)
			default:
				prefix := "*"
				if required {
					prefix = ""
				}

				if strings.HasSuffix(typ.PkgPath(), modelPath) {
					return prefix + typ.Name()
				}

				return prefix + typ.String()
			}
		}

		genModify := func(col string, model any) func(f gen.Field) gen.Field {
			return func(f gen.Field) gen.Field {
				if f.ColumnName != col {
					return f
				}

				st := reflect.TypeOf(model)
				// f.Name = st.Name()
				f.Type = resolveType(st, true)
				f.GORMTag.Set("serializer", "json")
				return f
			}
		}

		timeModify := func(f gen.Field) gen.Field {
			if f.ColumnName == "updated_at" {
				// https://gorm.io/zh_CN/docs/models.html#%E5%88%9B%E5%BB%BA-x2F-%E6%9B%B4%E6%96%B0%E6%97%B6%E9%97%B4%E8%BF%BD%E8%B8%AA%EF%BC%88%E7%BA%B3%E7%A7%92%E3%80%81%E6%AF%AB%E7%A7%92%E3%80%81%E7%A7%92%E3%80%81Time%EF%BC%89
				f.GORMTag.Set("autoUpdateTime", "milli")
			}
			if f.ColumnName == "created_at" {
				f.GORMTag.Set("autoCreateTime", "milli")
			}
			return f
		}

		var models []any
		for table, col2Model := range mapping {
			opts := make([]gen.ModelOpt, 0, len(col2Model))
			for column, m := range col2Model {
				cp := m
				opts = append(opts, gen.FieldModify(genModify(column, cp)))
			}
			opts = append(opts, gen.FieldModify(timeModify))
			models = append(models, g.GenerateModel(table, opts...))
		}

		g.ApplyBasic(models...)

		g.Execute()
	}
}

func findProjectRoot() (string, error) {
	_, filename, _, ok := runtime.Caller(0)
	if !ok {
		return "", fmt.Errorf("failed to get current file path")
	}

	backendDir := filepath.Dir(filepath.Dir(filepath.Dir(filename))) // notice: the relative path of the script file is assumed here

	if _, err := os.Stat(filepath.Join(backendDir, "domain")); os.IsNotExist(err) {
		return "", fmt.Errorf("could not find 'domain' directory in backend path: %s", backendDir)
	}

	return backendDir, nil
}
