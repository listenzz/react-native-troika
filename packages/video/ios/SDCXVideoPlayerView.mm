#import "SDCXVideoPlayerView.h"

@implementation SDCXVideoPlayerView

+ (Class)layerClass {
	return [AVPlayerLayer class];
}

- (AVPlayerLayer *)playerLayer {
	return (AVPlayerLayer *)self.layer;
}

@end
