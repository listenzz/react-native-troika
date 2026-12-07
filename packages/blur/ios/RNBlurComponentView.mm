#import "RNBlurComponentView.h"
#import "RNBlurSupport.h"

#import <QuartzCore/QuartzCore.h>
#import <React/RCTConversions.h>

#import <react/renderer/components/blur/ComponentDescriptors.h>
#import <react/renderer/components/blur/Props.h>
#import <react/renderer/components/blur/RCTComponentViewHelpers.h>

#include <cmath>

using namespace facebook::react;

static UIBlurEffectStyle RNBlurStyleFromString(const std::string &blurType) {
	if (blurType == "systemUltraThinMaterial") {
		return UIBlurEffectStyleSystemUltraThinMaterial;
	}
	if (blurType == "systemThinMaterial") {
		return UIBlurEffectStyleSystemThinMaterial;
	}
	if (blurType == "systemMaterial") {
		return UIBlurEffectStyleSystemMaterial;
	}
	if (blurType == "systemThickMaterial") {
		return UIBlurEffectStyleSystemThickMaterial;
	}
	if (blurType == "systemChromeMaterial") {
		return UIBlurEffectStyleSystemChromeMaterial;
	}
	if (blurType == "regular") {
		return UIBlurEffectStyleRegular;
	}
	if (blurType == "prominent") {
		return UIBlurEffectStyleProminent;
	}
	if (blurType == "light") {
		return UIBlurEffectStyleLight;
	}
	if (blurType == "extraLight") {
		return UIBlurEffectStyleExtraLight;
	}
	if (blurType == "dark") {
		return UIBlurEffectStyleDark;
	}
	if (blurType == "ultraThinLight") {
		return UIBlurEffectStyleSystemUltraThinMaterialLight;
	}
	if (blurType == "thinLight") {
		return UIBlurEffectStyleSystemThinMaterialLight;
	}
	if (blurType == "materialLight") {
		return UIBlurEffectStyleSystemMaterialLight;
	}
	if (blurType == "thickLight") {
		return UIBlurEffectStyleSystemThickMaterialLight;
	}
	if (blurType == "chromeLight") {
		return UIBlurEffectStyleSystemChromeMaterialLight;
	}
	if (blurType == "ultraThinDark") {
		return UIBlurEffectStyleSystemUltraThinMaterialDark;
	}
	if (blurType == "thinDark") {
		return UIBlurEffectStyleSystemThinMaterialDark;
	}
	if (blurType == "materialDark") {
		return UIBlurEffectStyleSystemMaterialDark;
	}
	if (blurType == "thickDark") {
		return UIBlurEffectStyleSystemThickMaterialDark;
	}
	if (blurType == "chromeDark") {
		return UIBlurEffectStyleSystemChromeMaterialDark;
	}
	return UIBlurEffectStyleSystemMaterial;
}

static UIColor *RNBlurDefaultReducedTransparencyColor(const std::string &blurType) {
	if (blurType == "light" || blurType == "extraLight" ||
		blurType == "ultraThinLight" || blurType == "thinLight" ||
		blurType == "materialLight" || blurType == "thickLight" ||
		blurType == "chromeLight") {
		return [UIColor colorWithRed:0.96 green:0.96 blue:0.97 alpha:0.96];
	}
	if (blurType == "dark" ||
		blurType == "ultraThinDark" || blurType == "thinDark" ||
		blurType == "materialDark" || blurType == "thickDark" ||
		blurType == "chromeDark") {
		return [UIColor colorWithRed:0.12 green:0.12 blue:0.13 alpha:0.96];
	}
	return [UIColor secondarySystemBackgroundColor];
}

