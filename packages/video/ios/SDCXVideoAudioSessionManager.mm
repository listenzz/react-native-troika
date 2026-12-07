#import "SDCXVideoAudioSessionManager.h"

#import <AVFoundation/AVFoundation.h>

@implementation SDCXVideoAudioSessionManager {
	NSMutableDictionary<NSValue *, NSNumber *> *_ownerPolicies;
	BOOL _didActivateSession;
	SDCXVideoAudioPolicy _appliedPolicy;
}

+ (instancetype)sharedManager {
	static SDCXVideoAudioSessionManager *instance = nil;
	static dispatch_once_t onceToken;
	dispatch_once(&onceToken, ^{
		instance = [[SDCXVideoAudioSessionManager alloc] init];
	});
	return instance;
}

- (instancetype)init {
	if (self = [super init]) {
		_ownerPolicies = [NSMutableDictionary dictionary];
		_didActivateSession = NO;
		_appliedPolicy = SDCXVideoAudioPolicyDisabled;

		NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
		[center addObserver:self
				   selector:@selector(handleAudioSessionInterruption:)
					   name:AVAudioSessionInterruptionNotification
					 object:nil];
		[center addObserver:self
				   selector:@selector(handleMediaServicesWereReset:)
					   name:AVAudioSessionMediaServicesWereResetNotification
					 object:nil];
	}
	return self;
}

- (void)dealloc {
	[NSNotificationCenter.defaultCenter removeObserver:self];
}

+ (NSValue *)keyForOwner:(id)owner {
	return [NSValue valueWithNonretainedObject:owner];
}

- (void)setPolicy:(SDCXVideoAudioPolicy)policy forOwner:(id)owner {
	if (!owner) {
		return;
	}
	NSValue *key = [SDCXVideoAudioSessionManager keyForOwner:owner];
	if (policy == SDCXVideoAudioPolicyDisabled) {
		if (_ownerPolicies[key] == nil) {
			return;
		}
		[_ownerPolicies removeObjectForKey:key];
	} else {
		_ownerPolicies[key] = @(policy);
	}
	[self reconcileAudioSession];
}

- (void)removeOwner:(id)owner {
	if (!owner) {
		return;
	}
	NSValue *key = [SDCXVideoAudioSessionManager keyForOwner:owner];
	if (_ownerPolicies[key] == nil) {
		return;
	}
	[_ownerPolicies removeObjectForKey:key];
	[self reconcileAudioSession];
}

- (void)handleInterruptionBeganForOwner:(id)owner {
	_didActivateSession = NO;
	_appliedPolicy = SDCXVideoAudioPolicyDisabled;
	if (!owner) {
		return;
	}
	NSValue *key = [SDCXVideoAudioSessionManager keyForOwner:owner];
	[_ownerPolicies removeObjectForKey:key];
}

- (void)handleAudioSessionInterruption:(NSNotification *)notification {
	NSNumber *typeNum = notification.userInfo[AVAudioSessionInterruptionTypeKey];
	if (!typeNum) {
		return;
	}
	AVAudioSessionInterruptionType type =
		(AVAudioSessionInterruptionType)typeNum.unsignedIntegerValue;
	if (type != AVAudioSessionInterruptionTypeBegan) {
		return;
	}
	dispatch_block_t block = ^{
		self->_didActivateSession = NO;
		self->_appliedPolicy = SDCXVideoAudioPolicyDisabled;
	};
	if (NSThread.isMainThread) {
		block();
	} else {
		dispatch_async(dispatch_get_main_queue(), block);
	}
}

- (void)handleMediaServicesWereReset:(NSNotification *)notification {
	dispatch_async(dispatch_get_main_queue(), ^{
		self->_didActivateSession = NO;
		self->_appliedPolicy = SDCXVideoAudioPolicyDisabled;
		if (self->_ownerPolicies.count > 0) {
			[self reconcileAudioSession];
		}
	});
}

- (void)reconcileAudioSession {
	SDCXVideoAudioPolicy highest = SDCXVideoAudioPolicyDisabled;
	for (NSNumber *boxed in _ownerPolicies.allValues) {
		SDCXVideoAudioPolicy policy = (SDCXVideoAudioPolicy)boxed.integerValue;
		if (policy > highest) {
			highest = policy;
		}
	}

	AVAudioSession *session = [AVAudioSession sharedInstance];

	if (highest == SDCXVideoAudioPolicyDisabled) {
		if (_didActivateSession) {
			BOOL shouldNotifyOthers = (_appliedPolicy == SDCXVideoAudioPolicyPlaybackExclusive ||
				_appliedPolicy == SDCXVideoAudioPolicyPlaybackDuck ||
				_appliedPolicy == SDCXVideoAudioPolicySoloAmbient);
			AVAudioSessionSetActiveOptions options = shouldNotifyOthers
				? AVAudioSessionSetActiveOptionNotifyOthersOnDeactivation
				: 0;
			[session setActive:NO withOptions:options error:nil];
			_didActivateSession = NO;
			_appliedPolicy = SDCXVideoAudioPolicyDisabled;
		}
		return;
	}

	if (_didActivateSession && _appliedPolicy == highest) {
		return;
	}

	AVAudioSessionCategory category = AVAudioSessionCategoryAmbient;
	AVAudioSessionCategoryOptions options = 0;

	switch (highest) {
		case SDCXVideoAudioPolicyAmbient:
			category = AVAudioSessionCategoryAmbient;
			options = 0;
			break;
		case SDCXVideoAudioPolicyPlaybackMix:
			category = AVAudioSessionCategoryPlayback;
			options = AVAudioSessionCategoryOptionMixWithOthers;
			break;
		case SDCXVideoAudioPolicyPlaybackDuck:
			category = AVAudioSessionCategoryPlayback;
			options = AVAudioSessionCategoryOptionDuckOthers;
			break;
		case SDCXVideoAudioPolicySoloAmbient:
			category = AVAudioSessionCategorySoloAmbient;
			options = 0;
			break;
		case SDCXVideoAudioPolicyPlaybackExclusive:
			category = AVAudioSessionCategoryPlayback;
			options = 0;
			break;
		case SDCXVideoAudioPolicyDisabled:
			return;
	}

	NSError *error = nil;
	BOOL categorySet = [session setCategory:category withOptions:options error:&error];
	if (categorySet) {
		BOOL activated = [session setActive:YES error:&error];
		if (activated) {
			_didActivateSession = YES;
			_appliedPolicy = highest;
		} else {
			_didActivateSession = NO;
			_appliedPolicy = SDCXVideoAudioPolicyDisabled;
		}
	}
}

@end
