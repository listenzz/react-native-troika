#import "RNKeyboardAutoHandler.h"
#import <SDCXCoordination/SDCXCoordination.h>

#import <React/RCTLog.h>

@interface RNKeyboardAutoHandler ()

@property (nonatomic, weak) RNKeyboardInsetsView *view;
@property (nonatomic, weak) UIView *delegatedHost;
@property (nonatomic, weak) UIView *lastFocusView;
@property (nonatomic, assign) CGFloat keyboardHeight;
@property (nonatomic, assign) BOOL forceUpdated;
@property (nonatomic, assign) CGFloat edgeBottom;
@property (nonatomic, assign) BOOL shown;
@property (nonatomic, assign) BOOL activeAvoidance;

@end

@implementation RNKeyboardAutoHandler

- (instancetype)initWithKeyboardInsetsView:(RNKeyboardInsetsView *)view {
    if (self = [super init]) {
        _view = view;
    }
    return self;
}

- (BOOL)hasActiveKeyboardAvoidance {
    return self.delegatedHost != nil || self.shown || self.activeAvoidance;
}

- (BOOL)isKeyboardShown {
    return self.shown;
}

- (void)reapplyKeyboardAvoidanceForFocusView:(UIView *)focusView keyboardHeight:(CGFloat)keyboardHeight {
    if (!self.shown || focusView == nil || focusView.window == nil || keyboardHeight <= 0.0) {
        return;
    }
    self.lastFocusView = focusView;
    self.keyboardHeight = keyboardHeight;
    self.activeAvoidance = YES;

    UIView *host = SDCXFindDelegatedKeyboardHost(focusView, self.view);
    if (host != nil) {
        [self clearDelegatedHostIfNeeded:host];
        [self resetSelfTranslationIfNeeded];
        CGFloat effectiveInset = [self effectiveInsetForHost:host rawInset:keyboardHeight];
        SDCXApplyKeyboardInset(host, effectiveInset, keyboardHeight, self.view.extraHeight, focusView, NO);
        return;
    }
    [self clearDelegatedHostIfNeeded:nil];
    [self adjustScrollViewOffsetIfNeeded:focusView];
    [self refreshEdgeBottom:focusView];
    self.forceUpdated = YES;
    [self doKeyboardTransition:keyboardHeight syncFabric:YES forceSync:YES];
}

- (CGFloat)effectiveInsetForHost:(UIView *)host rawInset:(CGFloat)rawInset {
    if (rawInset <= 0.0 || host == nil || host.window == nil) {
        return fmax(0.0, rawInset);
    }
    UIWindow *window = host.window;
    CGRect hostFrameInWindow = [window convertRect:host.bounds fromView:host];
    CGFloat hostBottomGap = fmax(0.0, CGRectGetMaxY(window.bounds) - CGRectGetMaxY(hostFrameInWindow));
    return fmax(0.0, rawInset - hostBottomGap);
}

- (void)clearDelegatedHostIfNeeded:(UIView * _Nullable)nextHost {
    if (self.delegatedHost != nil && self.delegatedHost != nextHost) {
        SDCXApplyKeyboardInset(self.delegatedHost, 0.0, self.keyboardHeight, self.view.extraHeight, nil, NO);
    }
    self.delegatedHost = nextHost;
}

- (void)resetSelfTranslationIfNeeded {
    RNKeyboardInsetsView *view = self.view;
    if (view == nil) {
        return;
    }
    if (!CGAffineTransformIsIdentity(view.transform)) {
        view.transform = CGAffineTransformIdentity;
    }
    [view updateTranslationY:0.0 force:YES];
}

- (void)keyboardWillShow:(UIView *)focusView keyboardHeight:(CGFloat)keyboardHeight {
    self.shown = YES;
    self.activeAvoidance = YES;
    self.lastFocusView = focusView;
    if (self.keyboardHeight != keyboardHeight) {
        self.forceUpdated = YES;
    }
    self.keyboardHeight = keyboardHeight;

    UIView *host = SDCXFindDelegatedKeyboardHost(focusView, self.view);
    if (host != nil) {
        [self clearDelegatedHostIfNeeded:host];
        [self resetSelfTranslationIfNeeded];
        if (!self.view.explicitly) {
            CGFloat effectiveInset = [self effectiveInsetForHost:host rawInset:keyboardHeight];
            SDCXApplyKeyboardInset(host, effectiveInset, keyboardHeight, self.view.extraHeight, focusView, NO);
        }
        return;
    }
    [self clearDelegatedHostIfNeeded:nil];

    [self adjustScrollViewOffsetIfNeeded:focusView];
    [self refreshEdgeBottom:focusView];
    if (!self.view.explicitly) {
        [self doKeyboardTransition:keyboardHeight syncFabric:YES forceSync:YES];
    }
}

