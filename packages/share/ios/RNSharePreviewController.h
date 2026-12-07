#import <QuickLook/QuickLook.h>
#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

@interface RNSharePreviewItem : NSObject <QLPreviewItem>

@property (nonatomic, readonly) NSURL *previewItemURL;
@property (nonatomic, readonly, nullable) NSString *previewItemTitle;

- (instancetype)initWithURL:(NSURL *)url title:(nullable NSString *)title;

@end

@interface RNSharePreviewCoordinator : NSObject <QLPreviewControllerDataSource, QLPreviewControllerDelegate>

- (instancetype)initWithItem:(RNSharePreviewItem *)item
				   onDismiss:(void (^)(void))onDismiss;

- (BOOL)presentFromViewController:(UIViewController *)presenter;
- (void)dismissForInvalidation;

@end

NS_ASSUME_NONNULL_END
