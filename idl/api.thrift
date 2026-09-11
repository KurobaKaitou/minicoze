include "./passport/passport.thrift"
include "./model/model.thrift"
include "./conversation/conversation.thrift"

namespace go minicoze

service PassportService extends passport.PassportService {
}
service ModelService extends model.ModelService {
}
service ConversationService extends conversation.ConversationService {
}
