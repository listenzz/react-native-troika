#import "SDCXVideoComponentView.h"

#import <AVFoundation/AVFoundation.h>
#import <CoreMedia/CoreMedia.h>
#import <QuartzCore/QuartzCore.h>

#import <react/renderer/components/sdcxvideo/ComponentDescriptors.h>
#import <react/renderer/components/sdcxvideo/EventEmitters.h>
#import <react/renderer/components/sdcxvideo/Props.h>
#import <react/renderer/components/sdcxvideo/RCTComponentViewHelpers.h>

#import <React/RCTConversions.h>

#include <cmath>

#import "SDCXVideoAudioSessionManager.h"
#import "SDCXVideoPlayerView.h"

using namespace facebook::react;

static void *kSDCXVideoPlayerItemStatusContext = &kSDCXVideoPlayerItemStatusContext;
static void *kSDCXVideoPlayerItemBufferEmptyContext = &kSDCXVideoPlayerItemBufferEmptyContext;
static void *kSDCXVideoPlayerItemLikelyToKeepUpContext = &kSDCXVideoPlayerItemLikelyToKeepUpContext;
static void *kSDCXVideoPlayerItemBufferFullContext = &kSDCXVideoPlayerItemBufferFullContext;
static void *kSDCXVideoPlayerItemPresentationSizeContext = &kSDCXVideoPlayerItemPresentationSizeContext;
static void *kSDCXVideoPlayerTimeControlStatusContext = &kSDCXVideoPlayerTimeControlStatusContext;
static void *kSDCXVideoPlayerLayerReadyContext = &kSDCXVideoPlayerLayerReadyContext;

@interface SDCXVideoComponentView () <RCTSDCXVideoViewViewProtocol>
@end

@implementation SDCXVideoComponentView {
	SDCXVideoPlayerView *_playerView;
	AVPlayer *_player;
	AVPlayerItem *_playerItem;
	id _timeObserver;

	BOOL _observingPlayer;
	BOOL _observingPlayerItem;
	BOOL _observingPlayerLayer;

	// Props state (single source of truth from React)
	NSString *_sourceUri;
	NSString *_sourceType;
	NSDictionary<NSString *, NSString *> *_sourceHeaders;
	BOOL _pausedProp;
	BOOL _muted;
	float _volume;
	float _rate;
	BOOL _repeat;
	AVLayerVideoGravity _videoGravity;
	double _progressUpdateIntervalMs;
	BOOL _playInBackground;
	SDCXVideoViewIgnoreSilentSwitch _ignoreSilentSwitch;
	SDCXVideoViewMixWithOthers _mixWithOthers;
	BOOL _disableAudioSessionManagement;
	BOOL _allowsExternalPlayback;

	// Runtime state
	NSInteger _loadGeneration;
	NSInteger _seekGeneration;
	BOOL _hasEmittedLoad;
	BOOL _hasEmittedReadyForDisplay;
	BOOL _isReadyToPlay;
	BOOL _reachedEnd;
	BOOL _isSeeking;
	BOOL _lastReportedPlaying;
	BOOL _lastReportedSeeking;
	BOOL _lastReportedBuffering;
	BOOL _hasPendingSeek;
	double _pendingSeekSeconds;
	double _pendingSeekTolerance;
	BOOL _isInBackground;
	BOOL _pausedByInterruption;
	BOOL _pausedByExternalInterruption;
	BOOL _isDestroyed;
}

+ (void)load {
	[super load];
}

+ (ComponentDescriptorProvider)componentDescriptorProvider {
	return concreteComponentDescriptorProvider<SDCXVideoViewComponentDescriptor>();
}

+ (BOOL)shouldBeRecycled {
	return NO;
}

- (instancetype)initWithFrame:(CGRect)frame {
	if (self = [super initWithFrame:frame]) {
		static const auto defaultProps = std::make_shared<const SDCXVideoViewProps>();
		_props = defaultProps;

		_pausedProp = NO;
		_muted = NO;
		_volume = 1.0f;
		_rate = 1.0f;
		_repeat = NO;
		_videoGravity = AVLayerVideoGravityResizeAspect;
		_progressUpdateIntervalMs = 250.0;
		_playInBackground = NO;
		_ignoreSilentSwitch = SDCXVideoViewIgnoreSilentSwitch::Ignore;
		_mixWithOthers = SDCXVideoViewMixWithOthers::Exclusive;
		_disableAudioSessionManagement = NO;
		_allowsExternalPlayback = NO;

		_loadGeneration = 0;
		_seekGeneration = 0;
		_hasEmittedLoad = NO;
		_hasEmittedReadyForDisplay = NO;
		_isReadyToPlay = NO;
		_reachedEnd = NO;
		_isSeeking = NO;
		_lastReportedPlaying = NO;
		_lastReportedSeeking = NO;
		_lastReportedBuffering = NO;
		_hasPendingSeek = NO;
		_pendingSeekSeconds = 0;
		_pendingSeekTolerance = 0;
		_isInBackground = (UIApplication.sharedApplication.applicationState == UIApplicationStateBackground);
		_pausedByInterruption = NO;
		_pausedByExternalInterruption = NO;
		_isDestroyed = NO;

		_playerView = [[SDCXVideoPlayerView alloc] initWithFrame:self.bounds];
		_playerView.clipsToBounds = YES;
		_playerView.backgroundColor = UIColor.clearColor;
		_playerView.playerLayer.videoGravity = _videoGravity;
		[self addSubview:_playerView];

		[_playerView.playerLayer addObserver:self
								  forKeyPath:@"readyForDisplay"
									 options:NSKeyValueObservingOptionNew
									 context:kSDCXVideoPlayerLayerReadyContext];
		_observingPlayerLayer = YES;

		NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
		[center addObserver:self
				   selector:@selector(handleApplicationDidEnterBackground:)
					   name:UIApplicationDidEnterBackgroundNotification
					 object:nil];
		[center addObserver:self
				   selector:@selector(handleApplicationWillEnterForeground:)
					   name:UIApplicationWillEnterForegroundNotification
					 object:nil];
		[center addObserver:self
				   selector:@selector(handleApplicationDidBecomeActive:)
					   name:UIApplicationDidBecomeActiveNotification
					 object:nil];
		[center addObserver:self
				   selector:@selector(handleAudioSessionInterruption:)
					   name:AVAudioSessionInterruptionNotification
					 object:nil];
		[center addObserver:self
				   selector:@selector(handleAudioRouteChange:)
					   name:AVAudioSessionRouteChangeNotification
					 object:nil];
	}
	return self;
}

- (void)invalidate {
	[self cleanupResources];
	[super invalidate];
}

- (void)dealloc {
	[self cleanupResources];
}

- (void)cleanupResources {
	if (_isDestroyed) {
		return;
	}
	_isDestroyed = YES;
	_loadGeneration += 1;
	_seekGeneration += 1;

	[NSNotificationCenter.defaultCenter removeObserver:self];
	[self detachCurrentPlayerItem];
	[self detachPlayer];

	if (_observingPlayerLayer && _playerView.playerLayer) {
		[_playerView.playerLayer removeObserver:self
									 forKeyPath:@"readyForDisplay"
										context:kSDCXVideoPlayerLayerReadyContext];
		_observingPlayerLayer = NO;
	}

	_playerView.playerLayer.player = nil;
	[[SDCXVideoAudioSessionManager sharedManager] removeOwner:self];
}

