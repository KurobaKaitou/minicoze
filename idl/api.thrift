include "./passport/passport.thrift"
include "./model/model.thrift"
include "./conversation/conversation.thrift"
include "./chat/chat.thrift"
include "./agent/agent.thrift"
include "./plugin/plugin.thrift"
include "./knowledge/knowledge.thrift"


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