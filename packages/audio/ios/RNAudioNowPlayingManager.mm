#import "RNAudioNowPlayingManager.h"
#import "RNAudioPlayerInstance.h"
#import "RNAudioUtils.h"

#import <ImageIO/ImageIO.h>
#import <MediaPlayer/MediaPlayer.h>
#import <UIKit/UIKit.h>

static const NSUInteger kRNAudioMaxArtworkBytes = 10 * 1024 * 1024; // 10 MB

@implementation RNAudioNowPlayingManager {
	RNAudioRemoteCommandCallback _remoteCallback;
	__weak RNAudioPlayerInstance *_boundPlayer;
	NSString *_activePlayerId;

	NSString *_title;
	NSString *_artist;
	NSString *_album;
	NSString *_artworkUri;
	BOOL _hasExplicitDuration;
	double _explicitDuration;

	NSSet<NSString *> *_capabilities;
	double _skipInterval;
	BOOL _autoHandleCommands;

	MPMediaItemArtwork *_cachedArtwork;
	NSString *_cachedArtworkKey;
	NSURLSessionDataTask *_artworkTask;
	NSMutableArray<NSDictionary<NSString *, id> *> *_registeredTargets;
	BOOL _invalidated;

	BOOL _lastSyncedPlaying;
	double _lastSyncedRate;
	double _lastSyncedDuration;
	double _lastSyncedTime;
	CFAbsoluteTime _lastSyncWallTime;
}

- (instancetype)initWithRemoteCommandCallback:(RNAudioRemoteCommandCallback)callback {
	if (self = [super init]) {
		_remoteCallback = [callback copy];
		_skipInterval = 15.0;
		_autoHandleCommands = YES;
		_registeredTargets = [NSMutableArray array];
	}
	return self;
}

- (void)dealloc {
	[self invalidate];
}

- (NSString *)activePlayerId {
	return _activePlayerId;
}

- (void)setNowPlayingForPlayer:(RNAudioPlayerInstance *)player
					  metadata:(NSDictionary *)metadata
					   options:(NSDictionary *)options {
	if (_invalidated || !player) {
		return;
	}

	_boundPlayer = player;
	_activePlayerId = [player.playerId copy];
	_title = [RNAudioOptionString(metadata, @"title") copy] ?: @"";
	_artist = [RNAudioOptionString(metadata, @"artist") copy] ?: @"";
	_album = [RNAudioOptionString(metadata, @"album") copy] ?: @"";
	NSString *rawArtwork = RNAudioOptionString(metadata, @"artwork");
	_artworkUri = rawArtwork ? [rawArtwork stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]] : @"";

	id durVal = metadata[@"duration"];
	if (durVal != nil && durVal != [NSNull null] && [durVal respondsToSelector:@selector(doubleValue)]) {
		double d = [durVal doubleValue];
		_hasExplicitDuration = isfinite(d) && d > 0.0;
		_explicitDuration = _hasExplicitDuration ? d : 0.0;
	} else {
		_hasExplicitDuration = NO;
		_explicitDuration = 0.0;
	}

	NSArray *caps = [options[@"capabilities"] isKindOfClass:[NSArray class]]
		? options[@"capabilities"]
		: @[ @"play", @"pause", @"togglePlayPause", @"seek" ];
	NSMutableSet<NSString *> *capSet = [NSMutableSet set];
	for (id item in caps) {
		if ([item isKindOfClass:[NSString class]]) {
			[capSet addObject:(NSString *)item];
		}
	}
	_capabilities = [capSet copy];
	_skipInterval = fmax(1.0, fmin(300.0, RNAudioOptionDouble(options, @"skipInterval", 15.0)));
	_autoHandleCommands = RNAudioOptionBool(options, @"autoHandleCommands", YES);

	[self configureRemoteCommands];
	_lastSyncWallTime = 0;
	_lastSyncedTime = -1;
	[self updateNowPlayingInfoForPlayer:player];
	[self loadArtworkIfNeeded];
}

- (void)syncWithPlayer:(RNAudioPlayerInstance *)player {
	if (_invalidated || !player || ![player.playerId isEqualToString:_activePlayerId]) {
		return;
	}
	_boundPlayer = player;
	double duration = _hasExplicitDuration ? _explicitDuration : player.duration;
	BOOL stateChanged = (player.isPlaying != _lastSyncedPlaying)
		|| (fabs(player.rate - _lastSyncedRate) > 0.001)
		|| (fabs(duration - _lastSyncedDuration) > 0.5);

	CFAbsoluteTime now = CFAbsoluteTimeGetCurrent();
	double expectedTime = _lastSyncedTime;
	if (_lastSyncedTime >= 0 && _lastSyncedPlaying && _lastSyncWallTime > 0) {
		expectedTime += (now - _lastSyncWallTime) * _lastSyncedRate;
	}
	BOOL jumped = (_lastSyncedTime < 0) || (fabs(player.currentTime - expectedTime) > 1.25);

	if (stateChanged || jumped) {
		[self updateNowPlayingInfoForPlayer:player];
	}
}

