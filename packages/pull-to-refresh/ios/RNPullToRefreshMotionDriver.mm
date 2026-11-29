#import "RNPullToRefreshMotionDriver.h"
#import <QuartzCore/QuartzCore.h>
#import <math.h>

static const CGFloat kRNPTRMotionEpsilon = 0.5;
static const CFTimeInterval kRNPTRMinSettleDuration = 0.18;
static const CFTimeInterval kRNPTRMaxSettleDuration = 0.30;

@interface RNPullToRefreshDisplayLinkProxy : NSObject
@property (nonatomic, weak) RNPullToRefreshMotionDriver *owner;
- (void)onTick:(CADisplayLink *)link;
@end

@interface RNPullToRefreshMotionDriver ()
- (void)handleTick:(CADisplayLink *)link;
@end

@implementation RNPullToRefreshDisplayLinkProxy
- (void)onTick:(CADisplayLink *)link {
	RNPullToRefreshMotionDriver *owner = self.owner;
	if (owner != nil) {
		[owner handleTick:link];
	} else {
		[link invalidate];
	}
}
@end

@implementation RNPullToRefreshMotionDriver {
	NSUInteger _generation;
	BOOL _animating;
	CGFloat _startY;
	CGFloat _targetY;
	CFTimeInterval _startTime;
	CFTimeInterval _duration;
	NSUInteger _animGeneration;
	CADisplayLink *_displayLink;
	void (^_onFrame)(CGFloat spinnerY);
	void (^_onComplete)(CGFloat targetY);
}

- (void)dealloc {
	[self cancel];
}

- (BOOL)isAnimating {
	return _animating;
}

- (CGFloat)targetY {
	return _targetY;
}

- (NSUInteger)generation {
	return _generation;
}

- (void)cancel {
	_generation++;
	_animating = NO;
	if (_displayLink != nil) {
		[_displayLink invalidate];
		_displayLink = nil;
	}
	_onFrame = nil;
	_onComplete = nil;
}

- (void)animateFrom:(CGFloat)startY
                 to:(CGFloat)targetY
            onFrame:(void (^)(CGFloat spinnerY))onFrame
         onComplete:(void (^)(CGFloat targetY))onComplete {
	[self cancel];
	if (fabs(targetY - startY) < kRNPTRMotionEpsilon) {
		if (onComplete != nil) {
			onComplete(targetY);
		}
		return;
	}

	_animating = YES;
	_startY = startY;
	_targetY = targetY;
	_startTime = CACurrentMediaTime();
	CGFloat distance = fabs(targetY - startY);
	_duration = fmax(kRNPTRMinSettleDuration, fmin(kRNPTRMaxSettleDuration, 0.18 + distance * 0.0006));
	_animGeneration = _generation;
	_onFrame = [onFrame copy];
	_onComplete = [onComplete copy];

	RNPullToRefreshDisplayLinkProxy *proxy = [[RNPullToRefreshDisplayLinkProxy alloc] init];
	proxy.owner = self;
	_displayLink = [CADisplayLink displayLinkWithTarget:proxy selector:@selector(onTick:)];
	[_displayLink addToRunLoop:[NSRunLoop mainRunLoop] forMode:NSRunLoopCommonModes];
}

- (void)handleTick:(CADisplayLink *)link {
	if (!_animating || _animGeneration != _generation) {
		[link invalidate];
		if (_displayLink == link) {
			_displayLink = nil;
		}
		return;
	}
	CFTimeInterval elapsed = CACurrentMediaTime() - _startTime;
	CGFloat fraction = _duration <= 0.0 ? 1.0 : fmin(1.0, fmax(0.0, elapsed / _duration));
	CGFloat inv = 1.0 - fraction;
	CGFloat eased = 1.0 - inv * inv * inv;
	CGFloat nextSpinner = _startY + (_targetY - _startY) * eased;
	if (fraction >= 1.0 || fabs(_targetY - nextSpinner) < kRNPTRMotionEpsilon) {
		CGFloat finalTarget = _targetY;
		void (^completeBlock)(CGFloat) = _onComplete;
		_animating = NO;
		[link invalidate];
		if (_displayLink == link) {
			_displayLink = nil;
		}
		_onFrame = nil;
		_onComplete = nil;
		if (completeBlock != nil) {
			completeBlock(finalTarget);
		}
		return;
	}
	if (_onFrame != nil) {
		_onFrame(nextSpinner);
	}
}

@end
