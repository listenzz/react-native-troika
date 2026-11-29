#ifndef SDCX_KEYBOARD_COORDINATION_H
#define SDCX_KEYBOARD_COORDINATION_H

#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

FOUNDATION_EXPORT NSNotificationName const SDCXKeyboardCoordinationDidChangeNotification;

@protocol SDCXKeyboardInsetHost <NSObject>
- (BOOL)sdcx_acceptsKeyboardInset;
- (CGFloat)sdcx_settledVerticalOffsetDelta;
- (void)sdcx_applyKeyboardInset:(CGFloat)inset
                 keyboardHeight:(CGFloat)keyboardHeight
                    extraHeight:(CGFloat)extraHeight
                      focusView:(nullable UIView *)focusView
                  transitioning:(BOOL)transitioning;
@end

FOUNDATION_EXPORT UIView * _Nullable SDCXFindDelegatedKeyboardHost(
	UIView * _Nullable focusView,
	UIView * _Nullable stopAtAncestor
);

FOUNDATION_EXPORT CGFloat SDCXAccumulatedAncestorSettledVerticalDelta(
	UIView * _Nullable focusView,
	UIView * _Nullable stopAtAncestor
);

FOUNDATION_EXPORT void SDCXApplyKeyboardInset(
	UIView * _Nullable host,
	CGFloat inset,
	CGFloat keyboardHeight,
	CGFloat extraHeight,
	UIView * _Nullable focusView,
	BOOL transitioning
);

NS_ASSUME_NONNULL_END

#endif