- (void)clearIfOwnedByPlayerId:(NSString *)playerId {
	if (_activePlayerId && [playerId isEqualToString:_activePlayerId]) {
		[self clear];
	}
}

- (void)clear {
	[_artworkTask cancel];
	_artworkTask = nil;
	_boundPlayer = nil;
	_activePlayerId = nil;
	_title = nil;
	_artist = nil;
	_album = nil;
	_artworkUri = nil;
	_hasExplicitDuration = NO;
	_explicitDuration = 0.0;
	_capabilities = nil;

	[self teardownRemoteCommands];
	[MPNowPlayingInfoCenter defaultCenter].nowPlayingInfo = nil;
}

- (void)invalidate {
	if (_invalidated) {
		return;
	}
	_invalidated = YES;
	[self clear];
	_cachedArtwork = nil;
	_cachedArtworkKey = nil;
	_remoteCallback = nil;
}

- (void)updateNowPlayingInfoForPlayer:(RNAudioPlayerInstance *)player {
	NSMutableDictionary<NSString *, id> *info = [NSMutableDictionary dictionary];
	if (_title.length > 0) {
		info[MPMediaItemPropertyTitle] = _title;
	}
	if (_artist.length > 0) {
		info[MPMediaItemPropertyArtist] = _artist;
	}
	if (_album.length > 0) {
		info[MPMediaItemPropertyAlbumTitle] = _album;
	}
	double duration = _hasExplicitDuration ? _explicitDuration : player.duration;
	if (duration > 0.0) {
		info[MPMediaItemPropertyPlaybackDuration] = @(duration);
	}
	info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = @(fmax(0.0, player.currentTime));
	info[MPNowPlayingInfoPropertyPlaybackRate] = @(player.isPlaying ? player.rate : 0.0);
	info[MPNowPlayingInfoPropertyDefaultPlaybackRate] = @(player.rate);

	if (_cachedArtwork != nil && [_cachedArtworkKey isEqualToString:_artworkUri]) {
		info[MPMediaItemPropertyArtwork] = _cachedArtwork;
	}

	[MPNowPlayingInfoCenter defaultCenter].nowPlayingInfo = info;
	_lastSyncedPlaying = player.isPlaying;
	_lastSyncedRate = player.rate;
	_lastSyncedDuration = duration;
	_lastSyncedTime = fmax(0.0, player.currentTime);
	_lastSyncWallTime = CFAbsoluteTimeGetCurrent();
}

- (void)loadArtworkIfNeeded {
	[_artworkTask cancel];
	_artworkTask = nil;

	if (_artworkUri.length == 0) {
		_cachedArtwork = nil;
		_cachedArtworkKey = nil;
		return;
	}
	if ([_cachedArtworkKey isEqualToString:_artworkUri] && _cachedArtwork != nil) {
		return;
	}

	NSString *targetKey = [_artworkUri copy];
	__weak RNAudioNowPlayingManager *weakSelf = self;

	if (RNAudioHasSchemePrefix(targetKey, @"http://") || RNAudioHasSchemePrefix(targetKey, @"https://")) {
		NSURL *url = [NSURL URLWithString:targetKey];
		if (!url) {
			return;
		}
		_artworkTask = [[NSURLSession sharedSession] dataTaskWithURL:url
												   completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
			if (error || data.length == 0 || data.length > kRNAudioMaxArtworkBytes) {
				return;
			}
			if ([response isKindOfClass:[NSHTTPURLResponse class]]) {
				NSInteger code = ((NSHTTPURLResponse *)response).statusCode;
				if (code < 200 || code >= 300) {
					return;
				}
			}
			UIImage *image = [RNAudioNowPlayingManager downsampledImageFromData:data maxDimension:512.0];
			if (!image) {
				return;
			}
			dispatch_async(dispatch_get_main_queue(), ^{
				__strong RNAudioNowPlayingManager *strongSelf = weakSelf;
				if (!strongSelf || strongSelf->_invalidated || ![strongSelf->_artworkUri isEqualToString:targetKey]) {
					return;
				}
				strongSelf->_cachedArtworkKey = targetKey;
				strongSelf->_cachedArtwork = [[MPMediaItemArtwork alloc] initWithBoundsSize:image.size
																			 requestHandler:^UIImage * _Nonnull(CGSize size) {
					return image;
				}];
				if (strongSelf->_boundPlayer) {
					[strongSelf updateNowPlayingInfoForPlayer:strongSelf->_boundPlayer];
				}
			});
		}];
		[_artworkTask resume];
	} else {
		NSString *path = RNAudioNormalizeFilePath(targetKey);
		if (!path.length) {
			return;
		}
		dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
			NSDictionary *attrs = [[NSFileManager defaultManager] attributesOfItemAtPath:path error:nil];
			if ([attrs fileSize] == 0 || [attrs fileSize] > kRNAudioMaxArtworkBytes) {
				return;
			}
			NSData *data = [NSData dataWithContentsOfFile:path options:NSDataReadingMappedIfSafe error:nil];
			UIImage *image = data ? [RNAudioNowPlayingManager downsampledImageFromData:data maxDimension:512.0] : nil;
			if (!image) {
				return;
			}
			dispatch_async(dispatch_get_main_queue(), ^{
				__strong RNAudioNowPlayingManager *strongSelf = weakSelf;
				if (!strongSelf || strongSelf->_invalidated || ![strongSelf->_artworkUri isEqualToString:targetKey]) {
					return;
				}
				strongSelf->_cachedArtworkKey = targetKey;
				strongSelf->_cachedArtwork = [[MPMediaItemArtwork alloc] initWithBoundsSize:image.size
																			 requestHandler:^UIImage * _Nonnull(CGSize size) {
					return image;
				}];
				if (strongSelf->_boundPlayer) {
					[strongSelf updateNowPlayingInfoForPlayer:strongSelf->_boundPlayer];
				}
			});
		});
	}
}