static UIColor *RNBlurCompositeColorOver(UIColor *foreground, UIColor *background) {
	return [UIColor colorWithDynamicProvider:^UIColor *(UITraitCollection *traits) {
		UIColor *fg = [foreground resolvedColorWithTraitCollection:traits];
		UIColor *bg = [background resolvedColorWithTraitCollection:traits];

		CGFloat fr = 0, fgComp = 0, fb = 0, fa = 0;
		CGFloat br = 0, bgComp = 0, bb = 0, ba = 0;
		if (![fg getRed:&fr green:&fgComp blue:&fb alpha:&fa]) {
			return fg;
		}
		if (![bg getRed:&br green:&bgComp blue:&bb alpha:&ba]) {
			return bg;
		}

		CGFloat outA = fa + ba * (1.0 - fa);
		if (outA <= 1e-6) {
			return UIColor.clearColor;
		}
		CGFloat outR = (fr * fa + br * ba * (1.0 - fa)) / outA;
		CGFloat outG = (fgComp * fa + bgComp * ba * (1.0 - fa)) / outA;
		CGFloat outB = (fb * fa + bb * ba * (1.0 - fa)) / outA;
		return [UIColor colorWithRed:outR green:outG blue:outB alpha:outA];
	}];
}

static CGPathRef RNBlurCreateRoundedRectPath(
	CGRect rect,
	CGFloat tl,
	CGFloat tr,
	CGFloat br,
	CGFloat bl
) {
	CGFloat minX = CGRectGetMinX(rect);
	CGFloat minY = CGRectGetMinY(rect);
	CGFloat maxX = CGRectGetMaxX(rect);
	CGFloat maxY = CGRectGetMaxY(rect);

	CGMutablePathRef path = CGPathCreateMutable();
	CGPathMoveToPoint(path, NULL, minX + tl, minY);
	CGPathAddLineToPoint(path, NULL, maxX - tr, minY);
	if (tr > 0) {
		CGPathAddArcToPoint(path, NULL, maxX, minY, maxX, minY + tr, tr);
	}
	CGPathAddLineToPoint(path, NULL, maxX, maxY - br);
	if (br > 0) {
		CGPathAddArcToPoint(path, NULL, maxX, maxY, maxX - br, maxY, br);
	}
	CGPathAddLineToPoint(path, NULL, minX + bl, maxY);
	if (bl > 0) {
		CGPathAddArcToPoint(path, NULL, minX, maxY, minX, maxY - bl, bl);
	}
	CGPathAddLineToPoint(path, NULL, minX, minY + tl);
	if (tl > 0) {
		CGPathAddArcToPoint(path, NULL, minX, minY, minX + tl, minY, tl);
	}
	CGPathCloseSubpath(path);
	return path;
}

@interface RNBlurComponentView () <RCTSDCXBlurViewViewProtocol>
@end

@implementation RNBlurComponentView {
	UIVisualEffectView *_effectView;
	UIView *_tintOverlayView;
	UIView *_reactChildrenContainer;
	UIViewPropertyAnimator *_animator;
	UIView *_legacyMaskView;
	CGRect _lastEffectFrame;

	// Props state
	SDCXBlurViewEffect _effect;
	std::string _blurType;
	CGFloat _intensity;
	UIColor *_overlayColor;
	UIColor *_reducedTransparencyFallbackColor;
	BOOL _enabled;
	SDCXBlurViewGlassStyle _glassStyle;
	BOOL _interactive;
	UIColor *_tintColor;

	// Applied state tracking
	BOOL _hasAppliedEffect;
	BOOL _usingAnimator;
	BOOL _appliedGlass;
	UIBlurEffectStyle _appliedBlurStyle;
}

+ (void)load {
	[super load];
}

+ (ComponentDescriptorProvider)componentDescriptorProvider {
	return concreteComponentDescriptorProvider<SDCXBlurViewComponentDescriptor>();
}

+ (BOOL)shouldBeRecycled {
	return YES;
}

