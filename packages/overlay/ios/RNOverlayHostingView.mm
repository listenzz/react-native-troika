#import "RNOverlayHostingView.h"

#import <React/RCTSurfaceView.h>

@implementation RNOverlayHostingView

- (instancetype)initWithSurface:(id<RCTSurfaceProtocol>)surface {
	if (self = [super initWithSurface:surface
					  sizeMeasureMode:RCTSurfaceSizeMeasureModeWidthExact | RCTSurfaceSizeMeasureModeHeightExact]) {
		self.backgroundColor = UIColor.clearColor;
		self.opaque = NO;
	}
	return self;
}

- (UIView *)hitTest:(CGPoint)point withEvent:(UIEvent *)event {
	if (self.isHidden || !self.userInteractionEnabled || ![self pointInside:point withEvent:event]) {
		return nil;
	}
	UIView *hitView = [super hitTest:point withEvent:event];
	if (!self.passThroughTouches) {
		// 阻断层在首帧 surface 尚未挂载完成时也立刻承接触摸，防止穿透到底层页面。
		return hitView ?: self;
	}
	return [self _shouldPassTouches:hitView] ? nil : hitView;
}

- (BOOL)_shouldPassTouches:(nullable UIView *)hitView {
	if (hitView == nil || hitView == self || [hitView isKindOfClass:[RCTSurfaceView class]]) {
		return YES;
	}
	UIView *superview = hitView.superview;
	if ([superview isKindOfClass:[RCTSurfaceView class]]) {
		static Class rootComponentViewClass = Nil;
		static Class surfaceRootViewClass = Nil;
		static dispatch_once_t onceToken;
		dispatch_once(&onceToken, ^{
			rootComponentViewClass = NSClassFromString(@"RCTRootComponentView");
			surfaceRootViewClass = NSClassFromString(@"RCTSurfaceRootView");
		});
		if ((rootComponentViewClass != Nil && [hitView isKindOfClass:rootComponentViewClass]) ||
			(surfaceRootViewClass != Nil && [hitView isKindOfClass:surfaceRootViewClass])) {
			return YES;
		}
		if (superview.subviews.count == 1 && hitView == superview.subviews.firstObject) {
			return YES;
		}
	}
	return NO;
}

@end
