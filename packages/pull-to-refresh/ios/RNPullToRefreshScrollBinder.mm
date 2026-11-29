#import "RNPullToRefreshScrollBinder.h"
#import <SDCXCoordination/SDCXScrollCoordination.h>
#import <math.h>

static void *kRNPullToRefreshBinderOffsetContext = &kRNPullToRefreshBinderOffsetContext;

@interface RNPullToRefreshTrackedScroll : NSObject
@property (nonatomic, strong, nullable) UIScrollView *scrollView;
@property (nonatomic, assign) BOOL isAncestor;
@property (nonatomic, assign) BOOL pinning;
@property (nonatomic, assign) CGFloat pinnedY;
@property (nonatomic, assign) BOOL observing;
@end

@implementation RNPullToRefreshTrackedScroll
@end

@implementation RNPullToRefreshScrollBinder {
	NSMutableArray<RNPullToRefreshTrackedScroll *> *_trackedScrolls;
	BOOL _isPinningScrollView;
	BOOL _watchingAutoLoadMoreFling;
}

- (instancetype)init {
	if (self = [super init]) {
		_trackedScrolls = [NSMutableArray array];
	}
	return self;
}

- (void)dealloc {
	[self clear];
}

- (BOOL)hasTrackedScrolls {
	return _trackedScrolls.count > 0;
}

- (void)rebuildForHost:(UIView *)host
               gesture:(UIGestureRecognizer *)gesture
        ancestorScroll:(nullable UIScrollView *)ancestorScroll
          activeScroll:(nullable UIScrollView *)activeScroll
         excludedViews:(NSArray<UIView *> *)excludedViews {
	[self clear];

	NSMutableSet<UIScrollView *> *seen = [NSMutableSet set];

	if (ancestorScroll != nil && ![seen containsObject:ancestorScroll]) {
		[seen addObject:ancestorScroll];
		[self addTrackedScrollView:ancestorScroll isAncestor:YES];
	}

	CGPoint touchPoint = [gesture locationInView:host];
	UIView *hitView = nil;
	for (UIView *subview in [host.subviews reverseObjectEnumerator]) {
		if ([excludedViews containsObject:subview]) {
			continue;
		}
		CGPoint localPoint = [host convertPoint:touchPoint toView:subview];
		hitView = [subview hitTest:localPoint withEvent:nil];
		if (hitView != nil) {
			break;
		}
	}
	UIView *cursor = hitView;
	while (cursor != nil && cursor != host) {
		if ([cursor isKindOfClass:[UIScrollView class]]) {
			UIScrollView *scrollView = (UIScrollView *)cursor;
			if (!SDCXScrollViewIsHorizontalOnly(scrollView) && ![seen containsObject:scrollView]) {
				[seen addObject:scrollView];
				[self addTrackedScrollView:scrollView isAncestor:NO];
			}
		}
		cursor = cursor.superview;
	}

	if (activeScroll != nil && ![seen containsObject:activeScroll]) {
		[seen addObject:activeScroll];
		[self addTrackedScrollView:activeScroll isAncestor:NO];
	}
}

- (void)addTrackedScrollView:(UIScrollView *)scrollView isAncestor:(BOOL)isAncestor {
	RNPullToRefreshTrackedScroll *entry = [[RNPullToRefreshTrackedScroll alloc] init];
	entry.scrollView = scrollView;
	entry.isAncestor = isAncestor;
	entry.pinnedY = scrollView.contentOffset.y;
	entry.pinning = NO;
	[scrollView addObserver:self
	             forKeyPath:@"contentOffset"
	                options:NSKeyValueObservingOptionNew
	                context:kRNPullToRefreshBinderOffsetContext];
	entry.observing = YES;
	[_trackedScrolls addObject:entry];
}

- (void)clear {
	_watchingAutoLoadMoreFling = NO;
	for (RNPullToRefreshTrackedScroll *entry in _trackedScrolls) {
		if (entry.observing && entry.scrollView != nil) {
			@try {
				[entry.scrollView removeObserver:self
				                      forKeyPath:@"contentOffset"
				                         context:kRNPullToRefreshBinderOffsetContext];
			} @catch (__unused NSException *exception) {
			}
			entry.observing = NO;
		}
		entry.scrollView = nil;
	}
	[_trackedScrolls removeAllObjects];
}

- (void)stopWatchingAutoLoadMoreFling {
	_watchingAutoLoadMoreFling = NO;
	id<RNPullToRefreshScrollBinderDelegate> delegate = self.delegate;
	if (delegate == nil || ![delegate scrollBinderIsPanDragging:self]) {
		[self clear];
	}
}

