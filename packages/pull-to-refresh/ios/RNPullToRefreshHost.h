#import <UIKit/UIKit.h>
#import "RNRefreshState.h"

NS_ASSUME_NONNULL_BEGIN

typedef NS_ENUM(NSInteger, RNRefreshTriggerSource) {
	RNRefreshTriggerSourceGesture = 0,
	RNRefreshTriggerSourceAutoLoadMore = 1,
	RNRefreshTriggerSourceProgrammatic = 2,
};

@protocol RNPullToRefreshHost <NSObject>
- (void)headerDidRequestRefreshing:(BOOL)refreshing;
- (void)headerDidChangeProgressViewOffset:(CGFloat)offset;
- (void)headerDidChangeHeight:(CGFloat)height;
- (BOOL)isHeaderInteractive;

- (void)footerDidRequestRefreshing:(BOOL)refreshing;
- (void)footerDidChangeNoMoreData:(BOOL)noMoreData;
- (void)footerDidChangeManual:(BOOL)manual;
- (void)footerDidChangeHeight:(CGFloat)height;
- (BOOL)isFooterInteractive;
@end

static const CGFloat kRNRefreshDragRate = 0.55;
static const CGFloat kRNRefreshMaxVisualRatio = 0.985;

static inline CGFloat RNRefreshComputeMaxDrag(CGFloat containerHeight, CGFloat triggerHeight) {
	CGFloat triggerBased = fmax(triggerHeight, 1.0) * 2.2;
	CGFloat containerBased = containerHeight > 0 ? containerHeight * 0.35 : 0.0;
	return fmax(triggerBased, containerBased);
}

static inline CGFloat RNRefreshDamp(CGFloat rawDistance, CGFloat maxDrag) {
	if (rawDistance <= 0.0 || maxDrag <= 0.0) {
		return 0.0;
	}
	CGFloat scaled = rawDistance * kRNRefreshDragRate;
	return (maxDrag * scaled) / (maxDrag + scaled);
}

static inline CGFloat RNRefreshInverseDamp(CGFloat visualOffset, CGFloat maxDrag) {
	if (visualOffset <= 0.0 || maxDrag <= 0.0) {
		return 0.0;
	}
	CGFloat clamped = fmin(visualOffset, maxDrag * kRNRefreshMaxVisualRatio);
	return (maxDrag * clamped) / (kRNRefreshDragRate * (maxDrag - clamped));
}

NS_ASSUME_NONNULL_END
