#include "PullToRefreshShadowNode.h"

namespace facebook {
namespace react {

extern const char PullToRefreshComponentName[] = "PullToRefresh";

Point PullToRefreshShadowNode::getContentOriginOffset(bool /*includeTransform*/) const {
	auto stateData = getStateData();
	return {
		.x = 0,
		.y = static_cast<Float>(stateData.spinnerY),
	};
}

} // namespace react
} // namespace facebook