+ (UIImage * _Nullable)downsampledImageFromData:(NSData *)data maxDimension:(CGFloat)maxDimension {
	if (data.length == 0) {
		return nil;
	}
	NSDictionary *sourceOpts = @{
		(id)kCGImageSourceShouldCache: @NO,
	};
	CGImageSourceRef source = CGImageSourceCreateWithData((__bridge CFDataRef)data, (__bridge CFDictionaryRef)sourceOpts);
	if (!source) {
		return nil;
	}
	NSDictionary *thumbOpts = @{
		(id)kCGImageSourceCreateThumbnailFromImageAlways: @YES,
		(id)kCGImageSourceShouldCacheImmediately: @YES,
		(id)kCGImageSourceCreateThumbnailWithTransform: @YES,
		(id)kCGImageSourceThumbnailMaxPixelSize: @(maxDimension),
	};
	CGImageRef thumb = CGImageSourceCreateThumbnailAtIndex(source, 0, (__bridge CFDictionaryRef)thumbOpts);
	CFRelease(source);
	if (!thumb) {
		return nil;
	}
	UIImage *image = [UIImage imageWithCGImage:thumb];
	CGImageRelease(thumb);
	return image;
}

#pragma mark - MPRemoteCommandCenter

- (void)registerCommand:(MPRemoteCommand *)cmd
				handler:(MPRemoteCommandHandlerStatus (^)(MPRemoteCommandEvent *event))handler {
	cmd.enabled = YES;
	id token = [cmd addTargetWithHandler:handler];
	if (token) {
		[_registeredTargets addObject:@{ @"command": cmd, @"target": token }];
	}
}

