#import "SDCXKeyboardCoordination.h"

NSNotificationName const SDCXKeyboardCoordinationDidChangeNotification = @"SDCXKeyboardCoordinationDidChangeNotification";

UIView * _Nullable SDCXFindDelegatedKeyboardHost(
	UIView * _Nullable focusView,
	UIView * _Nullable stopAtAncestor
) {
	UIView *cursor = focusView;
	while (cursor != nil && cursor != stopAtAncestor) {
		if ([cursor conformsToProtocol:@protocol(SDCXKeyboardInsetHost)]) {
			if ([(id<SDCXKeyboardInsetHost>)cursor sdcx_acceptsKeyboardInset]) {
				return cursor;
			}
		}
		cursor = cursor.superview;
	}
	return nil;
}

CGFloat SDCXAccumulatedAncestorSettledVerticalDelta(
	UIView * _Nullable focusView,
	UIView * _Nullable stopAtAncestor
) {
	CGFloat totalDelta = 0.0;
	UIView *cursor = focusView;
	while (cursor != nil && cursor != stopAtAncestor) {
		if ([cursor conformsToProtocol:@protocol(SDCXKeyboardInsetHost)]) {
			totalDelta += [(id<SDCXKeyboardInsetHost>)cursor sdcx_settledVerticalOffsetDelta];
		}
		cursor = cursor.superview;
	}
	return totalDelta;
}

void SDCXApplyKeyboardInset(
	UIView * _Nullable host,
	CGFloat inset,
	CGFloat keyboardHeight,
	CGFloat extraHeight,
	UIView * _Nullable focusView,
	BOOL transitioning
) {
	if (host != nil && [host conformsToProtocol:@protocol(SDCXKeyboardInsetHost)]) {
		[(id<SDCXKeyboardInsetHost>)host sdcx_applyKeyboardInset:inset
		                                          keyboardHeight:keyboardHeight
		                                             extraHeight:extraHeight
		                                               focusView:focusView
		                                           transitioning:transitioning];
	}
}