#pragma mark - Layout

- (void)layoutSubviews {
	[super layoutSubviews];
	if (!CGRectEqualToRect(_playerView.frame, self.bounds)) {
		[CATransaction begin];
		[CATransaction setDisableActions:YES];
		_playerView.frame = self.bounds;
		[CATransaction commit];
	}
}

#pragma mark - Fabric Props & Commands

- (const SDCXVideoViewEventEmitter &)eventEmitter {
	return static_cast<const SDCXVideoViewEventEmitter &>(*_eventEmitter);
}

+ (AVLayerVideoGravity)videoGravityFromResizeMode:(SDCXVideoViewResizeMode)mode {
	switch (mode) {
		case SDCXVideoViewResizeMode::Cover:
			return AVLayerVideoGravityResizeAspectFill;
		case SDCXVideoViewResizeMode::Stretch:
			return AVLayerVideoGravityResize;
		case SDCXVideoViewResizeMode::Contain:
		default:
			return AVLayerVideoGravityResizeAspect;
	}
}

+ (nullable NSDictionary<NSString *, NSString *> *)headersDictionaryFromVector:
	(const std::vector<SDCXVideoViewSourceHeadersStruct> &)headers {
	if (headers.empty()) {
		return nil;
	}
	NSMutableDictionary<NSString *, NSString *> *dict =
		[NSMutableDictionary dictionaryWithCapacity:headers.size()];
	for (const auto &entry : headers) {
		NSString *name = RCTNSStringFromStringNilIfEmpty(entry.name);
		NSString *value = RCTNSStringFromString(entry.value);
		if (name.length > 0 && value != nil) {
			dict[name] = value;
		}
	}
	return dict.count > 0 ? [dict copy] : nil;
}

+ (BOOL)headersEqual:(const std::vector<SDCXVideoViewSourceHeadersStruct> &)lhs
				  to:(const std::vector<SDCXVideoViewSourceHeadersStruct> &)rhs {
	if (lhs.size() != rhs.size()) {
		return NO;
	}
	for (size_t i = 0; i < lhs.size(); i++) {
		if (lhs[i].name != rhs[i].name || lhs[i].value != rhs[i].value) {
			return NO;
		}
	}
	return YES;
}

+ (nullable NSString *)mimeTypeOverrideFromSourceType:(nullable NSString *)sourceType {
	if (sourceType.length == 0) {
		return nil;
	}
	NSString *lower = sourceType.lowercaseString;
	if ([lower containsString:@"hls"] || [lower containsString:@"m3u8"] || [lower containsString:@"mpegurl"]) {
		return @"application/vnd.apple.mpegurl";
	}
	if ([lower isEqualToString:@"mp4"] || [lower isEqualToString:@"m4v"]) {
		return @"video/mp4";
	}
	if ([lower isEqualToString:@"mov"] || [lower isEqualToString:@"quicktime"]) {
		return @"video/quicktime";
	}
	if ([lower containsString:@"/"]) {
		return sourceType;
	}
	return nil;
}

- (void)updateProps:(const Props::Shared &)props oldProps:(const Props::Shared &)oldProps {
	const auto &oldViewProps = *std::static_pointer_cast<const SDCXVideoViewProps>(_props);
	const auto &newViewProps = *std::static_pointer_cast<const SDCXVideoViewProps>(props);

	BOOL isFirstProps = (oldProps == nullptr);
	BOOL sourceChanged = isFirstProps ||
		(oldViewProps.sourceUri != newViewProps.sourceUri) ||
		(oldViewProps.sourceType != newViewProps.sourceType) ||
		![SDCXVideoComponentView headersEqual:oldViewProps.sourceHeaders
										   to:newViewProps.sourceHeaders];

	if (sourceChanged) {
		_sourceUri = RCTNSStringFromStringNilIfEmpty(newViewProps.sourceUri);
		_sourceType = RCTNSStringFromStringNilIfEmpty(newViewProps.sourceType);
		_sourceHeaders = [SDCXVideoComponentView headersDictionaryFromVector:newViewProps.sourceHeaders];
	}

	BOOL pausedPropChanged = isFirstProps || (oldViewProps.paused != newViewProps.paused);
	if (pausedPropChanged) {
		_pausedProp = newViewProps.paused;
		_pausedByExternalInterruption = NO;
	}

	BOOL audioConfigChanged = NO;
	if (isFirstProps || oldViewProps.muted != newViewProps.muted) {
		_muted = newViewProps.muted;
		audioConfigChanged = YES;
	}

	float rawVolume = std::isfinite(newViewProps.volume) ? newViewProps.volume : 1.0f;
	float clampedVolume = MAX(0.0f, MIN(1.0f, rawVolume));
	if (isFirstProps || std::fabs(clampedVolume - _volume) > 0.001f) {
		_volume = clampedVolume;
		audioConfigChanged = YES;
	}

	float rawRate = std::isfinite(newViewProps.rate) ? newViewProps.rate : 1.0f;
	float clampedRate = MAX(0.25f, MIN(4.0f, rawRate));
	BOOL rateChanged = isFirstProps || (std::fabs(clampedRate - _rate) > 0.001f);
	if (rateChanged) {
		_rate = clampedRate;
	}

	if (isFirstProps || oldViewProps.repeat != newViewProps.repeat) {
		_repeat = newViewProps.repeat;
	}

	AVLayerVideoGravity nextGravity =
		[SDCXVideoComponentView videoGravityFromResizeMode:newViewProps.resizeMode];
	if (isFirstProps || ![_videoGravity isEqualToString:nextGravity]) {
		_videoGravity = nextGravity;
		[CATransaction begin];
		[CATransaction setDisableActions:YES];
		_playerView.playerLayer.videoGravity = _videoGravity;
		[CATransaction commit];
	}

	double rawInterval = std::isfinite(newViewProps.progressUpdateInterval)
		? (double)newViewProps.progressUpdateInterval
		: 250.0;
	double clampedInterval = MAX(50.0, MIN(60000.0, rawInterval));
	BOOL intervalChanged = isFirstProps || (std::fabs(clampedInterval - _progressUpdateIntervalMs) > 0.5);
	if (intervalChanged) {
		_progressUpdateIntervalMs = clampedInterval;
	}

	BOOL playInBackgroundChanged =
		isFirstProps || (oldViewProps.playInBackground != newViewProps.playInBackground);
	if (playInBackgroundChanged) {
		_playInBackground = newViewProps.playInBackground;
	}

	if (isFirstProps || oldViewProps.ignoreSilentSwitch != newViewProps.ignoreSilentSwitch) {
		_ignoreSilentSwitch = newViewProps.ignoreSilentSwitch;
		audioConfigChanged = YES;
	}

	if (isFirstProps || oldViewProps.mixWithOthers != newViewProps.mixWithOthers) {
		_mixWithOthers = newViewProps.mixWithOthers;
		audioConfigChanged = YES;
	}

	if (isFirstProps ||
		oldViewProps.disableAudioSessionManagement != newViewProps.disableAudioSessionManagement) {
		_disableAudioSessionManagement = newViewProps.disableAudioSessionManagement;
		audioConfigChanged = YES;
	}

	if (isFirstProps || oldViewProps.allowsExternalPlayback != newViewProps.allowsExternalPlayback) {
		_allowsExternalPlayback = newViewProps.allowsExternalPlayback;
		if (_player) {
			_player.allowsExternalPlayback = _allowsExternalPlayback;
		}
	}

	[super updateProps:props oldProps:oldProps];

	if (sourceChanged) {
		if (_player && intervalChanged) {
			[self installTimeObserver];
		}
		if (_player && rateChanged) {
			if (@available(iOS 16.0, *)) {
				_player.defaultRate = _rate;
			}
		}
		[self loadCurrentSource];
		return;
	}

	if (audioConfigChanged) {
		[self applyAudioSettings];
	}

	if (rateChanged) {
		[self applyPlaybackRate];
	}

	if (intervalChanged && _player) {
		[self installTimeObserver];
	}

	if (playInBackgroundChanged && _isInBackground) {
		if (_playInBackground) {
			_playerView.playerLayer.player = nil;
			if ([self shouldBePlaying]) {
				[self playInternal];
			}
		} else {
			[self pauseInternal];
		}
	}

	if (pausedPropChanged) {
		if (_pausedProp) {
			[self pauseInternal];
		} else {
			[self playInternal];
		}
	}
}