- (instancetype)initWithFrame:(CGRect)frame {
	if (self = [super initWithFrame:frame]) {
		static const auto defaultProps = std::make_shared<const SDCXBlurViewProps>();
		_props = defaultProps;

		[self resetInternalPropsToDefaults];

		_effectView = [[UIVisualEffectView alloc] initWithEffect:nil];
		_effectView.frame = self.bounds;
		_effectView.autoresizingMask = UIViewAutoresizingNone;
		[self addSubview:_effectView];

		_tintOverlayView = [[UIView alloc] initWithFrame:_effectView.contentView.bounds];
		_tintOverlayView.userInteractionEnabled = NO;
		_tintOverlayView.backgroundColor = nil;
		_tintOverlayView.autoresizingMask = UIViewAutoresizingNone;
		[_effectView.contentView addSubview:_tintOverlayView];

		_reactChildrenContainer = [[UIView alloc] initWithFrame:_effectView.contentView.bounds];
		_reactChildrenContainer.backgroundColor = UIColor.clearColor;
		_reactChildrenContainer.autoresizingMask = UIViewAutoresizingNone;
		[_effectView.contentView addSubview:_reactChildrenContainer];

		NSNotificationCenter *nc = [NSNotificationCenter defaultCenter];
		[nc addObserver:self
			   selector:@selector(handleAppWillEnterForeground:)
				   name:UIApplicationWillEnterForegroundNotification
				 object:nil];
		[nc addObserver:self
			   selector:@selector(handleAppDidBecomeActive:)
				   name:UIApplicationDidBecomeActiveNotification
				 object:nil];
		[nc addObserver:self
			   selector:@selector(handleReduceTransparencyChanged:)
				   name:UIAccessibilityReduceTransparencyStatusDidChangeNotification
				 object:nil];
	}
	return self;
}

- (void)dealloc {
	[[NSNotificationCenter defaultCenter] removeObserver:self];
	[self teardownAnimator];
}

- (void)resetInternalPropsToDefaults {
	_effect = SDCXBlurViewEffect::Blur;
	_blurType = "systemMaterial";
	_intensity = 100.0;
	_overlayColor = nil;
	_reducedTransparencyFallbackColor = nil;
	_enabled = YES;
	_glassStyle = SDCXBlurViewGlassStyle::Regular;
	_interactive = NO;
	_tintColor = nil;
	_hasAppliedEffect = NO;
	_usingAnimator = NO;
	_appliedGlass = NO;
	_appliedBlurStyle = UIBlurEffectStyleSystemMaterial;
	_lastEffectFrame = CGRectZero;
}

- (BOOL)isNativeGlassMode {
	return _effect == SDCXBlurViewEffect::Glass && RNBlurIsLiquidGlassAvailable();
}

- (BOOL)isEffectVisuallyInactive {
	return !_enabled || (![self isNativeGlassMode] && _intensity <= 0.5);
}

- (BOOL)needsPartialIntensityAnimator {
	return _enabled &&
		!UIAccessibilityIsReduceTransparencyEnabled() &&
		![self isNativeGlassMode] &&
		_intensity > 0.5 &&
		_intensity < 99.5;
}

#pragma mark - Fabric Child Mounting & Hit Testing

- (void)mountChildComponentView:(UIView<RCTComponentViewProtocol> *)childComponentView
						  index:(NSInteger)index {
	[_reactChildrenContainer insertSubview:childComponentView atIndex:index];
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
			if (hit != nil && hit != _reactChildrenContainer &&
				[hit isDescendantOfView:_reactChildrenContainer]) {
				return hit;
			}
			return nil;
		}
	}
}

#pragma mark - Fabric Lifecycle & Props

- (void)prepareForRecycle {
	[self teardownAnimator];
	_effectView.effect = nil;
	_effectView.maskView = nil;
	_legacyMaskView = nil;
	_effectView.clipsToBounds = NO;
	_effectView.layer.cornerRadius = 0;
	_effectView.layer.maskedCorners =
		kCALayerMinXMinYCorner | kCALayerMaxXMinYCorner | kCALayerMinXMaxYCorner | kCALayerMaxXMaxYCorner;
#if defined(__IPHONE_26_0) && __IPHONE_OS_VERSION_MAX_ALLOWED >= __IPHONE_26_0
	if (@available(iOS 26.0, *)) {
		UICornerConfiguration *zeroConfig = [UICornerConfiguration
			configurationWithUniformRadius:[UICornerRadius fixedRadius:0]];
		_effectView.cornerConfiguration = zeroConfig;
		_reactChildrenContainer.cornerConfiguration = zeroConfig;
	}
#endif
	_tintOverlayView.backgroundColor = nil;
	_tintOverlayView.alpha = 1.0;
	_reactChildrenContainer.clipsToBounds = NO;

	[super prepareForRecycle];

	static const auto defaultProps = std::make_shared<const SDCXBlurViewProps>();
	_props = defaultProps;
	[self resetInternalPropsToDefaults];
}

