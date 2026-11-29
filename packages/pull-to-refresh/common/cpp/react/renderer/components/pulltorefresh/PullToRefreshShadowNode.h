#pragma once

#include <jsi/jsi.h>
#include <react/renderer/components/pulltorefresh/EventEmitters.h>
#include <react/renderer/components/pulltorefresh/Props.h>
#include <react/renderer/components/pulltorefresh/PullToRefreshState.h>
#include <react/renderer/components/view/ConcreteViewShadowNode.h>

namespace facebook {
namespace react {

JSI_EXPORT extern const char PullToRefreshComponentName[];

class JSI_EXPORT PullToRefreshShadowNode final
	: public ConcreteViewShadowNode<
		  PullToRefreshComponentName,
		  PullToRefreshProps,
		  ViewEventEmitter,
		  PullToRefreshState> {
	using ConcreteViewShadowNode::ConcreteViewShadowNode;

public:
	Point getContentOriginOffset(bool includeTransform) const override;
};

} // namespace react
} // namespace facebook
