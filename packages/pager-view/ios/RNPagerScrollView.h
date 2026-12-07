#import <UIKit/UIKit.h>
#import <SDCXCoordination/SDCXScrollCoordination.h>

NS_ASSUME_NONNULL_BEGIN

@interface RNPagerScrollView : UIScrollView <SDCXGestureClaimParticipant>

@property (nonatomic, assign) BOOL horizontal;
@property (nonatomic, assign) BOOL overdragEnabled;

@end

NS_ASSUME_NONNULL_END