- (void)updateProps:(const Props::Shared &)props oldProps:(const Props::Shared &)oldProps {
	const auto &oldViewProps = *std::static_pointer_cast<const SDCXBlurViewProps>(_props);
	const auto &newViewProps = *std::static_pointer_cast<const SDCXBlurViewProps>(props);

	BOOL effectNeedsRebuild = NO;
	BOOL intensityOnlyChanged = NO;
	BOOL overlayChanged = NO;

	if (oldViewProps.effect != newViewProps.effect) {
		_effect = newViewProps.effect;
		effectNeedsRebuild = YES;
	}

	std::string nextBlurType = newViewProps.blurType.empty() ? "systemMaterial" : newViewProps.blurType;
	if (nextBlurType != _blurType) {
		_blurType = nextBlurType;
		effectNeedsRebuild = YES;
	}

	CGFloat rawIntensity = std::isfinite(newViewProps.intensity) ? (CGFloat)newViewProps.intensity : 100.0;
	CGFloat nextIntensity = MAX(0.0, MIN(100.0, rawIntensity));
	if (std::fabs(nextIntensity - _intensity) > 1e-4) {
		_intensity = nextIntensity;
		intensityOnlyChanged = YES;
	}

	if (oldViewProps.overlayColor != newViewProps.overlayColor) {
		_overlayColor = RCTUIColorFromSharedColor(newViewProps.overlayColor);
		overlayChanged = YES;
	}

	if (oldViewProps.reducedTransparencyFallbackColor != newViewProps.reducedTransparencyFallbackColor) {
		_reducedTransparencyFallbackColor =
			RCTUIColorFromSharedColor(newViewProps.reducedTransparencyFallbackColor);
		overlayChanged = YES;
	}

	if (oldViewProps.enabled != newViewProps.enabled) {
		_enabled = newViewProps.enabled;
		effectNeedsRebuild = YES;
	}

	if (oldViewProps.glassStyle != newViewProps.glassStyle) {
		_glassStyle = newViewProps.glassStyle;
		effectNeedsRebuild = YES;
	}

	if (oldViewProps.interactive != newViewProps.interactive) {
		_interactive = newViewProps.interactive;
		effectNeedsRebuild = YES;
	}

	if (oldViewProps.tintColor != newViewProps.tintColor) {
		_tintColor = RCTUIColorFromSharedColor(newViewProps.tintColor);
		effectNeedsRebuild = YES;
	}

	[super updateProps:props oldProps:oldProps];

	if (!_hasAppliedEffect || effectNeedsRebuild) {
		[self applyEffectForceRebuild:YES];
	} else if (intensityOnlyChanged) {
		[self applyEffectForceRebuild:NO];
	} else if (overlayChanged) {
		[self updateOverlayAppearance];
	}
}

- (void)finalizeUpdates:(RNComponentViewUpdateMask)updateMask {
	[super finalizeUpdates:updateMask];
	[self layoutEffectHierarchy];
	[self syncCornerConfigurationAndClipping];
}

- (void)layoutSubviews {
	[super layoutSubviews];
	[self layoutEffectHierarchy];

	if (!CGRectEqualToRect(_lastEffectFrame, _effectView.frame)) {
		[self syncCornerConfigurationAndClipping];
	}
}

- (void)didMoveToWindow {
	[super didMoveToWindow];
	if (self.window == nil) {
		if (_usingAnimator) {
			[self teardownAnimator];
			_effectView.effect = nil;
		}
		return;
	}

	if (_hasAppliedEffect && [self needsPartialIntensityAnimator] &&
		(!_usingAnimator || _animator == nil || _animator.state != UIViewAnimatingStateActive)) {
		[self applyEffectForceRebuild:YES];
	}
}

