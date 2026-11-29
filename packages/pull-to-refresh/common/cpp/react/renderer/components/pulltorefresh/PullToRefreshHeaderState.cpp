#include "PullToRefreshHeaderState.h"

namespace facebook {
namespace react {

#ifdef ANDROID
folly::dynamic PullToRefreshHeaderState::getDynamic() const {
	folly::dynamic data = folly::dynamic::object();
	data["headerHeight"] = headerHeight;
	return data;
}
#endif

} // namespace react
} // namespace facebook
