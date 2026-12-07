#import "RNKeyboardManualHandler.h"

#import <React/RCTLog.h>

static void *RNKeyboardManualHandlerKVOContext = &RNKeyboardManualHandlerKVOContext;
static const NSTimeInterval RNCaretScrollDebounceDelay = 0.05;
static const NSTimeInterval RNPostShowCaretCheckDelay = 0.16;
static const CGFloat RNCaretScrollVerticalPadding = 12.0;

static UITextView * _Nullable RNFindTextViewForFocusView(UIView * _Nullable focusView) {
    UIView *cursor = focusView;
    while (cursor != nil) {
        if ([cursor isKindOfClass:[UITextView class]]) {
            return (UITextView *)cursor;
        }
        cursor = cursor.superview;
    }
    return nil;
}

@interface RNKeyboardManualHandler ()

@property (nonatomic, weak) RNKeyboardInsetsView *view;
@property (nonatomic, strong, nullable) UITextView *observedTextView;
@property (nonatomic, strong, nullable) CALayer *observedLayer;
@property (nonatomic, assign) CGFloat lastObservedHeight;
@property (nonatomic, assign) BOOL pendingCaretScroll;

@end

@implementation RNKeyboardManualHandler

- (instancetype)initWithKeyboardInsetsView:(RNKeyboardInsetsView *)view {
    if (self = [super init]) {
        _view = view;
    }
    return self;
}

- (void)dealloc {
    [self stopObservingFocusView];
}

- (void)keyboardWillShow:(UIView *)focusView keyboardHeight:(CGFloat)keyboardHeight {
    [self startObservingFocusView:focusView];
    [self handleKeyboardShown:YES transitioning:YES height:keyboardHeight];
}

- (void)keyboardDidShow:(UIView *)focusView keyboardHeight:(CGFloat)keyboardHeight {
    [self startObservingFocusView:focusView];
    [self handleKeyboardTransition:keyboardHeight];
    [self handleKeyboardShown:YES transitioning:NO height:keyboardHeight];
    if (self.observedTextView != nil && !self.pendingCaretScroll) {
        [self scrollObservedTextViewCaretIntoViewAnimated:YES];
    }
    [self schedulePostShowCaretCheck];
}

- (void)keyboardWillHide:(UIView *)focusView keyboardHeight:(CGFloat)keyboardHeight {
    [self stopObservingFocusView];
    [self handleKeyboardShown:NO transitioning:YES height:keyboardHeight];
}

- (void)keyboardDidHide:(UIView *)focusView keyboardHeight:(CGFloat)keyboardHeight {
    [self stopObservingFocusView];
    [self handleKeyboardTransition:0];
    [self handleKeyboardShown:NO transitioning:NO height:keyboardHeight];
}

- (void)handleKeyboardShown:(BOOL)shown transitioning:(BOOL)transitioning height:(CGFloat)height {
	[self.view dispatchKeyboardStatus:{
		height, shown, transitioning
	}];
}

- (void)handleKeyboardTransition:(CGFloat)position {
    RCTLogInfo(@"[KeyboardInsetsView] keyboard position: %f", position);
	[self.view dispatchKeyboardPosition:position];
}

#pragma mark - UITextView Caret Visibility

- (void)startObservingFocusView:(UIView *)focusView {
    UITextView *nextTextView = RNFindTextViewForFocusView(focusView);
    if (nextTextView == self.observedTextView) {
        return;
    }

    [self stopObservingFocusView];

    if (nextTextView == nil) {
        return;
    }

    self.observedTextView = nextTextView;
    self.observedLayer = nextTextView.layer;
    self.lastObservedHeight = nextTextView.bounds.size.height;
    self.pendingCaretScroll = NO;
    // UIView.bounds is not reliably KVO-compliant in UIKit, whereas CALayer.bounds is.
    [self.observedLayer addObserver:self
                         forKeyPath:@"bounds"
                            options:NSKeyValueObservingOptionNew
                            context:RNKeyboardManualHandlerKVOContext];
    [nextTextView addObserver:self
                   forKeyPath:@"contentSize"
                      options:NSKeyValueObservingOptionNew
                      context:RNKeyboardManualHandlerKVOContext];
}

- (void)stopObservingFocusView {
    [NSObject cancelPreviousPerformRequestsWithTarget:self
                                             selector:@selector(performPendingCaretScroll)
                                               object:nil];
    [NSObject cancelPreviousPerformRequestsWithTarget:self
                                             selector:@selector(performPostShowCaretCheck)
                                               object:nil];
    self.pendingCaretScroll = NO;
    if (self.observedLayer != nil) {
        [self.observedLayer removeObserver:self
                                forKeyPath:@"bounds"
                                   context:RNKeyboardManualHandlerKVOContext];
        self.observedLayer = nil;
    }
    if (self.observedTextView != nil) {
        [self.observedTextView removeObserver:self
                                   forKeyPath:@"contentSize"
                                      context:RNKeyboardManualHandlerKVOContext];
        self.observedTextView = nil;
    }
    self.lastObservedHeight = 0.0;
}