- (void)traitCollectionDidChange:(UITraitCollection *)previousTraitCollection {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
	// Must run after RCTViewComponentView's traitCollectionDidChange: -> invalidateLayer,
	// which can recreate CALayer.mask on appearance switches and disable UIVisualEffectView.
	[super traitCollectionDidChange:previousTraitCollection];
#pragma clang diagnostic pop

	if (![self.traitCollection hasDifferentColorAppearanceComparedToTraitCollection:previousTraitCollection]) {
		return;
	}
	if (_usingAnimator) {
		[self applyEffectForceRebuild:YES];
	} else {
		[self syncCornerConfigurationAndClipping];
	}
}

#pragma mark - Commands

- (void)handleCommand:(const NSString *)commandName args:(const NSArray *)args {
	RCTSDCXBlurViewHandleCommand(self, commandName, args);
}

- (void)update {
	[self applyEffectForceRebuild:YES];
}

#pragma mark - Notifications

- (void)handleAppWillEnterForeground:(NSNotification *)notification {
	if (self.window != nil && [self needsPartialIntensityAnimator]) {
		[self applyEffectForceRebuild:YES];
	}
}

- (void)handleAppDidBecomeActive:(NSNotification *)notification {
	if (self.window != nil && [self needsPartialIntensityAnimator] &&
		(!_usingAnimator || _animator == nil || _animator.state != UIViewAnimatingStateActive)) {
		[self applyEffectForceRebuild:YES];
	}
}

- (void)handleReduceTransparencyChanged:(NSNotification *)notification {
	[self applyEffectForceRebuild:YES];
}

#pragma mark - Effect Application

- (void)teardownAnimator {
	if (_animator != nil) {
		if (_animator.state == UIViewAnimatingStateActive) {
			[_animator stopAnimation:YES];
		} else if (_animator.state == UIViewAnimatingStateStopped) {
			[_animator finishAnimationAtPosition:UIViewAnimatingPositionCurrent];
		}
		_animator = nil;
	}
	_usingAnimator = NO;
}

- (void)applyEffectForceRebuild:(BOOL)forceRebuild {
	_hasAppliedEffect = YES;
	BOOL reduceTransparency = UIAccessibilityIsReduceTransparencyEnabled();

	// Disabled state or zero-intensity blur: transparent pass-through container
	if ([self isEffectVisuallyInactive]) {
		[self teardownAnimator];
		_effectView.effect = nil;
		_appliedGlass = NO;
		[self updateOverlayAppearance];
		[self syncCornerConfigurationAndClipping];
		return;
	}

	// Reduce Transparency accessibility fallback
	if (reduceTransparency) {
		[self teardownAnimator];
		_effectView.effect = nil;
		_appliedGlass = NO;
		[self updateOverlayAppearance];
		[self syncCornerConfigurationAndClipping];
		return;
	}

	// Native iOS 26+ Liquid Glass path
	if ([self isNativeGlassMode]) {
#if defined(__IPHONE_26_0) && __IPHONE_OS_VERSION_MAX_ALLOWED >= __IPHONE_26_0
		if (@available(iOS 26.0, *)) {
			if (!forceRebuild && _appliedGlass) {
				return;
			}
			[self teardownAnimator];
			UIGlassEffectStyle style = (_glassStyle == SDCXBlurViewGlassStyle::Clear)
				? UIGlassEffectStyleClear
				: UIGlassEffectStyleRegular;
			UIGlassEffect *glassEffect = [UIGlassEffect effectWithStyle:style];
			glassEffect.interactive = _interactive;
			glassEffect.tintColor = _tintColor;
			_effectView.effect = glassEffect;
			_appliedGlass = YES;
			[self updateOverlayAppearance];
			[self syncCornerConfigurationAndClipping];
			return;
		}
#endif
	}

	_appliedGlass = NO;

	UIBlurEffectStyle targetStyle = RNBlurStyleFromString(_blurType);

	// Full intensity fast path: direct UIBlurEffect with zero animator overhead
	if (_intensity >= 99.5) {
		[self teardownAnimator];
		_effectView.effect = [UIBlurEffect effectWithStyle:targetStyle];
		_appliedBlurStyle = targetStyle;
		[self updateOverlayAppearance];
		[self syncCornerConfigurationAndClipping];
		return;
	}

	// Partial intensity path (0 < intensity < 100): smooth paused UIViewPropertyAnimator
	CGFloat fraction = MAX(0.0, MIN(1.0, _intensity / 100.0));
	if (self.window == nil) {
		// Defer paused animator creation until attached to a window to avoid off-window CA drops.
		[self teardownAnimator];
		_effectView.effect = nil;
		_appliedBlurStyle = targetStyle;
		[self updateOverlayAppearance];
		[self syncCornerConfigurationAndClipping];
		return;
	}

	if (!forceRebuild && _usingAnimator && _animator != nil &&
		_appliedBlurStyle == targetStyle && _animator.state == UIViewAnimatingStateActive) {
		_animator.fractionComplete = fraction;
		[self updateOverlayAppearance];
		return;
	}

	[self teardownAnimator];
	_effectView.effect = nil;
	_appliedBlurStyle = targetStyle;

	UIBlurEffect *blurEffect = [UIBlurEffect effectWithStyle:targetStyle];
	__weak RNBlurComponentView *weakSelf = self;
	UIViewPropertyAnimator *animator = [[UIViewPropertyAnimator alloc]
		initWithDuration:1.0
				   curve:UIViewAnimationCurveLinear
			  animations:^{
				  __strong RNBlurComponentView *strongSelf = weakSelf;
				  if (strongSelf != nil) {
					  strongSelf->_effectView.effect = blurEffect;
				  }
			  }];
	animator.pausesOnCompletion = YES;
	[animator pauseAnimation];
	animator.fractionComplete = fraction;

	_animator = animator;
	_usingAnimator = YES;

	[self updateOverlayAppearance];
	[self syncCornerConfigurationAndClipping];
}

