#include "PullToRefreshState.h"

namespace facebook {
namespace react {

#ifdef ANDROID
folly::dynamic PullToRefreshState::getDynamic() const {
	folly::dynamic data = folly::dynamic::object();
	data["spinnerY"] = spinnerY;
	return data;
}
#endif

} // namespace react
} // namespace facebook
