#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

extern NSString *const RNAudioErrorDomain;
extern NSString *const RNAudioErrorCodeKey;

NSError *RNAudioMakeError(NSString *code, NSString *message);
NSString *RNAudioErrorCodeFromNSError(NSError * _Nullable error);

BOOL RNAudioOptionBool(NSDictionary * _Nullable dict, NSString *key, BOOL fallback);
double RNAudioOptionDouble(NSDictionary * _Nullable dict, NSString *key, double fallback);
NSInteger RNAudioOptionInteger(NSDictionary * _Nullable dict, NSString *key, NSInteger fallback);
NSString * _Nullable RNAudioOptionString(NSDictionary * _Nullable dict, NSString *key);
NSDictionary<NSString *, NSString *> * _Nullable RNAudioOptionHeaders(NSDictionary * _Nullable dict, NSString *key);

BOOL RNAudioHasSchemePrefix(NSString * _Nullable value, NSString *schemePrefix);

NSURL * _Nullable RNAudioResolveSourceURL(
	NSString * _Nullable rawUri,
	BOOL isBundledAsset,
	BOOL * _Nullable isLocalOut,
	NSError * _Nullable * _Nullable errorOut
);

double RNAudioNormalizeDecibels(float decibels);
NSString *RNAudioTempRecordingsDirectory(void);
NSString *RNAudioCreateTempRecordingPath(NSString *extension);
NSString * _Nullable RNAudioNormalizeFilePath(NSString * _Nullable rawPath);
NSString * _Nullable RNAudioNormalizeOutputFilePath(NSString * _Nullable rawPath, NSError * _Nullable * _Nullable errorOut);

NS_ASSUME_NONNULL_END
