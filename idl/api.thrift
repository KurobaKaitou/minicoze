include "./passport/passport.thrift"
include "./model/model.thrift"

namespace go minicoze

service PassportService extends passport.PassportService {
}
service ModelService extends model.ModelService {
}
