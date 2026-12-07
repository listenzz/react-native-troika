#import "RNPagerScrollView.h"
#import <math.h>

@interface UIScrollView (RNPagerSuperGestureDelegate) <UIGestureRecognizerDelegate>
@end

@interface RNPagerScrollView () <UIGestureRecognizerDelegate>
@end

@implementation RNPagerScrollView

- (instancetype)initWithFrame:(CGRect)frame {
	if (self = [super initWithFrame:frame]) {
		_horizontal = YES;
		_overdragEnabled = NO;

		self.pagingEnabled = YES;
		self.directionalLockEnabled = YES;
		self.showsHorizontalScrollIndicator = NO;
		self.showsVerticalScrollIndicator = NO;
		self.scrollsToTop = NO;
		self.delaysContentTouches = NO;
		self.canCancelContentTouches = YES;
		self.bounces = NO;
		if (@available(iOS 11.0, *)) {
			self.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
		}
		if (@available(iOS 13.0, *)) {
			self.automaticallyAdjustsScrollIndicatorInsets = NO;
		}
	}
	return self;
}

#pragma mark - SDCXGestureClaimParticipant

- (SDCXGestureClaimPolicy)sdcx_gestureClaimPolicy {
	return self.horizontal ? SDCXGestureClaimPolicyHorizontalPreferred : SDCXGestureClaimPolicyDefault;
}

#pragma mark - Touch & Gesture Arbitration

- (BOOL)touchesShouldCancelInContentView:(UIView *)view {
	return YES;
}

- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer shouldReceiveTouch:(UITouch *)touch {
	if (gestureRecognizer == self.panGestureRecognizer && !self.horizontal) {
		if (SDCXIsTouchInsideExclusiveVertical(self, touch.view)) {
			return NO;
		}
	}
	if ([[UIScrollView class] instancesRespondToSelector:_cmd]) {
		return [super gestureRecognizer:gestureRecognizer shouldReceiveTouch:touch];
	}
	return YES;
}

- (BOOL)gestureRecognizerShouldBegin:(UIGestureRecognizer *)gestureRecognizer {
	if (gestureRecognizer == self.panGestureRecognizer) {
		if (!self.scrollEnabled) {
			return NO;
		}
		UIPanGestureRecognizer *pan = self.panGestureRecognizer;
		CGPoint translation = [pan translationInView:self];
		CGPoint velocity = [pan velocityInView:self];
		BOOL useTranslation = fabs(translation.x) > 0.5 || fabs(translation.y) > 0.5;
		CGFloat dx = useTranslation ? translation.x : velocity.x;
		CGFloat dy = useTranslation ? translation.y : velocity.y;

		if (self.horizontal) {
			if (fabs(dy) > fabs(dx)) {
				return NO;
			}
			CGFloat maxX = fmax(0.0, self.contentSize.width - self.bounds.size.width);
			if (maxX <= 0.5 && !self.alwaysBounceHorizontal) {
				return NO;
			}
			if (!self.overdragEnabled && !self.alwaysBounceHorizontal) {
				if (dx > 0.0 && self.contentOffset.x <= 0.5) {
					return NO;
				}
				if (dx < 0.0 && self.contentOffset.x >= maxX - 0.5) {
					return NO;
				}
			}
		} else {
			if (fabs(dx) > fabs(dy)) {
				return NO;
			}
			CGFloat maxY = fmax(0.0, self.contentSize.height - self.bounds.size.height);
			if (maxY <= 0.5 && !self.alwaysBounceVertical) {
				return NO;
			}
			if (!self.overdragEnabled && !self.alwaysBounceVertical) {
				if (dy > 0.0 && self.contentOffset.y <= 0.5) {
					return NO;
				}
				if (dy < 0.0 && self.contentOffset.y >= maxY - 0.5) {
					return NO;
				}
			}
		}
	}
	return [super gestureRecognizerShouldBegin:gestureRecognizer];
}

- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer
	shouldRequireFailureOfGestureRecognizer:(UIGestureRecognizer *)otherGestureRecognizer {
	if (gestureRecognizer == self.panGestureRecognizer && self.horizontal) {
		if ([otherGestureRecognizer isKindOfClass:[UIScreenEdgePanGestureRecognizer class]]) {
			UIScreenEdgePanGestureRecognizer *edgePan = (UIScreenEdgePanGestureRecognizer *)otherGestureRecognizer;
			if ((edgePan.edges & UIRectEdgeLeft) != 0 && self.contentOffset.x <= 0.5) {
				return YES;
			}
			if ((edgePan.edges & UIRectEdgeRight) != 0) {
				CGFloat maxX = fmax(0.0, self.contentSize.width - self.bounds.size.width);
				if (self.contentOffset.x >= maxX - 0.5) {
					return YES;
				}
			}
		}
	}
	if ([[UIScrollView class] instancesRespondToSelector:_cmd]) {
		return [super gestureRecognizer:gestureRecognizer shouldRequireFailureOfGestureRecognizer:otherGestureRecognizer];
	}
	return NO;
}

@end
