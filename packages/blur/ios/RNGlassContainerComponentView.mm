#import "RNGlassContainerComponentView.h"
#import "RNBlurSupport.h"

#import <react/renderer/components/blur/ComponentDescriptors.h>
#import <react/renderer/components/blur/Props.h>

#include <cmath>

using namespace facebook::react;

@implementation RNGlassContainerComponentView {
	UIVisualEffectView *_containerEffectView;
	CGFloat _spacing;
	BOOL _hasAppliedEffect;
}

+ (void)load {
	[super load];
}

+ (ComponentDescriptorProvider)componentDescriptorProvider {
	return concreteComponentDescriptorProvider<SDCXGlassContainerViewComponentDescriptor>();
}

+ (BOOL)shouldBeRecycled {
	return YES;
}

- (instancetype)initWithFrame:(CGRect)frame {
	if (self = [super initWithFrame:frame]) {
		static const auto defaultProps = std::make_shared<const SDCXGlassContainerViewProps>();
		_props = defaultProps;
		_spacing = 0.0;
		_hasAppliedEffect = NO;

		_containerEffectView = [[UIVisualEffectView alloc] initWithEffect:nil];
		_containerEffectView.frame = self.bounds;
		_containerEffectView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
		[self addSubview:_containerEffectView];
	}
	return self;
}

- (void)mountChildComponentView:(UIView<RCTComponentViewProtocol> *)childComponentView
						  index:(NSInteger)index {
	[_containerEffectView.contentView insertSubview:childComponentView atIndex:index];
}

- (void)unmountChildComponentView:(UIView<RCTComponentViewProtocol> *)childComponentView
							index:(NSInteger)index {
	[childComponentView removeFromSuperview];
}

- (UIView *)hitTest:(CGPoint)point withEvent:(UIEvent *)event {
	switch (_props->pointerEvents) {
		case PointerEventsMode::Auto:
			return [self betterHitTest:point withEvent:event];
		case PointerEventsMode::None:
			return nil;
		case PointerEventsMode::BoxOnly:
			return [self pointInside:point withEvent:event] ? self : nil;
		case PointerEventsMode::BoxNone: {
			UIView *hit = [self betterHitTest:point withEvent:event];
			if (hit != nil && hit != _containerEffectView.contentView &&
				[hit isDescendantOfView:_containerEffectView.contentView]) {
				return hit;
			}
			return nil;
		}
	}
}

- (void)layoutSubviews {
	[super layoutSubviews];
	UIView *host = _containerEffectView.superview ?: self;
	_containerEffectView.frame = host.bounds;
}

- (void)clearAncestorLayerMasks {
	// Prevent RCTViewComponentView's CALayer.mask from disabling UIGlassContainerEffect.
	if (self.layer.mask != nil) {
		self.layer.mask = nil;
	}
	UIView *effectSuperview = _containerEffectView.superview;
	if (effectSuperview != nil && effectSuperview != self && effectSuperview.layer.mask != nil) {
		effectSuperview.layer.mask = nil;
	}
}

- (void)finalizeUpdates:(RNComponentViewUpdateMask)updateMask {
	[super finalizeUpdates:updateMask];
	[self clearAncestorLayerMasks];
}

- (void)traitCollectionDidChange:(UITraitCollection *)previousTraitCollection {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
	[super traitCollectionDidChange:previousTraitCollection];
#pragma clang diagnostic pop

	if ([self.traitCollection hasDifferentColorAppearanceComparedToTraitCollection:previousTraitCollection]) {
		[self clearAncestorLayerMasks];
	}
}

- (void)updateProps:(const Props::Shared &)props oldProps:(const Props::Shared &)oldProps {
	const auto &newViewProps = *std::static_pointer_cast<const SDCXGlassContainerViewProps>(props);
	CGFloat rawSpacing = std::isfinite(newViewProps.spacing) ? (CGFloat)newViewProps.spacing : 0.0;
	CGFloat nextSpacing = MAX(0.0, rawSpacing);
	BOOL spacingChanged = (std::fabs(nextSpacing - _spacing) > 1e-4);
	if (spacingChanged) {
		_spacing = nextSpacing;
	}

	[super updateProps:props oldProps:oldProps];

	if (!_hasAppliedEffect || spacingChanged) {
		[self applyContainerEffect];
	}
}

- (void)prepareForRecycle {
	_containerEffectView.effect = nil;
	_spacing = 0.0;
	_hasAppliedEffect = NO;
	[super prepareForRecycle];
	static const auto defaultProps = std::make_shared<const SDCXGlassContainerViewProps>();
	_props = defaultProps;
}

- (void)applyContainerEffect {
	_hasAppliedEffect = YES;
	if (!RNBlurIsLiquidGlassAvailable()) {
		_containerEffectView.effect = nil;
		return;
	}
#if defined(__IPHONE_26_0) && __IPHONE_OS_VERSION_MAX_ALLOWED >= __IPHONE_26_0
	if (@available(iOS 26.0, *)) {
		UIGlassContainerEffect *effect = [[UIGlassContainerEffect alloc] init];
		effect.spacing = _spacing;
		_containerEffectView.effect = effect;
	}
#endif
}

@end
