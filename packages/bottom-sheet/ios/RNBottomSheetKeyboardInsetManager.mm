#import "RNBottomSheetKeyboardInsetManager.h"
#import <SDCXCoordination/SDCXScrollCoordination.h>
#import <math.h>

@implementation RNBottomSheetKeyboardInsetManager {
	__weak UIScrollView *_trackedScrollView;
	CGFloat _appliedBottomInset;
}

- (nullable UIScrollView *)trackedScrollView {
	return _trackedScrollView;
}

- (void)resetWithClampOffset:(BOOL)clampOffset {
	[self applyDesiredBottomInset:0.0 toScrollView:_trackedScrollView clampOffset:clampOffset];
}

- (void)applyDesiredBottomInset:(CGFloat)desiredInset
                   toScrollView:(nullable UIScrollView *)scrollView
                    clampOffset:(BOOL)clampOffset {
	CGFloat targetInset = fmax(0.0, desiredInset);
	UIScrollView *previous = _trackedScrollView;
	if (previous != nil && previous != scrollView) {
		if (_appliedBottomInset > 0.01) {
			UIEdgeInsets insets = previous.contentInset;
			previous.contentInset = UIEdgeInsetsMake(
				insets.top,
				insets.left,
				fmax(0.0, insets.bottom - _appliedBottomInset),
				insets.right
			);
			UIEdgeInsets indicatorInsets = previous.scrollIndicatorInsets;
			previous.scrollIndicatorInsets = UIEdgeInsetsMake(
				indicatorInsets.top,
				indicatorInsets.left,
				fmax(0.0, indicatorInsets.bottom - _appliedBottomInset),
				indicatorInsets.right
			);
			CGFloat maxOffsetY = SDCXScrollViewMaxOffsetY(previous);
			if (previous.contentOffset.y > maxOffsetY + 0.5) {
				previous.contentOffset = CGPointMake(previous.contentOffset.x, maxOffsetY);
			}
		}
		_trackedScrollView = nil;
		_appliedBottomInset = 0.0;
	}

	if (scrollView == nil) {
		return;
	}

	CGFloat delta = targetInset - _appliedBottomInset;
	if (fabs(delta) > 0.01) {
		UIEdgeInsets insets = scrollView.contentInset;
		scrollView.contentInset = UIEdgeInsetsMake(
			insets.top,
			insets.left,
			fmax(0.0, insets.bottom + delta),
			insets.right
		);
		UIEdgeInsets indicatorInsets = scrollView.scrollIndicatorInsets;
		scrollView.scrollIndicatorInsets = UIEdgeInsetsMake(
			indicatorInsets.top,
			indicatorInsets.left,
			fmax(0.0, indicatorInsets.bottom + delta),
			indicatorInsets.right
		);
		_appliedBottomInset = targetInset;
	}

	if (targetInset > 0.01) {
		_trackedScrollView = scrollView;
	} else {
		if (clampOffset) {
			CGFloat maxOffsetY = SDCXScrollViewMaxOffsetY(scrollView);
			if (scrollView.contentOffset.y > maxOffsetY + 0.5) {
				scrollView.contentOffset = CGPointMake(scrollView.contentOffset.x, maxOffsetY);
			}
		}
		_trackedScrollView = nil;
		_appliedBottomInset = 0.0;
	}
}

@end
