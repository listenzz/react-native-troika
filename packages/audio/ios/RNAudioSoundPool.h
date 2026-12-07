#import <Foundation/Foundation.h>

@class RNAudioSessionManager;

NS_ASSUME_NONNULL_BEGIN

@interface RNAudioSoundPool : NSObject

- (instancetype)initWithSessionManager:(RNAudioSessionManager *)sessionManager;

- (void)loadSoundId:(NSString *)soundId
			 source:(NSDictionary *)source
			options:(NSDictionary * _Nullable)options
		 completion:(void (^)(NSError * _Nullable error))completion;

- (NSInteger)playSoundId:(NSString *)soundId
				  volume:(double)volume
					rate:(double)rate
					loop:(BOOL)loop;

- (void)stopSoundId:(NSString *)soundId streamId:(NSInteger)streamId;
- (void)unloadSoundId:(NSString *)soundId;
- (void)unloadAll;

@end

NS_ASSUME_NONNULL_END