- (void)beginWatchingAutoLoadMoreFlingWithGeneration:(NSUInteger)generation
                                  currentGeneration:(NSUInteger (^)(void))currentGeneration {
	[self setPinning:NO clampEdge:0];
	_watchingAutoLoadMoreFling = YES;
	__weak RNPullToRefreshScrollBinder *weakSelf = self;
	dispatch_async(dispatch_get_main_queue(), ^{
		RNPullToRefreshScrollBinder *strongSelf = weakSelf;
		if (strongSelf == nil || !strongSelf->_watchingAutoLoadMoreFling) {
			return;
		}
		if (currentGeneration != nil && currentGeneration() != generation) {
			return;
		}
		BOOL anyMoving = NO;
		for (RNPullToRefreshTrackedScroll *entry in strongSelf->_trackedScrolls) {
			if (entry.scrollView.isDecelerating || entry.scrollView.isDragging) {
				anyMoving = YES;
				break;
			}
		}
		if (!anyMoving) {
			[strongSelf stopWatchingAutoLoadMoreFling];
		}
	});
}

- (void)setPinning:(BOOL)pinning clampEdge:(NSInteger)clampEdge {
	for (RNPullToRefreshTrackedScroll *entry in _trackedScrolls) {
		UIScrollView *scrollView = entry.scrollView;
		if (scrollView == nil) {
			continue;
		}
		entry.pinning = pinning;
		if (pinning) {
			if (clampEdge < 0) {
				entry.pinnedY = SDCXScrollViewMinOffsetY(scrollView);
			} else if (clampEdge > 0) {
				entry.pinnedY = SDCXScrollViewMaxOffsetY(scrollView);
			} else {
				CGFloat minY = SDCXScrollViewMinOffsetY(scrollView);
				CGFloat maxY = SDCXScrollViewMaxOffsetY(scrollView);
				entry.pinnedY = fmin(maxY, fmax(minY, scrollView.contentOffset.y));
			}
		}
	}
}

- (void)enforcePinned {
	_isPinningScrollView = YES;
	for (RNPullToRefreshTrackedScroll *entry in _trackedScrolls) {
		UIScrollView *scrollView = entry.scrollView;
		if (entry.pinning && scrollView != nil && fabs(scrollView.contentOffset.y - entry.pinnedY) > 0.01) {
			scrollView.contentOffset = CGPointMake(scrollView.contentOffset.x, entry.pinnedY);
		}
	}
	_isPinningScrollView = NO;
}

- (void)stopResidualMomentumOnPinned {
	_isPinningScrollView = YES;
	for (RNPullToRefreshTrackedScroll *entry in _trackedScrolls) {
		UIScrollView *scrollView = entry.scrollView;
		if (entry.pinning && scrollView != nil) {
			[scrollView setContentOffset:CGPointMake(scrollView.contentOffset.x, entry.pinnedY) animated:NO];
		}
	}
	_isPinningScrollView = NO;
}

- (void)observeValueForKeyPath:(NSString *)keyPath
                      ofObject:(id)object
                        change:(NSDictionary<NSKeyValueChangeKey, id> *)change
                       context:(void *)context {
	if (context != kRNPullToRefreshBinderOffsetContext) {
		[super observeValueForKeyPath:keyPath ofObject:object change:change context:context];
		return;
	}
	if (_isPinningScrollView) {
		return;
	}
	RNPullToRefreshTrackedScroll *matched = nil;
	for (RNPullToRefreshTrackedScroll *entry in _trackedScrolls) {
		if (entry.scrollView == object) {
			matched = entry;
			break;
		}
	}
	if (matched == nil || matched.scrollView == nil) {
		return;
	}
	id<RNPullToRefreshScrollBinderDelegate> delegate = self.delegate;
	if (delegate == nil) {
		return;
	}

	UIScrollView *scrollView = matched.scrollView;
	BOOL isPanDragging = [delegate scrollBinderIsPanDragging:self];

	if (matched.pinning && isPanDragging) {
		if (fabs(scrollView.contentOffset.y - matched.pinnedY) > 0.01) {
			_isPinningScrollView = YES;
			scrollView.contentOffset = CGPointMake(scrollView.contentOffset.x, matched.pinnedY);
			_isPinningScrollView = NO;
		}
		return;
	}

	if (isPanDragging && [delegate scrollBinderCurrentSpinnerY:self] == 0.0 && !matched.isAncestor) {
		CGFloat minY = SDCXScrollViewMinOffsetY(scrollView);
		if ([delegate scrollBinderShouldClampTopBounce:self] && scrollView.contentOffset.y < minY - 0.01) {
			_isPinningScrollView = YES;
			scrollView.contentOffset = CGPointMake(scrollView.contentOffset.x, minY);
			_isPinningScrollView = NO;
			return;
		}
		CGFloat maxY = SDCXScrollViewMaxOffsetY(scrollView);
		if ([delegate scrollBinderShouldClampBottomBounce:self] && scrollView.contentOffset.y > maxY + 0.01) {
			_isPinningScrollView = YES;
			scrollView.contentOffset = CGPointMake(scrollView.contentOffset.x, maxY);
			_isPinningScrollView = NO;
			return;
		}
	}

	if (_watchingAutoLoadMoreFling && !matched.isAncestor) {
		if ([delegate scrollBinderShouldTriggerAutoLoadMore:self]) {
			[self stopWatchingAutoLoadMoreFling];
			[delegate scrollBinderDidTriggerAutoLoadMore:self];
			return;
		}
		if (!scrollView.isDecelerating && !scrollView.isDragging) {
			[self stopWatchingAutoLoadMoreFling];
		}
	}
}

@end