- (void)keyboardDidShow:(UIView *)focusView keyboardHeight:(CGFloat)keyboardHeight {
    self.lastFocusView = focusView;
    UIView *host = focusView ? SDCXFindDelegatedKeyboardHost(focusView, self.view) : nil;
    if (host != nil) {
        self.activeAvoidance = YES;
        [self clearDelegatedHostIfNeeded:host];
        [self resetSelfTranslationIfNeeded];
        CGFloat effectiveInset = [self effectiveInsetForHost:host rawInset:keyboardHeight];
        SDCXApplyKeyboardInset(host, effectiveInset, keyboardHeight, self.view.extraHeight, focusView, NO);
        return;
    }
    [self clearDelegatedHostIfNeeded:nil];

    if (focusView) {
        self.activeAvoidance = YES;
        CGFloat previousEdgeBottom = self.edgeBottom;
        [self refreshEdgeBottom:focusView];
        if (fabs(self.edgeBottom - previousEdgeBottom) > 0.5) {
            self.forceUpdated = YES;
        }
        [self doKeyboardTransition:keyboardHeight syncFabric:YES forceSync:YES];
    } else {
        self.activeAvoidance = NO;
        self.forceUpdated = YES;
        [self doKeyboardTransition:0 syncFabric:YES forceSync:YES];
    }
}

- (void)keyboardWillHide:(UIView *)focusView keyboardHeight:(CGFloat)keyboardHeight {
    self.shown = NO;
    if (self.delegatedHost != nil) {
        if (!self.view.explicitly) {
            UIView *attachedFocus = focusView.window != nil ? focusView : nil;
            SDCXApplyKeyboardInset(self.delegatedHost, 0.0, keyboardHeight, self.view.extraHeight, attachedFocus, NO);
        }
        return;
    }
    if (!self.view.explicitly) {
        [self doKeyboardTransition:0 syncFabric:YES forceSync:YES];
    }
}

- (void)keyboardDidHide:(UIView *)focusView keyboardHeight:(CGFloat)keyboardHeight {
    self.shown = NO;
    if (self.delegatedHost != nil) {
        UIView *attachedFocus = focusView.window != nil ? focusView : nil;
        SDCXApplyKeyboardInset(self.delegatedHost, 0.0, keyboardHeight, self.view.extraHeight, attachedFocus, NO);
        self.delegatedHost = nil;
        self.lastFocusView = nil;
        self.edgeBottom = 0;
        self.activeAvoidance = NO;
        return;
    }
    [self doKeyboardTransition:0 syncFabric:YES forceSync:YES];
    self.lastFocusView = nil;
    self.edgeBottom = 0;
    self.activeAvoidance = NO;
}

- (void)doKeyboardTransition:(CGFloat)position syncFabric:(BOOL)syncFabric forceSync:(BOOL)forceSync {
    RNKeyboardInsetsView *view = self.view;

    CGFloat translationY = 0;
    if (position > 0) {
        CGFloat edgeBottom = MAX(self.edgeBottom - view.extraHeight, 0);
        translationY = -MAX(position - edgeBottom, 0);
    }

    if (self.forceUpdated) {
        self.forceUpdated = NO;
        view.transform = CGAffineTransformMakeTranslation(0, translationY);
        if (syncFabric) {
            [view updateTranslationY:translationY force:forceSync];
        }
    }

    if (self.shown && view.transform.ty < translationY) {
        return;
    }

    view.transform = CGAffineTransformMakeTranslation(0, translationY);
    if (syncFabric) {
        [view updateTranslationY:translationY force:forceSync];
    }
}

- (void)handleKeyboardTransition:(CGFloat)position {
    if (self.delegatedHost != nil) {
        if (self.view.explicitly) {
            CGFloat effectiveInset = [self effectiveInsetForHost:self.delegatedHost rawInset:position];
            UIView *attachedFocus = self.lastFocusView.window != nil ? self.lastFocusView : nil;
            SDCXApplyKeyboardInset(self.delegatedHost, effectiveInset, self.keyboardHeight, self.view.extraHeight, attachedFocus, YES);
        }
        return;
    }
    if (self.view.explicitly) {
        [self doKeyboardTransition:position syncFabric:NO forceSync:NO];
    }
}

- (void)refreshEdgeBottom:(UIView *)focusView {
    UIView *view = self.view;
    CGFloat translateY = view.transform.ty;
    CGRect windowFrame = [view.window convertRect:focusView.frame fromView:focusView.superview];
    CGFloat dy = CGRectGetMaxY(view.window.bounds) - CGRectGetMaxY(windowFrame);
    CGFloat settledDelta = SDCXAccumulatedAncestorSettledVerticalDelta(focusView, view);
    CGFloat newEdgeBottom = MAX(dy + translateY - settledDelta, 0);
    if (self.edgeBottom == 0 || self.edgeBottom != newEdgeBottom){
        self.edgeBottom = newEdgeBottom;
    }
}

- (void)adjustScrollViewOffsetIfNeeded:(UIView *)focusView {
    SDCXEnsureViewVisibleInContainer(self.view, focusView, self.view.extraHeight, NO);
}

@end
