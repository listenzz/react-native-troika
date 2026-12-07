#import <Foundation/Foundation.h>

@class RNAudioSessionManager;

NS_ASSUME_NONNULL_BEGIN

typedef void (^RNAudioPlayerStatusCallback)(NSDictionary<NSString *, id> *status);

@interface RNAudioPlayerInstance : NSObject

@property (nonatomic, readonly, copy) NSString *playerId;
@property (nonatomic, readonly) BOOL isPlaying;
@property (nonatomic, readonly) BOOL isLoaded;
@property (nonatomic, readonly) double currentTime;
@property (nonatomic, readonly) double duration;
@property (nonatomic, readonly) double rate;
@property (nonatomic, readonly) BOOL playInBackground;

- (instancetype)initWithPlayerId:(NSString *)playerId
				  sessionManager:(RNAudioSessionManager *)sessionManager
						 options:(NSDictionary * _Nullable)options
				  statusCallback:(RNAudioPlayerStatusCallback)statusCallback;

- (BOOL)loadSource:(NSDictionary * _Nullable)source
		   options:(NSDictionary * _Nullable)options
		requireUri:(BOOL)requireUri
			 error:(NSError * _Nullable * _Nullable)error;
- (BOOL)playWithError:(NSError * _Nullable * _Nullable)error;
- (void)pause;
- (void)stop;
- (void)seekToSeconds:(double)seconds completion:(void (^ _Nullable)(void))completion;
- (void)setVolume:(double)volume;
- (void)setMuted:(BOOL)muted;
- (void)setRate:(double)rate preservesPitch:(BOOL)preservesPitch;
- (void)setLoop:(BOOL)loop;

- (void)handleAppDidEnterBackground;
- (void)handleAppWillEnterForeground;
- (void)handleInterruptionBegan;
- (void)handleInterruptionEndedWithShouldResume:(BOOL)shouldResume autoResume:(BOOL)autoResume;
- (void)handleBecomingNoisy;

- (NSDictionary<NSString *, id> *)statusDictionary;
- (void)releasePlayer;

@end

NS_ASSUME_NONNULL_END
