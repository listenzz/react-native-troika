#import <UIKit/UIKit.h>

NS_ASSUME_NONNULL_BEGIN

@interface RNShareItemSource : NSObject <UIActivityItemSource>

- (instancetype)initWithItem:(id)item
					   title:(nullable NSString *)title
					 subject:(nullable NSString *)subject
		 includeLinkMetadata:(BOOL)includeLinkMetadata;

@end

NS_ASSUME_NONNULL_END
