include "./passport/passport.thrift"
include "./model/model.thrift"
include "./conversation/conversation.thrift"
include "./chat/chat.thrift"
include "./agent/agent.thrift"
include "./plugin/plugin.thrift"
include "./knowledge/knowledge.thrift"
include "./prompt/prompt.thrift"
include "./observability/observability.thrift"
include "./eval/eval.thrift"
include "./workflow/workflow.thrift"


namespace go minicoze

service PassportService extends passport.PassportService {
}
service ModelService extends model.ModelService {
}
service ConversationService extends conversation.ConversationService {
}
service ChatService extends chat.ChatService {

}

service AgentService extends agent.AgentService {
}

service PluginService extends plugin.PluginService {
}
service KnowledgeService extends knowledge.KnowledgeService {

}

service PromptService extends prompt.PromptService {
}

service ObservabilityService extends observability.ObservabilityService {
}

service WorkflowService extends workflow.WorkflowService {
}