- (void)updateOverlayAppearance {
	if ([self isEffectVisuallyInactive]) {
		_tintOverlayView.backgroundColor = nil;
		_tintOverlayView.alpha = 1.0;
		return;
	}

	if (UIAccessibilityIsReduceTransparencyEnabled()) {
		if (_reducedTransparencyFallbackColor != nil) {
			_tintOverlayView.backgroundColor = _reducedTransparencyFallbackColor;
		} else {
			UIColor *base = RNBlurDefaultReducedTransparencyColor(_blurType);
			UIColor *tint = _overlayColor ?: (_effect == SDCXBlurViewEffect::Glass ? _tintColor : nil);
			_tintOverlayView.backgroundColor = (tint != nil) ? RNBlurCompositeColorOver(tint, base) : base;
		}
		_tintOverlayView.alpha = 1.0;
		return;
	}

	if (_appliedGlass) {
		// UIGlassEffect renders tintColor natively; keep overlay clear to avoid double tinting.
		_tintOverlayView.backgroundColor = nil;
		_tintOverlayView.alpha = 1.0;
		return;
	}

	_tintOverlayView.backgroundColor = _overlayColor;
	_tintOverlayView.alpha = MAX(0.0, MIN(1.0, _intensity / 100.0));
}

#pragma mark - Layout, Corner Configuration & Mask Isolation

- (void)layoutEffectHierarchy {
	UIView *host = _effectView.superview ?: self;
	CGRect hostBounds = host.bounds;

	const auto borderMetrics = _props->resolveBorderMetrics(_layoutMetrics);
	CGFloat bLeft = MAX(0.0, (CGFloat)borderMetrics.borderWidths.left);
	CGFloat bTop = MAX(0.0, (CGFloat)borderMetrics.borderWidths.top);
	CGFloat bRight = MAX(0.0, (CGFloat)borderMetrics.borderWidths.right);
	CGFloat bBottom = MAX(0.0, (CGFloat)borderMetrics.borderWidths.bottom);

	CGFloat effectWidth = MAX(0.0, hostBounds.size.width - bLeft - bRight);
	CGFloat effectHeight = MAX(0.0, hostBounds.size.height - bTop - bBottom);
	CGRect effectFrame = CGRectMake(bLeft, bTop, effectWidth, effectHeight);

	_effectView.frame = effectFrame;
	_tintOverlayView.frame = _effectView.contentView.bounds;
	// Keep React children aligned to self.bounds (border-box origin) even when _effectView is inset by borderWidths.
	_reactChildrenContainer.frame = CGRectMake(
		-effectFrame.origin.x,
		-effectFrame.origin.y,
		hostBounds.size.width,
		hostBounds.size.height
	);
}

