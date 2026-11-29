#pragma once

#include <react/renderer/components/pulltorefresh/Props.h>

#ifdef ANDROID
#include <folly/dynamic.h>
#include <react/renderer/mapbuffer/MapBuffer.h>
#include <react/renderer/mapbuffer/MapBufferBuilder.h>
#endif

namespace facebook {
namespace react {

class JSI_EXPORT PullToRefreshHeaderState final {
public:
	using Shared = std::shared_ptr<const PullToRefreshHeaderState>;

	PullToRefreshHeaderState() = default;

#ifdef ANDROID
	PullToRefreshHeaderState(
		PullToRefreshHeaderState const &previousState,
		folly::dynamic data)
		: headerHeight(data.getDefault("headerHeight", previousState.headerHeight).asDouble()) {}
#endif

	double headerHeight{};

#ifdef ANDROID
	folly::dynamic getDynamic() const;
	MapBuffer getMapBuffer() const {
		return MapBufferBuilder::EMPTY();
	}
#endif
};

} // namespace react
} // namespace facebook