- (void)handleCommand:(const NSString *)commandName args:(const NSArray *)args {
	RCTSDCXVideoViewHandleCommand(self, commandName, args);
}

- (void)seek:(double)time tolerance:(double)tolerance {
	if (_isDestroyed || !std::isfinite(time)) {
		return;
	}
	double safeTime = MAX(0.0, time);
	double safeTolerance = (std::isfinite(tolerance) && tolerance >= 0.0) ? tolerance : 0.0;

	if (!_player || !_playerItem || !_isReadyToPlay) {
		_hasPendingSeek = YES;
		_pendingSeekSeconds = safeTime;
		_pendingSeekTolerance = safeTolerance;
		return;
	}

	[self performSeekToSeconds:safeTime tolerance:safeTolerance];
}

#pragma mark - Source Loading

+ (nullable NSURL *)resolveURLFromUri:(NSString *)uri errorCode:(NSString * _Nullable * _Nullable)errorCode {
	NSString *trimmed = [uri stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
	if (trimmed.length == 0) {
		if (errorCode) {
			*errorCode = @"INVALID_SOURCE";
		}
		return nil;
	}

	NSString *lower = trimmed.lowercaseString;
	if ([lower hasPrefix:@"http://"] || [lower hasPrefix:@"https://"]) {
		NSURL *url = [NSURL URLWithString:trimmed];
		if (!url) {
			NSString *encoded = [trimmed stringByAddingPercentEncodingWithAllowedCharacters:
				NSCharacterSet.URLQueryAllowedCharacterSet];
			url = encoded ? [NSURL URLWithString:encoded] : nil;
		}
		if (!url || url.host.length == 0) {
			if (errorCode) {
				*errorCode = @"INVALID_SOURCE";
			}
			return nil;
		}
		return url;
	}

	if ([lower hasPrefix:@"file://"]) {
		NSURL *url = [NSURL URLWithString:trimmed];
		if (!url || !url.isFileURL || url.path.length == 0) {
			NSString *rawPath = [trimmed substringFromIndex:7];
			if ([rawPath.lowercaseString hasPrefix:@"localhost/"]) {
				rawPath = [rawPath substringFromIndex:9];
			}
			NSString *decoded = rawPath.stringByRemovingPercentEncoding ?: rawPath;
			url = decoded.length > 0 ? [NSURL fileURLWithPath:decoded] : nil;
		}
		if (!url || url.path.length == 0) {
			if (errorCode) {
				*errorCode = @"INVALID_SOURCE";
			}
			return nil;
		}
		BOOL isDirectory = NO;
		if (![NSFileManager.defaultManager fileExistsAtPath:url.path isDirectory:&isDirectory] || isDirectory) {
			if (errorCode) {
				*errorCode = @"IO_ERROR";
			}
			return nil;
		}
		return url;
	}

	if ([trimmed hasPrefix:@"/"]) {
		BOOL isDirectory = NO;
		if (![NSFileManager.defaultManager fileExistsAtPath:trimmed isDirectory:&isDirectory] || isDirectory) {
			if (errorCode) {
				*errorCode = @"IO_ERROR";
			}
			return nil;
		}
		return [NSURL fileURLWithPath:trimmed];
	}

	// Support direct NSBundle resource lookup (e.g. "guide.mov" or "guide")
	NSString *ext = trimmed.pathExtension;
	NSString *baseName = ext.length > 0 ? trimmed.stringByDeletingPathExtension : trimmed;
	NSURL *bundleURL = [NSBundle.mainBundle URLForResource:baseName
											 withExtension:(ext.length > 0 ? ext : nil)];
	if (bundleURL) {
		return bundleURL;
	}

	// Fall back to generic URL parser (e.g., data:, custom schemes)
	NSURL *genericURL = [NSURL URLWithString:trimmed];
	if (genericURL && genericURL.scheme.length > 0) {
		return genericURL;
	}

	if (errorCode) {
		*errorCode = @"INVALID_SOURCE";
	}
	return nil;
}

- (void)loadCurrentSource {
	_loadGeneration += 1;
	_seekGeneration += 1;
	_hasEmittedLoad = NO;
	_hasEmittedReadyForDisplay = NO;
	_isReadyToPlay = NO;
	_reachedEnd = NO;
	_isSeeking = NO;
	_hasPendingSeek = NO;
	_pausedByInterruption = NO;
	_pausedByExternalInterruption = NO;

	[self detachCurrentPlayerItem];
	// Detach player from layer to clear any stale last frame and reset readyForDisplay cleanly.
	_playerView.playerLayer.player = nil;
	if (_player) {
		[_player pause];
		[_player replaceCurrentItemWithPlayerItem:nil];
	}
	[self emitBufferingIfChanged:NO];
	[self emitPlaybackStateIfChanged:NO seeking:NO];

	if (_sourceUri.length == 0) {
		[[SDCXVideoAudioSessionManager sharedManager] removeOwner:self];
		return;
	}

	[self emitLoadStart:_sourceUri];

	NSString *errorCode = nil;
	NSURL *url = [SDCXVideoComponentView resolveURLFromUri:_sourceUri errorCode:&errorCode];
	if (!url) {
		[[SDCXVideoAudioSessionManager sharedManager] removeOwner:self];
		NSString *code = errorCode ?: @"INVALID_SOURCE";
		NSString *message = [code isEqualToString:@"IO_ERROR"]
			? [NSString stringWithFormat:@"Video file not found: %@", _sourceUri]
			: [NSString stringWithFormat:@"Invalid video source URI: %@", _sourceUri];
		[self emitErrorWithCode:code message:message];
		return;
	}

	NSMutableDictionary<NSString *, id> *assetOptions = [NSMutableDictionary dictionary];
	if (_sourceHeaders.count > 0) {
		assetOptions[@"AVURLAssetHTTPHeaderFieldsKey"] = _sourceHeaders;
	}
	if (@available(iOS 17.0, *)) {
		NSString *mimeOverride = [SDCXVideoComponentView mimeTypeOverrideFromSourceType:_sourceType];
		if (mimeOverride.length > 0) {
			assetOptions[AVURLAssetOverrideMIMETypeKey] = mimeOverride;
		}
	}
	AVURLAsset *asset = [AVURLAsset URLAssetWithURL:url options:assetOptions];
	AVPlayerItem *item = [AVPlayerItem playerItemWithAsset:asset];
	item.audioTimePitchAlgorithm = AVAudioTimePitchAlgorithmTimeDomain;

	[self ensurePlayerCreated];
	[self attachPlayerItem:item];

	if (@available(iOS 16.0, *)) {
		_player.defaultRate = _rate;
	}
	[_player replaceCurrentItemWithPlayerItem:item];
	if (!(_isInBackground && _playInBackground)) {
		_playerView.playerLayer.player = _player;
	}
	[self applyAudioSettings];

	if ([self shouldBePlaying]) {
		[self playInternal];
	} else {
		[_player pause];
		[self syncAudioSession];
	}
}

- (void)ensurePlayerCreated {
	if (_player) {
		return;
	}
	_player = [[AVPlayer alloc] init];
	_player.actionAtItemEnd = AVPlayerActionAtItemEndNone;
	_player.allowsExternalPlayback = _allowsExternalPlayback;
	if (@available(iOS 16.0, *)) {
		_player.defaultRate = _rate;
	}
	_player.muted = _muted;
	_player.volume = _volume;

	[_player addObserver:self
			  forKeyPath:@"timeControlStatus"
				 options:NSKeyValueObservingOptionNew
				 context:kSDCXVideoPlayerTimeControlStatusContext];
	_observingPlayer = YES;

	[self installTimeObserver];
}

- (void)detachPlayer {
	if (!_player) {
		return;
	}
	[self removeTimeObserver];
	if (_observingPlayer) {
		[_player removeObserver:self
					 forKeyPath:@"timeControlStatus"
						context:kSDCXVideoPlayerTimeControlStatusContext];
		_observingPlayer = NO;
	}
	[_player pause];
	[_player replaceCurrentItemWithPlayerItem:nil];
	_player = nil;
}

- (void)attachPlayerItem:(AVPlayerItem *)item {
	_playerItem = item;
	[_playerItem addObserver:self
				  forKeyPath:@"status"
					 options:NSKeyValueObservingOptionInitial | NSKeyValueObservingOptionNew
					 context:kSDCXVideoPlayerItemStatusContext];
	[_playerItem addObserver:self
				  forKeyPath:@"playbackBufferEmpty"
					 options:NSKeyValueObservingOptionNew
					 context:kSDCXVideoPlayerItemBufferEmptyContext];
	[_playerItem addObserver:self
				  forKeyPath:@"playbackLikelyToKeepUp"
					 options:NSKeyValueObservingOptionNew
					 context:kSDCXVideoPlayerItemLikelyToKeepUpContext];
	[_playerItem addObserver:self
				  forKeyPath:@"playbackBufferFull"
					 options:NSKeyValueObservingOptionNew
					 context:kSDCXVideoPlayerItemBufferFullContext];
	[_playerItem addObserver:self
				  forKeyPath:@"presentationSize"
					 options:NSKeyValueObservingOptionNew
					 context:kSDCXVideoPlayerItemPresentationSizeContext];
	_observingPlayerItem = YES;

	[NSNotificationCenter.defaultCenter addObserver:self
										   selector:@selector(handlePlayerItemDidPlayToEndTime:)
											   name:AVPlayerItemDidPlayToEndTimeNotification
											 object:_playerItem];
	[NSNotificationCenter.defaultCenter addObserver:self
										   selector:@selector(handlePlayerItemFailedToPlayToEndTime:)
											   name:AVPlayerItemFailedToPlayToEndTimeNotification
											 object:_playerItem];
}

- (void)detachCurrentPlayerItem {
	if (!_playerItem) {
		return;
	}
	[NSNotificationCenter.defaultCenter removeObserver:self
												  name:AVPlayerItemDidPlayToEndTimeNotification
												object:_playerItem];
	[NSNotificationCenter.defaultCenter removeObserver:self
												  name:AVPlayerItemFailedToPlayToEndTimeNotification
												object:_playerItem];
	if (_observingPlayerItem) {
		[_playerItem removeObserver:self
						 forKeyPath:@"status"
							context:kSDCXVideoPlayerItemStatusContext];
		[_playerItem removeObserver:self
						 forKeyPath:@"playbackBufferEmpty"
							context:kSDCXVideoPlayerItemBufferEmptyContext];
		[_playerItem removeObserver:self
						 forKeyPath:@"playbackLikelyToKeepUp"
							context:kSDCXVideoPlayerItemLikelyToKeepUpContext];
		[_playerItem removeObserver:self
						 forKeyPath:@"playbackBufferFull"
							context:kSDCXVideoPlayerItemBufferFullContext];
		[_playerItem removeObserver:self
						 forKeyPath:@"presentationSize"
							context:kSDCXVideoPlayerItemPresentationSizeContext];
		_observingPlayerItem = NO;
	}
	_playerItem = nil;
}

- (void)installTimeObserver {
	[self removeTimeObserver];
	if (!_player) {
		return;
	}
	CMTime interval = CMTimeMakeWithSeconds(_progressUpdateIntervalMs / 1000.0, NSEC_PER_SEC);
	__weak SDCXVideoComponentView *weakSelf = self;
	_timeObserver = [_player addPeriodicTimeObserverForInterval:interval
														  queue:dispatch_get_main_queue()
													 usingBlock:^(CMTime time) {
		__strong SDCXVideoComponentView *strongSelf = weakSelf;
		if (!strongSelf || strongSelf->_isDestroyed || !strongSelf->_isReadyToPlay) {
			return;
		}
		if (strongSelf->_player.timeControlStatus == AVPlayerTimeControlStatusPlaying) {
			[strongSelf emitCurrentProgress];
		}
	}];
}

- (void)removeTimeObserver {
	if (_timeObserver && _player) {
		[_player removeTimeObserver:_timeObserver];
		_timeObserver = nil;
	}
}

#pragma mark - Playback Control & Audio Session

- (BOOL)shouldBePlaying {
	return !_isDestroyed &&
		_playerItem != nil &&
		!_pausedProp &&
		!_pausedByInterruption &&
		!_pausedByExternalInterruption &&
		!_reachedEnd &&
		!(_isInBackground && !_playInBackground);
}

- (void)playInternal {
	if (_isDestroyed || !_player || !_playerItem || _pausedProp ||
		(_isInBackground && !_playInBackground)) {
		return;
	}
	_pausedByInterruption = NO;
	_pausedByExternalInterruption = NO;

	if (_reachedEnd) {
		_reachedEnd = NO;
		[self syncAudioSession];
		__weak SDCXVideoComponentView *weakSelf = self;
		NSInteger gen = _loadGeneration;
		[_player seekToTime:kCMTimeZero
			toleranceBefore:kCMTimeZero
			 toleranceAfter:kCMTimeZero
		  completionHandler:^(BOOL finished) {
			dispatch_async(dispatch_get_main_queue(), ^{
				__strong SDCXVideoComponentView *strongSelf = weakSelf;
				if (!strongSelf || strongSelf->_isDestroyed || strongSelf->_loadGeneration != gen) {
					return;
				}
				if ([strongSelf shouldBePlaying]) {
					[strongSelf syncAudioSession];
					[strongSelf startPlayerAtConfiguredRate];
				}
			});
		}];
		return;
	}

	[self syncAudioSession];
	[self startPlayerAtConfiguredRate];
}

- (void)startPlayerAtConfiguredRate {
	if (!_player) {
		return;
	}
	if (@available(iOS 16.0, *)) {
		_player.defaultRate = _rate;
		[_player play];
	} else {
		[_player play];
		_player.rate = _rate;
	}
}

- (void)pauseInternal {
	_pausedByInterruption = NO;
	if (_player) {
		[_player pause];
	}
	[self syncAudioSession];
	[self emitBufferingIfChanged:NO];
	[self emitPlaybackStateIfChanged:NO seeking:_isSeeking];
}

- (void)applyAudioSettings {
	if (_player) {
		_player.muted = _muted;
		_player.volume = _volume;
	}
	if (_pausedByInterruption && (_disableAudioSessionManagement || _muted || _volume <= 0.001f)) {
		_pausedByInterruption = NO;
		if ([self shouldBePlaying]) {
			[self playInternal];
			return;
		}
	}
	[self syncAudioSession];
}

- (void)applyPlaybackRate {
	if (!_player) {
		return;
	}
	if (@available(iOS 16.0, *)) {
		_player.defaultRate = _rate;
	}
	if ([self shouldBePlaying] && _player.timeControlStatus == AVPlayerTimeControlStatusPlaying) {
		_player.rate = _rate;
	}
}

- (SDCXVideoAudioPolicy)resolvedAudioPolicy {
	if (_disableAudioSessionManagement || ![self shouldBePlaying]) {
		return SDCXVideoAudioPolicyDisabled;
	}
	if (_muted || _volume <= 0.001f) {
		return SDCXVideoAudioPolicyAmbient;
	}
	if (_mixWithOthers == SDCXVideoViewMixWithOthers::Mix) {
		if (_ignoreSilentSwitch == SDCXVideoViewIgnoreSilentSwitch::Obey) {
			return SDCXVideoAudioPolicyAmbient;
		}
		return SDCXVideoAudioPolicyPlaybackMix;
	}
	if (_mixWithOthers == SDCXVideoViewMixWithOthers::Duck) {
		return SDCXVideoAudioPolicyPlaybackDuck;
	}
	if (_ignoreSilentSwitch == SDCXVideoViewIgnoreSilentSwitch::Obey) {
		return SDCXVideoAudioPolicySoloAmbient;
	}
	return SDCXVideoAudioPolicyPlaybackExclusive;
}

- (void)syncAudioSession {
	SDCXVideoAudioPolicy policy = [self resolvedAudioPolicy];
	if (policy == SDCXVideoAudioPolicyDisabled) {
		[[SDCXVideoAudioSessionManager sharedManager] removeOwner:self];
	} else {
		[[SDCXVideoAudioSessionManager sharedManager] setPolicy:policy forOwner:self];
	}
}

- (void)performSeekToSeconds:(double)seconds tolerance:(double)tolerance {
	if (!_player || !_playerItem) {
		return;
	}
	_reachedEnd = NO;
	_seekGeneration += 1;
	NSInteger seekGen = _seekGeneration;
	NSInteger loadGen = _loadGeneration;

	_isSeeking = YES;
	[self emitPlaybackStateIfChanged:(_player.timeControlStatus == AVPlayerTimeControlStatusPlaying)
							 seeking:YES];

	CMTime targetTime = CMTimeMakeWithSeconds(seconds, 1000);
	CMTime tolTime = tolerance <= 0.0001
		? kCMTimeZero
		: CMTimeMakeWithSeconds(tolerance, 1000);

	__weak SDCXVideoComponentView *weakSelf = self;
	[_player seekToTime:targetTime
		toleranceBefore:tolTime
		 toleranceAfter:tolTime
	  completionHandler:^(BOOL finished) {
		dispatch_async(dispatch_get_main_queue(), ^{
			__strong SDCXVideoComponentView *strongSelf = weakSelf;
			if (!strongSelf || strongSelf->_isDestroyed ||
				strongSelf->_loadGeneration != loadGen ||
				strongSelf->_seekGeneration != seekGen) {
				return;
			}
			strongSelf->_isSeeking = NO;
			if ([strongSelf shouldBePlaying] &&
				strongSelf->_player.timeControlStatus != AVPlayerTimeControlStatusPlaying) {
				[strongSelf syncAudioSession];
				[strongSelf startPlayerAtConfiguredRate];
			}
			BOOL playing = (strongSelf->_player.timeControlStatus == AVPlayerTimeControlStatusPlaying);
			[strongSelf emitPlaybackStateIfChanged:playing seeking:NO];
			[strongSelf emitCurrentProgress];
		});
	}];
}

#pragma mark - KVO & Notifications

- (void)observeValueForKeyPath:(NSString *)keyPath
					  ofObject:(id)object
						change:(NSDictionary<NSKeyValueChangeKey, id> *)change
					   context:(void *)context {
	if (context == kSDCXVideoPlayerItemStatusContext) {
		__weak SDCXVideoComponentView *weakSelf = self;
		dispatch_async(dispatch_get_main_queue(), ^{
			__strong SDCXVideoComponentView *strongSelf = weakSelf;
			if (!strongSelf || strongSelf->_isDestroyed || object != strongSelf->_playerItem) return;
			[strongSelf handlePlayerItemStatusChanged];
		});
		return;
	}
	if (context == kSDCXVideoPlayerItemBufferEmptyContext ||
		context == kSDCXVideoPlayerItemLikelyToKeepUpContext ||
		context == kSDCXVideoPlayerItemBufferFullContext) {
		__weak SDCXVideoComponentView *weakSelf = self;
		dispatch_async(dispatch_get_main_queue(), ^{
			__strong SDCXVideoComponentView *strongSelf = weakSelf;
			if (!strongSelf || strongSelf->_isDestroyed || object != strongSelf->_playerItem) return;
			[strongSelf updateBufferingState];
		});
		return;
	}
	if (context == kSDCXVideoPlayerItemPresentationSizeContext) {
		__weak SDCXVideoComponentView *weakSelf = self;
		dispatch_async(dispatch_get_main_queue(), ^{
			__strong SDCXVideoComponentView *strongSelf = weakSelf;
			if (!strongSelf || strongSelf->_isDestroyed || object != strongSelf->_playerItem) return;
			if (strongSelf->_isReadyToPlay && !strongSelf->_hasEmittedLoad) {
				[strongSelf emitLoadIfReady:NO];
			}
		});
		return;
	}
	if (context == kSDCXVideoPlayerTimeControlStatusContext) {
		__weak SDCXVideoComponentView *weakSelf = self;
		dispatch_async(dispatch_get_main_queue(), ^{
			__strong SDCXVideoComponentView *strongSelf = weakSelf;
			if (!strongSelf || strongSelf->_isDestroyed || object != strongSelf->_player) return;
			[strongSelf handleTimeControlStatusChanged];
		});
		return;
	}
	if (context == kSDCXVideoPlayerLayerReadyContext) {
		__weak SDCXVideoComponentView *weakSelf = self;
		dispatch_async(dispatch_get_main_queue(), ^{
			__strong SDCXVideoComponentView *strongSelf = weakSelf;
			if (!strongSelf || strongSelf->_isDestroyed ||
				!strongSelf->_playerItem || !strongSelf->_isReadyToPlay) return;
			if (strongSelf->_playerView.playerLayer.isReadyForDisplay &&
				!strongSelf->_hasEmittedReadyForDisplay) {
				if (!strongSelf->_hasEmittedLoad) {
					[strongSelf emitLoadIfReady:YES];
				}
				strongSelf->_hasEmittedReadyForDisplay = YES;
				[strongSelf emitReadyForDisplay];
			}
		});
		return;
	}
	[super observeValueForKeyPath:keyPath ofObject:object change:change context:context];
}

- (void)handlePlayerItemStatusChanged {
	if (!_playerItem) {
		return;
	}
	switch (_playerItem.status) {
		case AVPlayerItemStatusReadyToPlay: {
			_isReadyToPlay = YES;
			BOOL layerReady = _playerView.playerLayer.isReadyForDisplay;
			[self emitLoadIfReady:layerReady];

			if (layerReady && !_hasEmittedReadyForDisplay) {
				_hasEmittedReadyForDisplay = YES;
				[self emitReadyForDisplay];
			}

			if (_hasPendingSeek) {
				double target = _pendingSeekSeconds;
				double tol = _pendingSeekTolerance;
				_hasPendingSeek = NO;
				[self performSeekToSeconds:target tolerance:tol];
			} else if ([self shouldBePlaying]) {
				[self playInternal];
			}
			break;
		}
		case AVPlayerItemStatusFailed: {
			NSError *err = _playerItem.error;
			NSString *code = [SDCXVideoComponentView errorCodeFromNSError:err];
			NSString *message = err.localizedDescription ?: @"Failed to load video item";
			_isReadyToPlay = NO;
			_isSeeking = NO;
			_hasPendingSeek = NO;
			[self detachCurrentPlayerItem];
			_playerView.playerLayer.player = nil;
			if (_player) {
				[_player pause];
				[_player replaceCurrentItemWithPlayerItem:nil];
			}
			[[SDCXVideoAudioSessionManager sharedManager] removeOwner:self];
			[self emitBufferingIfChanged:NO];
			[self emitPlaybackStateIfChanged:NO seeking:NO];
			[self emitErrorWithCode:code message:message];
			break;
		}
		case AVPlayerItemStatusUnknown:
		default:
			break;
	}
}

- (void)handleTimeControlStatusChanged {
	if (!_player) {
		return;
	}
	AVPlayerTimeControlStatus status = _player.timeControlStatus;
	BOOL isPlaying = (status == AVPlayerTimeControlStatusPlaying);
	BOOL isWaiting = (status == AVPlayerTimeControlStatusWaitingToPlayAtSpecifiedRate);

	[self emitPlaybackStateIfChanged:isPlaying seeking:_isSeeking];
	if (isPlaying || status == AVPlayerTimeControlStatusPaused) {
		[self emitBufferingIfChanged:NO];
	} else if (isWaiting && [self shouldBePlaying]) {
		[self emitBufferingIfChanged:YES];
	} else {
		[self emitBufferingIfChanged:NO];
	}
}

- (void)updateBufferingState {
	if (!_playerItem) {
		return;
	}
	if (![self shouldBePlaying]) {
		[self emitBufferingIfChanged:NO];
		return;
	}
	if (_playerItem.isPlaybackBufferEmpty) {
		[self emitBufferingIfChanged:YES];
	} else if (_playerItem.isPlaybackLikelyToKeepUp || _playerItem.isPlaybackBufferFull) {
		[self emitBufferingIfChanged:NO];
	}
}

- (void)handlePlayerItemDidPlayToEndTime:(NSNotification *)notification {
	id item = notification.object;
	__weak SDCXVideoComponentView *weakSelf = self;
	dispatch_block_t block = ^{
		__strong SDCXVideoComponentView *strongSelf = weakSelf;
		if (!strongSelf || strongSelf->_isDestroyed || item != strongSelf->_playerItem) {
			return;
		}
		[strongSelf emitCurrentProgress];
		[strongSelf emitEnd];

		if (strongSelf->_repeat && [strongSelf shouldBePlaying]) {
			NSInteger gen = strongSelf->_loadGeneration;
			[strongSelf->_player seekToTime:kCMTimeZero
							toleranceBefore:kCMTimeZero
							 toleranceAfter:kCMTimeZero
						  completionHandler:^(BOOL finished) {
				dispatch_async(dispatch_get_main_queue(), ^{
					__strong SDCXVideoComponentView *innerSelf = weakSelf;
					if (!innerSelf || innerSelf->_isDestroyed || innerSelf->_loadGeneration != gen) {
						return;
					}
					if (finished && [innerSelf shouldBePlaying]) {
						[innerSelf startPlayerAtConfiguredRate];
					}
				});
			}];
		} else {
			strongSelf->_reachedEnd = YES;
			[strongSelf->_player pause];
			[strongSelf syncAudioSession];
			[strongSelf emitBufferingIfChanged:NO];
			[strongSelf emitPlaybackStateIfChanged:NO seeking:NO];
		}
	};
	if (NSThread.isMainThread) {
		block();
	} else {
		dispatch_async(dispatch_get_main_queue(), block);
	}
}

- (void)handlePlayerItemFailedToPlayToEndTime:(NSNotification *)notification {
	id item = notification.object;
	NSError *err = notification.userInfo[AVPlayerItemFailedToPlayToEndTimeErrorKey];
	__weak SDCXVideoComponentView *weakSelf = self;
	dispatch_block_t block = ^{
		__strong SDCXVideoComponentView *strongSelf = weakSelf;
		if (!strongSelf || strongSelf->_isDestroyed || item != strongSelf->_playerItem) {
			return;
		}
		NSString *code = [SDCXVideoComponentView errorCodeFromNSError:err];
		NSString *message = err.localizedDescription ?: @"Playback failed before reaching end";
		strongSelf->_isReadyToPlay = NO;
		strongSelf->_isSeeking = NO;
		strongSelf->_hasPendingSeek = NO;
		[strongSelf detachCurrentPlayerItem];
		strongSelf->_playerView.playerLayer.player = nil;
		if (strongSelf->_player) {
			[strongSelf->_player pause];
			[strongSelf->_player replaceCurrentItemWithPlayerItem:nil];
		}
		[[SDCXVideoAudioSessionManager sharedManager] removeOwner:strongSelf];
		[strongSelf emitBufferingIfChanged:NO];
		[strongSelf emitPlaybackStateIfChanged:NO seeking:NO];
		[strongSelf emitErrorWithCode:code message:message];
	};
	if (NSThread.isMainThread) {
		block();
	} else {
		dispatch_async(dispatch_get_main_queue(), block);
	}
}

- (void)handleApplicationDidEnterBackground:(NSNotification *)notification {
	if (_isDestroyed) {
		return;
	}
	_isInBackground = YES;
	if (_playInBackground) {
		// Apple recommends detaching AVPlayerLayer's player so audio continues cleanly in background
		_playerView.playerLayer.player = nil;
		return;
	}
	if (_player) {
		[_player pause];
	}
	[self syncAudioSession];
	[self emitBufferingIfChanged:NO];
	[self emitPlaybackStateIfChanged:NO seeking:_isSeeking];
}

- (void)handleApplicationWillEnterForeground:(NSNotification *)notification {
	if (_isDestroyed) {
		return;
	}
	_isInBackground = NO;
	if (_player && _playerItem && _playerView.playerLayer.player != _player) {
		_playerView.playerLayer.player = _player;
	}
}

- (void)handleApplicationDidBecomeActive:(NSNotification *)notification {
	if (_isDestroyed) {
		return;
	}
	_isInBackground = NO;
	if (_player && _playerItem && _playerView.playerLayer.player != _player) {
		_playerView.playerLayer.player = _player;
	}
	if ([self shouldBePlaying] &&
		_player &&
		_player.timeControlStatus != AVPlayerTimeControlStatusPlaying) {
		[self playInternal];
	}
}

- (void)handleAudioSessionInterruption:(NSNotification *)notification {
	NSDictionary *userInfo = notification.userInfo;
	__weak SDCXVideoComponentView *weakSelf = self;
	dispatch_block_t block = ^{
		__strong SDCXVideoComponentView *strongSelf = weakSelf;
		if (!strongSelf || strongSelf->_isDestroyed ||
			strongSelf->_disableAudioSessionManagement ||
			strongSelf->_muted || strongSelf->_volume <= 0.001f) {
			return;
		}
		NSNumber *typeNum = userInfo[AVAudioSessionInterruptionTypeKey];
		if (!typeNum) {
			return;
		}
		AVAudioSessionInterruptionType type =
			(AVAudioSessionInterruptionType)typeNum.unsignedIntegerValue;
		if (type == AVAudioSessionInterruptionTypeBegan) {
			if (strongSelf->_player && [strongSelf shouldBePlaying]) {
				strongSelf->_pausedByInterruption = YES;
				[strongSelf->_player pause];
				[[SDCXVideoAudioSessionManager sharedManager] handleInterruptionBeganForOwner:strongSelf];
				[strongSelf emitBufferingIfChanged:NO];
				[strongSelf emitPlaybackStateIfChanged:NO seeking:strongSelf->_isSeeking];
			}
		} else if (type == AVAudioSessionInterruptionTypeEnded) {
			NSNumber *optsNum = userInfo[AVAudioSessionInterruptionOptionKey];
			AVAudioSessionInterruptionOptions opts =
				(AVAudioSessionInterruptionOptions)optsNum.unsignedIntegerValue;
			BOOL wasInterrupted = strongSelf->_pausedByInterruption;
			strongSelf->_pausedByInterruption = NO;
			if (!wasInterrupted) {
				return;
			}
			BOOL shouldResume = (opts & AVAudioSessionInterruptionOptionShouldResume) != 0;
			if (shouldResume) {
				if ([strongSelf shouldBePlaying]) {
					[strongSelf playInternal];
				}
			} else {
				strongSelf->_pausedByExternalInterruption = YES;
				[strongSelf syncAudioSession];
			}
		}
	};
	if (NSThread.isMainThread) {
		block();
	} else {
		dispatch_async(dispatch_get_main_queue(), block);
	}
}

- (void)handleAudioRouteChange:(NSNotification *)notification {
	NSDictionary *userInfo = notification.userInfo;
	__weak SDCXVideoComponentView *weakSelf = self;
	dispatch_block_t block = ^{
		__strong SDCXVideoComponentView *strongSelf = weakSelf;
		if (!strongSelf || strongSelf->_isDestroyed ||
			strongSelf->_disableAudioSessionManagement ||
			strongSelf->_muted || strongSelf->_volume <= 0.001f) {
			return;
		}
		NSNumber *reasonNum = userInfo[AVAudioSessionRouteChangeReasonKey];
		if (!reasonNum) {
			return;
		}
		AVAudioSessionRouteChangeReason reason =
			(AVAudioSessionRouteChangeReason)reasonNum.unsignedIntegerValue;
		if (reason == AVAudioSessionRouteChangeReasonOldDeviceUnavailable &&
			strongSelf->_player && [strongSelf shouldBePlaying]) {
			strongSelf->_pausedByExternalInterruption = YES;
			[strongSelf pauseInternal];
		}
	};
	if (NSThread.isMainThread) {
		block();
	} else {
		dispatch_async(dispatch_get_main_queue(), block);
	}
}

#pragma mark - Metrics & Event Emission

+ (double)safeSecondsFromCMTime:(CMTime)time {
	if (!CMTIME_IS_VALID(time) || CMTIME_IS_INDEFINITE(time)) {
		return 0.0;
	}
	double sec = CMTimeGetSeconds(time);
	return (std::isfinite(sec) && sec > 0.0) ? sec : 0.0;
}

+ (NSString *)errorCodeFromNSError:(nullable NSError *)error depth:(NSInteger)depth {
	if (!error || depth > 3) {
		return @"PLAYBACK_ERROR";
	}
	if ([error.domain isEqualToString:NSURLErrorDomain]) {
		return @"NETWORK_ERROR";
	}
	if ([error.domain isEqualToString:NSCocoaErrorDomain] &&
		(error.code == NSFileReadNoSuchFileError ||
		 error.code == NSFileNoSuchFileError ||
		 error.code == NSFileReadNoPermissionError)) {
		return @"IO_ERROR";
	}
	if ([error.domain isEqualToString:AVFoundationErrorDomain]) {
		switch (error.code) {
			case AVErrorFileFormatNotRecognized:
			case AVErrorFailedToParse:
			case AVErrorDecoderNotFound:
			case AVErrorDecoderTemporarilyUnavailable:
			case AVErrorFormatUnsupported:
				return @"DECODER_ERROR";
			case AVErrorServerIncorrectlyConfigured:
			case AVErrorNoLongerPlayable:
			case AVErrorContentIsUnavailable:
				return @"NETWORK_ERROR";
			default:
				break;
		}
	}
	if ([error.domain isEqualToString:@"CoreMediaErrorDomain"] ||
		[error.domain isEqualToString:NSOSStatusErrorDomain]) {
		switch (error.code) {
			case -12938: // HTTP 404
			case -12937: // HTTP auth
			case -12660: // HTTP 403
			case -12661: // HTTP 503
			case -12666: // Network error
			case -12880: // Network error
				return @"NETWORK_ERROR";
			case -12847: // Bad file / parser error
			case -12848:
			case -12911: // Decoder malfunction
			case -12912:
			case -12913:
				return @"DECODER_ERROR";
			default:
				break;
		}
	}
	NSError *underlying = error.userInfo[NSUnderlyingErrorKey];
	if ([underlying isKindOfClass:[NSError class]]) {
		return [self errorCodeFromNSError:underlying depth:depth + 1];
	}
	return @"PLAYBACK_ERROR";
}

+ (NSString *)errorCodeFromNSError:(nullable NSError *)error {
	return [self errorCodeFromNSError:error depth:0];
}

- (BOOL)playerItemHasVideoTrack {
	if (!_playerItem) {
		return NO;
	}
	for (AVPlayerItemTrack *itemTrack in _playerItem.tracks) {
		if ([itemTrack.assetTrack.mediaType isEqualToString:AVMediaTypeVideo]) {
			return YES;
		}
	}
	return NO;
}

- (CGSize)resolvedNaturalSize {
	if (!_playerItem) {
		return CGSizeZero;
	}
	CGSize size = _playerItem.presentationSize;
	if (size.width > 0 && size.height > 0) {
		return size;
	}
	for (AVPlayerItemTrack *itemTrack in _playerItem.tracks) {
		AVAssetTrack *track = itemTrack.assetTrack;
		if ([track.mediaType isEqualToString:AVMediaTypeVideo]) {
			CGSize transformed = CGSizeApplyAffineTransform(track.naturalSize, track.preferredTransform);
			CGFloat w = std::fabs(transformed.width);
			CGFloat h = std::fabs(transformed.height);
			if (w > 0 && h > 0) {
				return CGSizeMake(w, h);
			}
		}
	}
	return CGSizeZero;
}

- (double)resolvedPlayableDurationForCurrentTime:(double)currentTime {
	if (!_playerItem) {
		return 0.0;
	}
	double bestEnd = 0.0;
	for (NSValue *value in _playerItem.loadedTimeRanges) {
		CMTimeRange range = value.CMTimeRangeValue;
		double start = [SDCXVideoComponentView safeSecondsFromCMTime:range.start];
		double dur = [SDCXVideoComponentView safeSecondsFromCMTime:range.duration];
		double end = start + dur;
		if (currentTime >= start - 0.1 && currentTime <= end + 0.1) {
			return end;
		}
		if (end > bestEnd) {
			bestEnd = end;
		}
	}
	return bestEnd;
}

- (double)resolvedSeekableDuration {
	if (!_playerItem) {
		return 0.0;
	}
	NSArray<NSValue *> *ranges = _playerItem.seekableTimeRanges;
	if (ranges.count > 0) {
		CMTimeRange last = ranges.lastObject.CMTimeRangeValue;
		double start = [SDCXVideoComponentView safeSecondsFromCMTime:last.start];
		double dur = [SDCXVideoComponentView safeSecondsFromCMTime:last.duration];
		if (dur > 0.0) {
			return start + dur;
		}
	}
	return [SDCXVideoComponentView safeSecondsFromCMTime:_playerItem.duration];
}

- (void)emitLoadStart:(NSString *)uri {
	if (!_eventEmitter) return;
	SDCXVideoViewEventEmitter::OnLoadStart payload{};
	payload.uri = RCTStringFromNSString(uri);
	self.eventEmitter.onLoadStart(payload);
}

- (void)emitLoadIfReady:(BOOL)force {
	if (_hasEmittedLoad || !_playerItem || !_isReadyToPlay) {
		return;
	}
	CGSize naturalSize = [self resolvedNaturalSize];
	if (!force && [self playerItemHasVideoTrack] && (naturalSize.width <= 0 || naturalSize.height <= 0)) {
		return;
	}
	_hasEmittedLoad = YES;

	double duration = [SDCXVideoComponentView safeSecondsFromCMTime:_playerItem.duration];
	double currentTime = [SDCXVideoComponentView safeSecondsFromCMTime:_playerItem.currentTime];
	int width = (int)std::llround(naturalSize.width);
	int height = (int)std::llround(naturalSize.height);

	std::string orientation = "landscape";
	if (height > width) {
		orientation = "portrait";
	} else if (width > 0 && width == height) {
		orientation = "square";
	}

	if (_eventEmitter) {
		SDCXVideoViewEventEmitter::OnLoad payload{};
		payload.duration = duration;
		payload.currentTime = currentTime;
		payload.naturalWidth = width;
		payload.naturalHeight = height;
		payload.orientation = orientation;
		self.eventEmitter.onLoad(payload);
	}
}

- (void)emitReadyForDisplay {
	if (!_eventEmitter) return;
	SDCXVideoViewEventEmitter::OnReadyForDisplay payload{};
	self.eventEmitter.onReadyForDisplay(payload);
}

- (void)emitCurrentProgress {
	if (!_eventEmitter || !_playerItem) return;
	double currentTime = [SDCXVideoComponentView safeSecondsFromCMTime:_playerItem.currentTime];
	double seekable = [self resolvedSeekableDuration];
	double playable = MAX(currentTime, [self resolvedPlayableDurationForCurrentTime:currentTime]);
	if (seekable > 0.0) {
		playable = MIN(playable, seekable);
	}

	SDCXVideoViewEventEmitter::OnProgress payload{};
	payload.currentTime = currentTime;
	payload.playableDuration = playable;
	payload.seekableDuration = seekable;
	self.eventEmitter.onProgress(payload);
}

- (void)emitBufferingIfChanged:(BOOL)isBuffering {
	if (_lastReportedBuffering == isBuffering) {
		return;
	}
	_lastReportedBuffering = isBuffering;
	if (!_eventEmitter) return;
	SDCXVideoViewEventEmitter::OnBuffer payload{};
	payload.isBuffering = isBuffering;
	self.eventEmitter.onBuffer(payload);
}

- (void)emitPlaybackStateIfChanged:(BOOL)isPlaying seeking:(BOOL)isSeeking {
	if (_lastReportedPlaying == isPlaying && _lastReportedSeeking == isSeeking) {
		return;
	}
	_lastReportedPlaying = isPlaying;
	_lastReportedSeeking = isSeeking;
	if (!_eventEmitter) return;
	SDCXVideoViewEventEmitter::OnPlaybackStateChange payload{};
	payload.isPlaying = isPlaying;
	payload.isSeeking = isSeeking;
	self.eventEmitter.onPlaybackStateChange(payload);
}

- (void)emitEnd {
	if (!_eventEmitter) return;
	SDCXVideoViewEventEmitter::OnEnd payload{};
	self.eventEmitter.onEnd(payload);
}

- (void)emitErrorWithCode:(NSString *)code message:(NSString *)message {
	if (!_eventEmitter) return;
	SDCXVideoViewEventEmitter::OnError payload{};
	payload.code = RCTStringFromNSString(code);
	payload.message = RCTStringFromNSString(message);
	self.eventEmitter.onError(payload);
}

@end
