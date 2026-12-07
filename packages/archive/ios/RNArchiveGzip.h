#import <Foundation/Foundation.h>
#import "RNArchiveUtils.h"

NS_ASSUME_NONNULL_BEGIN

NSDictionary<NSString *, id> * _Nullable RNArchiveGzipFile(
	NSString *rawSource,
	NSString *rawDestination,
	NSDictionary * _Nullable options,
	RNArchiveTaskContext *ctx,
	NSError * _Nullable * _Nullable error
);

NSDictionary<NSString *, id> * _Nullable RNArchiveGunzipFile(
	NSString *rawSource,
	NSString *rawDestination,
	NSDictionary * _Nullable options,
	RNArchiveTaskContext *ctx,
	NSError * _Nullable * _Nullable error
);

NS_ASSUME_NONNULL_END
