#ifndef SDCX_SCROLL_COORDINATION_H
#define SDCX_SCROLL_COORDINATION_H

#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

typedef NS_OPTIONS(NSUInteger, SDCXOverscrollOwnership) {
	SDCXOverscrollOwnershipNone = 0,
	SDCXOverscrollOwnershipTop = 1 << 0,
	SDCXOverscrollOwnershipBottom = 1 << 1,
};

typedef NS_ENUM(NSUInteger, SDCXGestureClaimPolicy) {
	SDCXGestureClaimPolicyDefault = 0,
	SDCXGestureClaimPolicyExclusiveVertical = 1,
	SDCXGestureClaimPolicyHorizontalPreferred = 2,
};

#pragma mark - Protocols

@protocol SDCXScrollableComposite <NSObject>
@optional
- (nullable UIScrollView *)sdcx_activeScrollView;
- (BOOL)sdcx_canScrollVertically:(NSInteger)direction;
- (BOOL)sdcx_isContentFillViewport;
- (void)sdcx_scrollToTopAnimated:(BOOL)animated;
- (CGFloat)sdcx_ensureViewVisible:(UIView *)targetView extraBottom:(CGFloat)extraBottom animated:(BOOL)animated;
@end

@protocol SDCXOverscrollOwner <NSObject>
- (SDCXOverscrollOwnership)sdcx_overscrollOwnership;
@optional
/// YES indicates the owner handles overscroll externally (e.g. translating content outside UIScrollView).
/// NO indicates legacy internal UIScrollView.contentInset / bounce handling (e.g. standalone RefreshControl adapter).
- (BOOL)sdcx_overscrollHandledExternally;
@end

@protocol SDCXOverscrollObserver <NSObject>
- (void)sdcx_ancestorOverscrollOwnershipDidChange;
@end

@protocol SDCXDragPriorityContainer <NSObject>
- (BOOL)sdcx_canContainerDragInDirection:(NSInteger)direction;
@end

@protocol SDCXGestureClaimParticipant <NSObject>
- (SDCXGestureClaimPolicy)sdcx_gestureClaimPolicy;
@end

#pragma mark - ScrollView Geometry Helpers

FOUNDATION_EXPORT UIEdgeInsets SDCXScrollViewEffectiveInset(UIScrollView *scrollView);
FOUNDATION_EXPORT CGFloat SDCXScrollViewMinOffsetY(UIScrollView *scrollView);
FOUNDATION_EXPORT CGFloat SDCXScrollViewMaxOffsetY(UIScrollView *scrollView);
FOUNDATION_EXPORT BOOL SDCXScrollViewIsHorizontalOnly(UIScrollView *scrollView);

#pragma mark - Coordination Query Helpers

FOUNDATION_EXPORT BOOL SDCXViewIsScrollCoordinator(UIView * _Nullable view);

FOUNDATION_EXPORT SDCXOverscrollOwnership SDCXFindAncestorOverscrollOwnership(
	UIView *view,
	BOOL * _Nullable outHandledExternally
);

FOUNDATION_EXPORT void SDCXNotifyDescendantOverscrollOwnershipChanged(UIView * _Nullable root);

FOUNDATION_EXPORT SDCXOverscrollOwnership SDCXFindDescendantOverscrollOwnershipAtPoint(
	UIView * _Nullable root,
	CGPoint pointInRoot
);

FOUNDATION_EXPORT SDCXGestureClaimPolicy SDCXViewGestureClaimPolicy(UIView * _Nullable view);
FOUNDATION_EXPORT BOOL SDCXIsTouchInsideExclusiveVertical(UIView * _Nullable root, UIView * _Nullable touchView);
FOUNDATION_EXPORT BOOL SDCXViewIsHorizontalPreferred(UIView * _Nullable view);

FOUNDATION_EXPORT BOOL SDCXCanAncestorContainerDrag(UIView * _Nullable view, NSInteger direction);

FOUNDATION_EXPORT UIScrollView * _Nullable SDCXViewActiveScrollView(UIView * _Nullable view);
FOUNDATION_EXPORT BOOL SDCXViewCanScrollVertically(UIView * _Nullable view, NSInteger direction, BOOL * _Nullable outHandled);
FOUNDATION_EXPORT BOOL SDCXViewIsContentFillViewport(UIView * _Nullable view, BOOL * _Nullable outHandled);
FOUNDATION_EXPORT BOOL SDCXViewScrollToTop(UIView * _Nullable view, BOOL animated);

#pragma mark - Scrollable Lookup Primitive

FOUNDATION_EXPORT BOOL SDCXIsViewVisibleInViewport(UIView * _Nullable viewport, UIView * _Nullable candidate);
FOUNDATION_EXPORT UIScrollView * _Nullable SDCXFindVisibleVerticalScrollView(UIView * _Nullable viewport, UIView * _Nullable root);
FOUNDATION_EXPORT UIScrollView * _Nullable SDCXFindVerticalScrollViewAncestor(UIView * _Nullable targetView, UIView * _Nullable stopAtAncestor);

#pragma mark - Focus Visibility Primitive

FOUNDATION_EXPORT UIView * _Nullable SDCXFindOutermostEnsureVisibleAncestor(
	UIView * _Nullable targetView,
	UIView * _Nullable stopAtAncestor
);

FOUNDATION_EXPORT CGFloat SDCXViewEnsureVisible(
	UIView * _Nullable view,
	UIView *targetView,
	CGFloat extraBottom,
	BOOL animated,
	BOOL * _Nullable outHandled
);

/// Delegates to the outermost SDCXScrollableComposite ancestor between targetView and stopAtAncestor,
/// falling back to scrolling the nearest vertical UIScrollView ancestor so targetView's bottom + extraBottom is visible.
FOUNDATION_EXPORT CGFloat SDCXEnsureViewVisibleInContainer(
	UIView * _Nullable stopAtAncestor,
	UIView * _Nullable targetView,
	CGFloat extraBottom,
	BOOL animated
);

#pragma mark - React Touch Cancellation Primitive

FOUNDATION_EXPORT UIView * _Nullable SDCXFindReactSurfaceView(UIView * _Nullable view);
FOUNDATION_EXPORT void SDCXCancelReactSurfaceTouches(UIView * _Nullable surfaceView);

NS_ASSUME_NONNULL_END

#endif
