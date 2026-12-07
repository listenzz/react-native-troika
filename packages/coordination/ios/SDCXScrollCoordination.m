#import "SDCXScrollCoordination.h"
#import <math.h>

#pragma mark - ScrollView Geometry Helpers

UIEdgeInsets SDCXScrollViewEffectiveInset(UIScrollView *scrollView) {
	if (@available(iOS 11.0, *)) {
		return scrollView.adjustedContentInset;
	}
	return scrollView.contentInset;
}

CGFloat SDCXScrollViewMinOffsetY(UIScrollView *scrollView) {
	return -SDCXScrollViewEffectiveInset(scrollView).top;
}

CGFloat SDCXScrollViewMaxOffsetY(UIScrollView *scrollView) {
	UIEdgeInsets inset = SDCXScrollViewEffectiveInset(scrollView);
	CGFloat minY = -inset.top;
	CGFloat bottom = scrollView.contentSize.height + inset.bottom - scrollView.bounds.size.height;
	return fmax(minY, bottom);
}

BOOL SDCXScrollViewIsHorizontalOnly(UIScrollView *scrollView) {
	if (SDCXViewIsHorizontalPreferred(scrollView)) {
		return YES;
	}
	UIEdgeInsets inset = SDCXScrollViewEffectiveInset(scrollView);
	BOOL canScrollX = scrollView.contentSize.width + inset.left + inset.right > scrollView.bounds.size.width + 1.0;
	BOOL canScrollY = scrollView.contentSize.height + inset.top + inset.bottom > scrollView.bounds.size.height + 1.0;
	return canScrollX && !canScrollY;
}

#pragma mark - Coordination Query Helpers

BOOL SDCXViewIsScrollCoordinator(UIView * _Nullable view) {
	if (view == nil) {
		return NO;
	}
	return [view conformsToProtocol:@protocol(SDCXOverscrollOwner)]
		|| [view conformsToProtocol:@protocol(SDCXScrollableComposite)];
}

SDCXOverscrollOwnership SDCXFindAncestorOverscrollOwnership(
	UIView *view,
	BOOL * _Nullable outHandledExternally
) {
	if (outHandledExternally) {
		*outHandledExternally = NO;
	}
	UIView *cursor = view.superview;
	while (cursor != nil) {
		if ([cursor conformsToProtocol:@protocol(SDCXOverscrollOwner)]) {
			id<SDCXOverscrollOwner> owner = (id<SDCXOverscrollOwner>)cursor;
			SDCXOverscrollOwnership ownership = [owner sdcx_overscrollOwnership];
			if (outHandledExternally) {
				*outHandledExternally = [owner respondsToSelector:@selector(sdcx_overscrollHandledExternally)]
					? [owner sdcx_overscrollHandledExternally]
					: YES;
			}
			return ownership;
		}
		if ([cursor isKindOfClass:[UIScrollView class]] && !SDCXScrollViewIsHorizontalOnly((UIScrollView *)cursor)) {
			break;
		}
		cursor = cursor.superview;
	}
	return SDCXOverscrollOwnershipNone;
}

void SDCXNotifyDescendantOverscrollOwnershipChanged(UIView * _Nullable root) {
	if (root == nil) {
		return;
	}
	if ([root conformsToProtocol:@protocol(SDCXOverscrollObserver)]) {
		[(id<SDCXOverscrollObserver>)root sdcx_ancestorOverscrollOwnershipDidChange];
	}
	for (UIView *subview in root.subviews) {
		if ([subview conformsToProtocol:@protocol(SDCXOverscrollOwner)]) {
			continue;
		}
		if ([subview isKindOfClass:[UIScrollView class]] && !SDCXScrollViewIsHorizontalOnly((UIScrollView *)subview)) {
			continue;
		}
		SDCXNotifyDescendantOverscrollOwnershipChanged(subview);
	}
}

