#pragma once

#include <react/renderer/components/pulltorefresh/PullToRefreshShadowNode.h>
#include <react/renderer/core/ConcreteComponentDescriptor.h>

namespace facebook {
namespace react {

class PullToRefreshComponentDescriptor final
	: public ConcreteComponentDescriptor<PullToRefreshShadowNode> {
	using ConcreteComponentDescriptor::ConcreteComponentDescriptor;
};

} // namespace react
} // namespace facebook