- (void)configureRemoteCommands {
	[self teardownRemoteCommands];

	MPRemoteCommandCenter *center = [MPRemoteCommandCenter sharedCommandCenter];
	__weak RNAudioNowPlayingManager *weakSelf = self;

	if ([_capabilities containsObject:@"play"]) {
		[self registerCommand:center.playCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *event) {
			__strong RNAudioNowPlayingManager *strongSelf = weakSelf;
			return strongSelf ? [strongSelf handleRemote:@"play" position:-1 interval:0] : MPRemoteCommandHandlerStatusCommandFailed;
		}];
	}

	if ([_capabilities containsObject:@"pause"]) {
		[self registerCommand:center.pauseCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *event) {
			__strong RNAudioNowPlayingManager *strongSelf = weakSelf;
			return strongSelf ? [strongSelf handleRemote:@"pause" position:-1 interval:0] : MPRemoteCommandHandlerStatusCommandFailed;
		}];
	}

	if ([_capabilities containsObject:@"togglePlayPause"]) {
		[self registerCommand:center.togglePlayPauseCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *event) {
			__strong RNAudioNowPlayingManager *strongSelf = weakSelf;
			return strongSelf ? [strongSelf handleRemote:@"togglePlayPause" position:-1 interval:0] : MPRemoteCommandHandlerStatusCommandFailed;
		}];
	}

	if ([_capabilities containsObject:@"stop"]) {
		[self registerCommand:center.stopCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *event) {
			__strong RNAudioNowPlayingManager *strongSelf = weakSelf;
			return strongSelf ? [strongSelf handleRemote:@"stop" position:-1 interval:0] : MPRemoteCommandHandlerStatusCommandFailed;
		}];
	}

	if ([_capabilities containsObject:@"next"]) {
		[self registerCommand:center.nextTrackCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *event) {
			__strong RNAudioNowPlayingManager *strongSelf = weakSelf;
			return strongSelf ? [strongSelf handleRemote:@"next" position:-1 interval:0] : MPRemoteCommandHandlerStatusCommandFailed;
		}];
	}

	if ([_capabilities containsObject:@"previous"]) {
		[self registerCommand:center.previousTrackCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *event) {
			__strong RNAudioNowPlayingManager *strongSelf = weakSelf;
			return strongSelf ? [strongSelf handleRemote:@"previous" position:-1 interval:0] : MPRemoteCommandHandlerStatusCommandFailed;
		}];
	}

	if ([_capabilities containsObject:@"seek"]) {
		[self registerCommand:center.changePlaybackPositionCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *event) {
			__strong RNAudioNowPlayingManager *strongSelf = weakSelf;
			if (!strongSelf) {
				return MPRemoteCommandHandlerStatusCommandFailed;
			}
			MPChangePlaybackPositionCommandEvent *posEvent = (MPChangePlaybackPositionCommandEvent *)event;
			return [strongSelf handleRemote:@"seek" position:posEvent.positionTime interval:0];
		}];
	}

	if ([_capabilities containsObject:@"skipForward"]) {
		center.skipForwardCommand.preferredIntervals = @[ @(_skipInterval) ];
		[self registerCommand:center.skipForwardCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *event) {
			__strong RNAudioNowPlayingManager *strongSelf = weakSelf;
			if (!strongSelf) {
				return MPRemoteCommandHandlerStatusCommandFailed;
			}
			MPSkipIntervalCommandEvent *skipEvent = (MPSkipIntervalCommandEvent *)event;
			double interval = skipEvent.interval > 0 ? skipEvent.interval : strongSelf->_skipInterval;
			return [strongSelf handleRemote:@"skipForward" position:-1 interval:interval];
		}];
	}

	if ([_capabilities containsObject:@"skipBackward"]) {
		center.skipBackwardCommand.preferredIntervals = @[ @(_skipInterval) ];
		[self registerCommand:center.skipBackwardCommand handler:^MPRemoteCommandHandlerStatus(MPRemoteCommandEvent *event) {
			__strong RNAudioNowPlayingManager *strongSelf = weakSelf;
			if (!strongSelf) {
				return MPRemoteCommandHandlerStatusCommandFailed;
			}
			MPSkipIntervalCommandEvent *skipEvent = (MPSkipIntervalCommandEvent *)event;
			double interval = skipEvent.interval > 0 ? skipEvent.interval : strongSelf->_skipInterval;
			return [strongSelf handleRemote:@"skipBackward" position:-1 interval:interval];
		}];
	}
}

- (void)teardownRemoteCommands {
	if (_registeredTargets.count == 0) {
		return;
	}
	for (NSDictionary<NSString *, id> *entry in _registeredTargets) {
		MPRemoteCommand *cmd = entry[@"command"];
		id target = entry[@"target"];
		if (cmd && target) {
			[cmd removeTarget:target];
			cmd.enabled = NO;
		}
	}
	[_registeredTargets removeAllObjects];
}

- (MPRemoteCommandHandlerStatus)handleRemote:(NSString *)command
									position:(double)position
									interval:(double)interval {
	if (_invalidated || !_activePlayerId) {
		return MPRemoteCommandHandlerStatusNoActionableNowPlayingItem;
	}

	RNAudioPlayerInstance *player = _boundPlayer;
	if (_autoHandleCommands && player) {
		if ([command isEqualToString:@"play"]) {
			[player playWithError:nil];
		} else if ([command isEqualToString:@"pause"]) {
			[player pause];
		} else if ([command isEqualToString:@"togglePlayPause"]) {
			if (player.isPlaying) {
				[player pause];
			} else {
				[player playWithError:nil];
			}
		} else if ([command isEqualToString:@"stop"]) {
			[player stop];
		} else if ([command isEqualToString:@"seek"] && position >= 0.0) {
			[player seekToSeconds:position completion:nil];
		} else if ([command isEqualToString:@"skipForward"] && interval > 0.0) {
			[player seekToSeconds:player.currentTime + interval completion:nil];
		} else if ([command isEqualToString:@"skipBackward"] && interval > 0.0) {
			[player seekToSeconds:fmax(0.0, player.currentTime - interval) completion:nil];
		}
	}

	if (_remoteCallback) {
		_remoteCallback(_activePlayerId, command, position, interval);
	}
	return MPRemoteCommandHandlerStatusSuccess;
}

@end
