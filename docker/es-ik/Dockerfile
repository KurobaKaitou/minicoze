# Elasticsearch 8.18.0 + IK 中文分词（自建镜像）
#
# 为什么要自建：docker hub 上没有现成的 analysis-ik 镜像
#   （`infinilabs/analysis-ik:8.18.0` 实测 denied，不存在）
# 为什么用 Infini 源：medcl 的 GitHub release 到 v8.18.0 已不再发布 zip（实测 404），
#   而 https://get.infini.cloud/elasticsearch/analysis-ik/8.18.0 实测 HTTP 200（4.6MB）
#
# ⚠️ 版本必须与 ES 严格对齐：ES 8.18.0 ↔ analysis-ik 8.18.0（见 PLAN §5 M4 卡点）
# 构建命令：docker compose build elasticsearch   （在 docker/ 目录）
ARG ES_VERSION=8.18.0
FROM docker.elastic.co/elasticsearch/elasticsearch:${ES_VERSION}

ARG IK_VERSION=8.18.0
# 构建阶段以 root 跑（官方镜像的 ENTRYPOINT 内部才 gosu 到 elasticsearch），
# 所以这里能写 /usr/share/elasticsearch/plugins
RUN bin/elasticsearch-plugin install --batch \
      https://get.infini.cloud/elasticsearch/analysis-ik/${IK_VERSION}