SDCXOverscrollOwnership SDCXFindDescendantOverscrollOwnershipAtPoint(
	UIView * _Nullable root,
	CGPoint pointInRoot
) {
	if (root == nil) {
		return SDCXOverscrollOwnershipNone;
	}
	UIView *hitView = [root hitTest:pointInRoot withEvent:nil];
	SDCXOverscrollOwnership ownership = SDCXOverscrollOwnershipNone;
	UIView *cursor = hitView;
	while (cursor != nil && cursor != root) {
		if ([cursor conformsToProtocol:@protocol(SDCXOverscrollOwner)]) {
			ownership |= [(id<SDCXOverscrollOwner>)cursor sdcx_overscrollOwnership];
		} else if ([cursor isKindOfClass:[UIScrollView class]]) {
			for (UIView *subview in cursor.subviews) {
				if ([subview conformsToProtocol:@protocol(SDCXOverscrollOwner)]) {
					ownership |= [(id<SDCXOverscrollOwner>)subview sdcx_overscrollOwnership];
				}
			}
		}
		cursor = cursor.superview;
	}
	return ownership;
}

SDCXGestureClaimPolicy SDCXViewGestureClaimPolicy(UIView * _Nullable view) {
	if (view != nil && [view conformsToProtocol:@protocol(SDCXGestureClaimParticipant)]) {
		return [(id<SDCXGestureClaimParticipant>)view sdcx_gestureClaimPolicy];
	}
	if ([view isKindOfClass:[UIPickerView class]]) {
		return SDCXGestureClaimPolicyExclusiveVertical;
	}
	return SDCXGestureClaimPolicyDefault;
}

BOOL SDCXIsTouchInsideExclusiveVertical(UIView * _Nullable root, UIView * _Nullable touchView) {
	UIView *cursor = touchView;
	while (cursor != nil && cursor != root) {
		if (SDCXViewGestureClaimPolicy(cursor) == SDCXGestureClaimPolicyExclusiveVertical
			|| [cursor isKindOfClass:[UIPickerView class]]) {
			return YES;
		}
		cursor = cursor.superview;
	}
	return NO;
}

BOOL SDCXViewIsHorizontalPreferred(UIView * _Nullable view) {
	return SDCXViewGestureClaimPolicy(view) == SDCXGestureClaimPolicyHorizontalPreferred;
}

BOOL SDCXCanAncestorContainerDrag(UIView * _Nullable view, NSInteger direction) {
	UIView *cursor = view.superview;
	while (cursor != nil) {
		if ([cursor conformsToProtocol:@protocol(SDCXDragPriorityContainer)]) {
			if ([(id<SDCXDragPriorityContainer>)cursor sdcx_canContainerDragInDirection:direction]) {
				return YES;
			}
		}
		cursor = cursor.superview;
	}
	return NO;
}

UIScrollView * _Nullable SDCXViewActiveScrollView(UIView * _Nullable view) {
	if (view != nil && [view conformsToProtocol:@protocol(SDCXScrollableComposite)]
		&& [view respondsToSelector:@selector(sdcx_activeScrollView)]) {
		return [(id<SDCXScrollableComposite>)view sdcx_activeScrollView];
	}
	return nil;
}

BOOL SDCXViewCanScrollVertically(UIView * _Nullable view, NSInteger direction, BOOL * _Nullable outHandled) {
	if (outHandled) {
		*outHandled = NO;
	}
	if (view != nil && [view conformsToProtocol:@protocol(SDCXScrollableComposite)]
		&& [view respondsToSelector:@selector(sdcx_canScrollVertically:)]) {
		if (outHandled) {
			*outHandled = YES;
		}
		return [(id<SDCXScrollableComposite>)view sdcx_canScrollVertically:direction];
	}
	return NO;
}

BOOL SDCXViewIsContentFillViewport(UIView * _Nullable view, BOOL * _Nullable outHandled) {
	if (outHandled) {
		*outHandled = NO;
	}
	if (view != nil && [view conformsToProtocol:@protocol(SDCXScrollableComposite)]
		&& [view respondsToSelector:@selector(sdcx_isContentFillViewport)]) {
		if (outHandled) {
			*outHandled = YES;
		}
		return [(id<SDCXScrollableComposite>)view sdcx_isContentFillViewport];
	}
	return NO;
}

