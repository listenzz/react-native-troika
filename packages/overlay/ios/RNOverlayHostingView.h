#import <React/RCTSurfaceHostingView.h>

NS_ASSUME_NONNULL_BEGIN

@interface RNOverlayHostingView : RCTSurfaceHostingView

- (instancetype)initWithSurface:(id<RCTSurfaceProtocol>)surface;

@property (nonatomic, assign) BOOL passThroughTouches;

@end

NS_ASSUME_NONNULL_END
