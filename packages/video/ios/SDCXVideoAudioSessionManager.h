#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

typedef NS_ENUM(NSInteger, SDCXVideoAudioPolicy) {
	SDCXVideoAudioPolicyDisabled = 0,
	SDCXVideoAudioPolicyAmbient = 1,
	SDCXVideoAudioPolicyPlaybackMix = 2,
	SDCXVideoAudioPolicyPlaybackDuck = 3,
	SDCXVideoAudioPolicySoloAmbient = 4,
	SDCXVideoAudioPolicyPlaybackExclusive = 5,
};

@interface SDCXVideoAudioSessionManager : NSObject

+ (instancetype)sharedManager;

- (void)setPolicy:(SDCXVideoAudioPolicy)policy forOwner:(id)owner;
- (void)removeOwner:(id)owner;
- (void)handleInterruptionBeganForOwner:(id)owner;

@end

NS_ASSUME_NONNULL_END
