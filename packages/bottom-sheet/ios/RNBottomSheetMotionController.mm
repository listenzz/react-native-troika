#import "RNBottomSheetMotionController.h"
#import <QuartzCore/QuartzCore.h>
#import <math.h>

@interface RNBottomSheetMotionDisplayLinkProxy : NSObject
@property (nonatomic, weak) RNBottomSheetMotionController *owner;
- (void)onTick:(CADisplayLink *)link;
@end

@interface RNBottomSheetMotionController ()
- (void)handleDisplayLinkTick:(CADisplayLink *)link;
@end

@implementation RNBottomSheetMotionDisplayLinkProxy
- (void)onTick:(CADisplayLink *)link {
	RNBottomSheetMotionController *owner = self.owner;
	if (owner != nil) {
		[owner handleDisplayLinkTick:link];
	} else {
		[link invalidate];
	}
}
@end

@implementation RNBottomSheetMotionController {
	UIViewPropertyAnimator *_animator;
	CADisplayLink *_displayLink;
	__weak UIView *_animatedChild;
	void (^_onFrame)(CGFloat presentationTop);
	NSUInteger _generation;
}

- (void)dealloc {
	[self stopAnimatorIfNeeded];
	[self stopDisplayLink];
}

- (void)stopAnimatorIfNeeded {
	UIViewPropertyAnimator *animator = _animator;
	_animator = nil;
	if (animator == nil) {
		return;
	}
	void (^stopBlock)(void) = ^{
		if (animator.state == UIViewAnimatingStateActive) {
			if (animator.isInterruptible) {
				[animator stopAnimation:YES];
			}
		} else if (animator.state == UIViewAnimatingStateStopped) {
			[animator finishAnimationAtPosition:UIViewAnimatingPositionCurrent];
		}
	};
	if ([NSThread isMainThread]) {
		stopBlock();
	} else {
		dispatch_async(dispatch_get_main_queue(), stopBlock);
	}
}

- (BOOL)isAnimating {
	return _animator != nil;
}

- (NSUInteger)generation {
	return _generation;
}

- (NSUInteger)advanceGeneration {
	return ++_generation;
}

- (void)animateChild:(UIView *)child
               toTop:(CGFloat)targetTop
         onImmediate:(void (^)(void))onImmediate
             onStart:(void (^)(void))onStart
             onFrame:(void (^)(CGFloat presentationTop))onFrame
          onComplete:(void (^)(void))onComplete {
	if (_animator != nil) {
		CALayer *presentation = child.layer.presentationLayer;
		CGFloat currentTop = presentation != nil ? presentation.frame.origin.y : child.frame.origin.y;
		[self stopAnimatorIfNeeded];
		if (!isnan(currentTop)) {
			child.frame = CGRectOffset(child.frame, 0, currentTop - child.frame.origin.y);
		}
	}

	NSUInteger generation = ++_generation;
	if (fabs(child.frame.origin.y - targetTop) < 0.5) {
		[self stopDisplayLink];
		child.frame = CGRectOffset(child.frame, 0, targetTop - child.frame.origin.y);
		if (onImmediate != nil) {
			onImmediate();
		}
		return;
	}

	if (onStart != nil) {
		onStart();
	}

	[self startDisplayLinkForChild:child onFrame:onFrame];

	__weak RNBottomSheetMotionController *weakSelf = self;
	UIViewPropertyAnimator *animator = [[UIViewPropertyAnimator alloc] initWithDuration:0.3
	                                                                              curve:UIViewAnimationCurveEaseOut
	                                                                         animations:^{
		child.frame = CGRectOffset(child.frame, 0, targetTop - child.frame.origin.y);
	}];
	animator.interruptible = YES;
	[animator addCompletion:^(UIViewAnimatingPosition finalPosition) {
		RNBottomSheetMotionController *strongSelf = weakSelf;
		if (strongSelf == nil || strongSelf->_generation != generation || finalPosition != UIViewAnimatingPositionEnd) {
			return;
		}
		strongSelf->_animator = nil;
		[strongSelf stopDisplayLink];
		if (onComplete != nil) {
			onComplete();
		}
	}];
	_animator = animator;
	[animator startAnimation];
}

- (CGFloat)cancelWithChild:(nullable UIView *)child fallbackTop:(CGFloat)fallbackTop {
	_generation += 1;
	CGFloat resolvedTop = fallbackTop;
	if (_animator != nil) {
		CALayer *presentation = child.layer.presentationLayer;
		CGFloat currentTop = presentation != nil ? presentation.frame.origin.y : fallbackTop;
		[self stopAnimatorIfNeeded];
		if (child != nil && !isnan(currentTop)) {
			child.frame = CGRectOffset(child.frame, 0, currentTop - child.frame.origin.y);
			resolvedTop = currentTop;
		}
	}
	[self stopDisplayLink];
	return resolvedTop;
}

- (void)startDisplayLinkForChild:(UIView *)child onFrame:(void (^)(CGFloat presentationTop))onFrame {
	[self stopDisplayLink];
	_animatedChild = child;
	_onFrame = [onFrame copy];
	RNBottomSheetMotionDisplayLinkProxy *proxy = [[RNBottomSheetMotionDisplayLinkProxy alloc] init];
	proxy.owner = self;
	_displayLink = [CADisplayLink displayLinkWithTarget:proxy selector:@selector(onTick:)];
	_displayLink.preferredFramesPerSecond = 120;
	[_displayLink addToRunLoop:[NSRunLoop mainRunLoop] forMode:NSRunLoopCommonModes];
}

- (void)stopDisplayLink {
	if (_displayLink != nil) {
		[_displayLink invalidate];
		_displayLink = nil;
	}
	_onFrame = nil;
	_animatedChild = nil;
}

- (void)handleDisplayLinkTick:(CADisplayLink *)link {
	UIView *child = _animatedChild;
	if (child == nil || _onFrame == nil) {
		[self stopDisplayLink];
		return;
	}
	CALayer *presentation = child.layer.presentationLayer;
	CGFloat top = presentation != nil ? presentation.frame.origin.y : child.frame.origin.y;
	_onFrame(top);
}

@end