- (void)observeValueForKeyPath:(NSString *)keyPath
                      ofObject:(id)object
                        change:(NSDictionary<NSKeyValueChangeKey, id> *)change
                       context:(void *)context {
    if (context != RNKeyboardManualHandlerKVOContext) {
        [super observeValueForKeyPath:keyPath ofObject:object change:change context:context];
        return;
    }

    UITextView *textView = self.observedTextView;
    if (textView == nil) {
        return;
    }

    if (object == self.observedLayer && [keyPath isEqualToString:@"bounds"]) {
        CGFloat currentHeight = self.observedLayer.bounds.size.height;
        if (fabs(currentHeight - self.lastObservedHeight) > 0.5) {
            BOOL shrank = currentHeight < self.lastObservedHeight - 0.5;
            self.lastObservedHeight = currentHeight;
            if (shrank) {
                self.pendingCaretScroll = YES;
                [self scheduleCaretScroll];
            }
        }
        return;
    }

    if (object == textView && [keyPath isEqualToString:@"contentSize"]) {
        if (self.pendingCaretScroll) {
            [self scheduleCaretScroll];
        }
    }
}

- (void)scheduleCaretScroll {
    [NSObject cancelPreviousPerformRequestsWithTarget:self
                                             selector:@selector(performPendingCaretScroll)
                                               object:nil];
    [self performSelector:@selector(performPendingCaretScroll)
               withObject:nil
               afterDelay:RNCaretScrollDebounceDelay];
}

- (void)schedulePostShowCaretCheck {
    [NSObject cancelPreviousPerformRequestsWithTarget:self
                                             selector:@selector(performPostShowCaretCheck)
                                               object:nil];
    if (self.observedTextView == nil) {
        return;
    }
    [self performSelector:@selector(performPostShowCaretCheck)
               withObject:nil
               afterDelay:RNPostShowCaretCheckDelay];
}

- (void)performPostShowCaretCheck {
    if (self.observedTextView == nil || self.pendingCaretScroll) {
        return;
    }
    [self scrollObservedTextViewCaretIntoViewAnimated:YES];
}

- (void)performPendingCaretScroll {
    if (!self.pendingCaretScroll) {
        return;
    }
    self.pendingCaretScroll = NO;
    [self scrollObservedTextViewCaretIntoViewAnimated:YES];
}

- (void)scrollObservedTextViewCaretIntoViewAnimated:(BOOL)animated {
    UITextView *textView = self.observedTextView;
    if (textView == nil
        || !textView.isFirstResponder
        || !textView.scrollEnabled
        || textView.window == nil
        || textView.isDragging
        || textView.isDecelerating) {
        return;
    }

    [textView layoutIfNeeded];
    [textView.layoutManager ensureLayoutForTextContainer:textView.textContainer];
    UITextRange *selectedRange = textView.selectedTextRange;
    CGRect caretRect = selectedRange != nil
        ? [textView caretRectForPosition:selectedRange.end]
        : CGRectNull;

    if (CGRectIsNull(caretRect) || CGRectIsInfinite(caretRect) || CGRectIsEmpty(caretRect)) {
        [textView scrollRangeToVisible:textView.selectedRange];
        return;
    }

    UIEdgeInsets inset = textView.adjustedContentInset;
    CGFloat visibleTop = textView.contentOffset.y + inset.top;
    CGFloat visibleBottom = textView.contentOffset.y + textView.bounds.size.height - inset.bottom;

    CGFloat caretTop = CGRectGetMinY(caretRect) - RNCaretScrollVerticalPadding;
    CGFloat caretBottom = CGRectGetMaxY(caretRect) + RNCaretScrollVerticalPadding;

    if (caretTop >= visibleTop && caretBottom <= visibleBottom) {
        return;
    }

    CGFloat minOffsetY = -inset.top;
    CGFloat maxOffsetY = MAX(minOffsetY, textView.contentSize.height + inset.bottom - textView.bounds.size.height);
    CGFloat targetOffsetY = textView.contentOffset.y;

    if (caretBottom > visibleBottom) {
        targetOffsetY = caretBottom - (textView.bounds.size.height - inset.bottom);
    } else if (caretTop < visibleTop) {
        targetOffsetY = caretTop - inset.top;
    }

    targetOffsetY = MIN(MAX(targetOffsetY, minOffsetY), maxOffsetY);

    if (fabs(targetOffsetY - textView.contentOffset.y) > 0.5) {
        [textView setContentOffset:CGPointMake(textView.contentOffset.x, targetOffsetY) animated:animated];
    }
}

@end