- (void)syncCornerConfigurationAndClipping {
	CGRect effectBounds = _effectView.bounds;
	_lastEffectFrame = _effectView.frame;

	// Never let RCTViewComponentView apply CALayer.mask to an ancestor of UIVisualEffectView,
	// because UIKit silently disables visual effects when a superview carries a layer mask.
	if (self.layer.mask != nil) {
		self.layer.mask = nil;
	}
	UIView *effectSuperview = _effectView.superview;
	if (effectSuperview != nil && effectSuperview != self && effectSuperview.layer.mask != nil) {
		effectSuperview.layer.mask = nil;
	}

	const auto borderMetrics = _props->resolveBorderMetrics(_layoutMetrics);
	CGFloat bLeft = MAX(0.0, (CGFloat)borderMetrics.borderWidths.left);
	CGFloat bTop = MAX(0.0, (CGFloat)borderMetrics.borderWidths.top);
	CGFloat bRight = MAX(0.0, (CGFloat)borderMetrics.borderWidths.right);
	CGFloat bBottom = MAX(0.0, (CGFloat)borderMetrics.borderWidths.bottom);

	CGFloat outerMaxRadius = (self.bounds.size.width > 0 && self.bounds.size.height > 0)
		? MIN(self.bounds.size.width, self.bounds.size.height) * 0.5
		: CGFLOAT_MAX;
	CGFloat outerTL = MIN(outerMaxRadius, MAX(0.0, (CGFloat)borderMetrics.borderRadii.topLeft.horizontal));
	CGFloat outerTR = MIN(outerMaxRadius, MAX(0.0, (CGFloat)borderMetrics.borderRadii.topRight.horizontal));
	CGFloat outerBL = MIN(outerMaxRadius, MAX(0.0, (CGFloat)borderMetrics.borderRadii.bottomLeft.horizontal));
	CGFloat outerBR = MIN(outerMaxRadius, MAX(0.0, (CGFloat)borderMetrics.borderRadii.bottomRight.horizontal));

	CGFloat innerMaxRadius = (effectBounds.size.width > 0 && effectBounds.size.height > 0)
		? MIN(effectBounds.size.width, effectBounds.size.height) * 0.5
		: CGFLOAT_MAX;
	CGFloat tl = MIN(innerMaxRadius, MAX(0.0, outerTL - MAX(bLeft, bTop)));
	CGFloat tr = MIN(innerMaxRadius, MAX(0.0, outerTR - MAX(bRight, bTop)));
	CGFloat bl = MIN(innerMaxRadius, MAX(0.0, outerBL - MAX(bLeft, bBottom)));
	CGFloat br = MIN(innerMaxRadius, MAX(0.0, outerBR - MAX(bRight, bBottom)));
	BOOL hasAnyRadius = (tl > 0.01 || tr > 0.01 || bl > 0.01 || br > 0.01);
	BOOL clipsChildren = _props->getClipsContentToBounds();

#if defined(__IPHONE_26_0) && __IPHONE_OS_VERSION_MAX_ALLOWED >= __IPHONE_26_0
	if (@available(iOS 26.0, *)) {
		_effectView.maskView = nil;
		_legacyMaskView = nil;

		auto makeCornerConfig = [](CGFloat cTL, CGFloat cTR, CGFloat cBL, CGFloat cBR, CGRect rect, CGFloat maxR) {
			BOOL allEqual = (std::fabs(cTL - cTR) < 0.1 && std::fabs(cTL - cBL) < 0.1 && std::fabs(cTL - cBR) < 0.1);
			if (allEqual) {
				if (rect.size.width > 0 && rect.size.height > 0 && cTL >= maxR - 0.5 && maxR > 0.5) {
					return [UICornerConfiguration capsuleConfiguration];
				}
				return [UICornerConfiguration configurationWithUniformRadius:[UICornerRadius fixedRadius:cTL]];
			}
			return [UICornerConfiguration
				configurationWithTopLeftRadius:[UICornerRadius fixedRadius:cTL]
								topRightRadius:[UICornerRadius fixedRadius:cTR]
							  bottomLeftRadius:[UICornerRadius fixedRadius:cBL]
							 bottomRightRadius:[UICornerRadius fixedRadius:cBR]];
		};

		_effectView.cornerConfiguration = makeCornerConfig(tl, tr, bl, br, effectBounds, innerMaxRadius);
		// Liquid Glass renders specular refraction around its outer edges; avoid hard-clipping it
		_effectView.clipsToBounds = (!_appliedGlass && hasAnyRadius);
		if (_appliedGlass) {
			self.clipsToBounds = NO;
			if (effectSuperview != nil && effectSuperview != self) {
				effectSuperview.clipsToBounds = NO;
			}
		}
		_reactChildrenContainer.cornerConfiguration = makeCornerConfig(
			outerTL, outerTR, outerBL, outerBR, self.bounds, outerMaxRadius
		);
		_reactChildrenContainer.clipsToBounds = clipsChildren;
		return;
	}
#endif

	// iOS < 26 path: prefer hardware maskedCorners (zero layer.mask) whenever non-zero radii match
	CALayerCornerCurve cornerCurve = (borderMetrics.borderCurves.topLeft == BorderCurve::Continuous)
		? kCACornerCurveContinuous
		: kCACornerCurveCircular;

	CGFloat sharedRadius = 0.0;
	BOOL heterogeneous = NO;
	CACornerMask cornerMask = 0;

	auto checkCorner = [&](CGFloat r, CACornerMask bit) {
		if (r <= 0.01) {
			return;
		}
		cornerMask |= bit;
		if (sharedRadius <= 0.01) {
			sharedRadius = r;
		} else if (std::fabs(r - sharedRadius) > 0.25) {
			heterogeneous = YES;
		}
	};

	checkCorner(tl, kCALayerMinXMinYCorner);
	checkCorner(tr, kCALayerMaxXMinYCorner);
	checkCorner(bl, kCALayerMinXMaxYCorner);
	checkCorner(br, kCALayerMaxXMaxYCorner);

	if (!heterogeneous) {
		_effectView.maskView = nil;
		_legacyMaskView = nil;
		_effectView.layer.cornerRadius = sharedRadius;
		_effectView.layer.maskedCorners = cornerMask != 0
			? cornerMask
			: (kCALayerMinXMinYCorner | kCALayerMaxXMinYCorner | kCALayerMinXMaxYCorner | kCALayerMaxXMaxYCorner);
		_effectView.layer.cornerCurve = cornerCurve;
		_effectView.clipsToBounds = (sharedRadius > 0.01);
	} else if (effectBounds.size.width > 0 && effectBounds.size.height > 0) {
		_effectView.layer.cornerRadius = 0;
		_effectView.clipsToBounds = YES;
		UIView *maskView = [[UIView alloc] initWithFrame:effectBounds];
		maskView.backgroundColor = UIColor.clearColor;
		CAShapeLayer *shape = [CAShapeLayer layer];
		shape.frame = effectBounds;
		CGPathRef path = RNBlurCreateRoundedRectPath(effectBounds, tl, tr, br, bl);
		shape.path = path;
		CGPathRelease(path);
		shape.fillColor = UIColor.blackColor.CGColor;
		[maskView.layer addSublayer:shape];
		_legacyMaskView = maskView;
		_effectView.maskView = maskView;
	} else {
		_effectView.maskView = nil;
		_legacyMaskView = nil;
		_effectView.layer.cornerRadius = 0;
		_effectView.clipsToBounds = NO;
	}

	_reactChildrenContainer.clipsToBounds = clipsChildren;
}

@end