BOOL SDCXViewScrollToTop(UIView * _Nullable view, BOOL animated) {
	if (view != nil && [view conformsToProtocol:@protocol(SDCXScrollableComposite)]
		&& [view respondsToSelector:@selector(sdcx_scrollToTopAnimated:)]) {
		[(id<SDCXScrollableComposite>)view sdcx_scrollToTopAnimated:animated];
		return YES;
	}
	return NO;
}

#pragma mark - Scrollable Lookup Primitive

BOOL SDCXIsViewVisibleInViewport(UIView * _Nullable viewport, UIView * _Nullable candidate) {
	if (viewport == nil || candidate == nil || candidate.window == nil || candidate.hidden || candidate.alpha < 0.01) {
		return NO;
	}
	if (![candidate isDescendantOfView:viewport]) {
		return NO;
	}
	if (viewport.bounds.size.width > 0.0 && viewport.bounds.size.height > 0.0) {
		CGRect rectInViewport = [candidate convertRect:candidate.bounds toView:viewport];
		CGRect intersection = CGRectIntersection(viewport.bounds, rectInViewport);
		if (CGRectIsNull(intersection) || intersection.size.width < 1.0 || intersection.size.height < 1.0) {
			return NO;
		}
	}
	return YES;
}

UIScrollView * _Nullable SDCXFindVisibleVerticalScrollView(UIView * _Nullable viewport, UIView * _Nullable root) {
	if (viewport == nil || root == nil || root.hidden || root.alpha < 0.01) {
		return nil;
	}
	if (SDCXViewGestureClaimPolicy(root) == SDCXGestureClaimPolicyExclusiveVertical) {
		return nil;
	}
	UIScrollView *protocolActive = SDCXViewActiveScrollView(root);
	if (protocolActive != nil && SDCXIsViewVisibleInViewport(viewport, protocolActive)) {
		return protocolActive;
	}
	if ([root isKindOfClass:[UIScrollView class]]) {
		UIScrollView *scrollView = (UIScrollView *)root;
		if (!SDCXScrollViewIsHorizontalOnly(scrollView) && SDCXIsViewVisibleInViewport(viewport, scrollView)) {
			return scrollView;
		}
	}
	for (UIView *subview in [root.subviews reverseObjectEnumerator]) {
		UIScrollView *found = SDCXFindVisibleVerticalScrollView(viewport, subview);
		if (found != nil) {
			return found;
		}
	}
	return nil;
}

UIScrollView * _Nullable SDCXFindVerticalScrollViewAncestor(UIView * _Nullable targetView, UIView * _Nullable stopAtAncestor) {
	if (targetView == nil) {
		return nil;
	}
	if (stopAtAncestor != nil && ![targetView isDescendantOfView:stopAtAncestor]) {
		return nil;
	}
	UIView *cursor = targetView.superview;
	while (cursor != nil && cursor != stopAtAncestor) {
		if (SDCXViewGestureClaimPolicy(cursor) == SDCXGestureClaimPolicyExclusiveVertical) {
			return nil;
		}
		if ([cursor isKindOfClass:[UIScrollView class]]) {
			UIScrollView *scrollView = (UIScrollView *)cursor;
			if (!SDCXScrollViewIsHorizontalOnly(scrollView)) {
				return scrollView;
			}
		}
		cursor = cursor.superview;
	}
	return nil;
}

#pragma mark - Focus Visibility Primitive

UIView * _Nullable SDCXFindOutermostEnsureVisibleAncestor(
	UIView * _Nullable targetView,
	UIView * _Nullable stopAtAncestor
) {
	UIView *outermost = nil;
	UIView *cursor = targetView.superview;
	while (cursor != nil && cursor != stopAtAncestor) {
		if ([cursor conformsToProtocol:@protocol(SDCXScrollableComposite)]
			&& [cursor respondsToSelector:@selector(sdcx_ensureViewVisible:extraBottom:animated:)]) {
			outermost = cursor;
		}
		cursor = cursor.superview;
	}
	return outermost;
}

