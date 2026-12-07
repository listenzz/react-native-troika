#import <Foundation/Foundation.h>

@class RNAudioPlayerInstance;

NS_ASSUME_NONNULL_BEGIN

typedef void (^RNAudioRemoteCommandCallback)(
	NSString *playerId,
	NSString *command,
	double position,
	double interval
);

@interface RNAudioNowPlayingManager : NSObject

@property (nonatomic, readonly, copy, nullable) NSString *activePlayerId;

- (instancetype)initWithRemoteCommandCallback:(RNAudioRemoteCommandCallback)callback;

- (void)setNowPlayingForPlayer:(RNAudioPlayerInstance *)player
					  metadata:(NSDictionary *)metadata
					   options:(NSDictionary * _Nullable)options;
- (void)syncWithPlayer:(RNAudioPlayerInstance *)player;
- (void)clearIfOwnedByPlayerId:(NSString *)playerId;
- (void)clear;
- (void)invalidate;

@end

NS_ASSUME_NONNULL_END
