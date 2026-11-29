#pragma once

#include <react/renderer/components/pulltorefresh/Props.h>

#ifdef ANDROID
#include <folly/dynamic.h>
#include <react/renderer/mapbuffer/MapBuffer.h>
#include <react/renderer/mapbuffer/MapBufferBuilder.h>
#endif

namespace facebook {
namespace react {

class JSI_EXPORT PullToRefreshState final {
public:
	using Shared = std::shared_ptr<const PullToRefreshState>;

	PullToRefreshState() = default;

#ifdef ANDROID
	PullToRefreshState(
		PullToRefreshState const &previousState,
		folly::dynamic data)
		: spinnerY(data.getDefault("spinnerY", previousState.spinnerY).asDouble()) {}
#endif

	double spinnerY{};

#ifdef ANDROID
	folly::dynamic getDynamic() const;
	MapBuffer getMapBuffer() const {
		return MapBufferBuilder::EMPTY();
	}
#endif
};

} // namespace react
} // namespace facebook