CGFloat SDCXViewEnsureVisible(
	UIView * _Nullable view,
	UIView *targetView,
	CGFloat extraBottom,
	BOOL animated,
	BOOL * _Nullable outHandled
) {
	if (outHandled) {
		*outHandled = NO;
	}
	if (view != nil && [view conformsToProtocol:@protocol(SDCXScrollableComposite)]
		&& [view respondsToSelector:@selector(sdcx_ensureViewVisible:extraBottom:animated:)]) {
		if (outHandled) {
			*outHandled = YES;
		}
		return [(id<SDCXScrollableComposite>)view sdcx_ensureViewVisible:targetView extraBottom:extraBottom animated:animated];
	}
	return 0.0;
}

CGFloat SDCXEnsureViewVisibleInContainer(
	UIView * _Nullable stopAtAncestor,
	UIView * _Nullable targetView,
	CGFloat extraBottom,
	BOOL animated
) {
	if (targetView == nil) {
		return 0.0;
	}
	if (stopAtAncestor != nil && ![targetView isDescendantOfView:stopAtAncestor]) {
		return 0.0;
	}
	UIView *coordinator = SDCXFindOutermostEnsureVisibleAncestor(targetView, stopAtAncestor);
	if (coordinator != nil) {
		BOOL handled = NO;
		CGFloat moved = SDCXViewEnsureVisible(coordinator, targetView, extraBottom, animated, &handled);
		if (handled) {
			return moved;
		}
	}
	UIView *cursor = targetView.superview;
	while (cursor != nil && cursor != stopAtAncestor) {
		if ([cursor isKindOfClass:[UIScrollView class]]) {
			UIScrollView *scrollView = (UIScrollView *)cursor;
			if (!SDCXScrollViewIsHorizontalOnly(scrollView)) {
				CGRect targetInScroll = [targetView convertRect:targetView.bounds toView:scrollView];
				CGFloat visibleBottom = scrollView.contentOffset.y + scrollView.bounds.size.height;
				CGFloat needed = CGRectGetMaxY(targetInScroll) + extraBottom - visibleBottom;
				if (needed <= 0.5) {
					return 0.0;
				}
				CGFloat maxOffsetY = SDCXScrollViewMaxOffsetY(scrollView);
				CGFloat available = fmax(0.0, maxOffsetY - scrollView.contentOffset.y);
				CGFloat delta = fmin(needed, available);
				if (delta > 0.5) {
					CGPoint nextOffset = CGPointMake(scrollView.contentOffset.x, scrollView.contentOffset.y + delta);
					[scrollView setContentOffset:nextOffset animated:animated];
					return delta;
				}
				return 0.0;
			}
		}
		cursor = cursor.superview;
	}
	return 0.0;
}

#pragma mark - React Touch Cancellation Primitive

UIView * _Nullable SDCXFindReactSurfaceView(UIView * _Nullable view) {
	UIView *cursor = view;
	while (cursor != nil) {
		if ([NSStringFromClass([cursor class]) isEqualToString:@"RCTSurfaceView"]) {
			return cursor;
		}
		cursor = cursor.superview;
	}
	return nil;
}

void SDCXCancelReactSurfaceTouches(UIView * _Nullable surfaceView) {
	if (surfaceView == nil) {
		return;
	}
	static Class surfaceTouchHandlerClass = nil;
	static dispatch_once_t onceToken;
	dispatch_once(&onceToken, ^{
		surfaceTouchHandlerClass = NSClassFromString(@"RCTSurfaceTouchHandler");
	});
	if (surfaceTouchHandlerClass == nil) {
		return;
	}
	for (UIGestureRecognizer *recognizer in surfaceView.gestureRecognizers) {
		if ([recognizer isKindOfClass:surfaceTouchHandlerClass]) {
			recognizer.enabled = NO;
			recognizer.enabled = YES;
		}
	}
}
