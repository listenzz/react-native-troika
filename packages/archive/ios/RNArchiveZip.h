#import <Foundation/Foundation.h>
#import "RNArchiveUtils.h"

NS_ASSUME_NONNULL_BEGIN

NSArray<NSDictionary<NSString *, id> *> * _Nullable RNArchiveListZipEntries(
	NSString *rawSource,
	NSDictionary * _Nullable options,
	RNArchiveTaskContext *ctx,
	NSError * _Nullable * _Nullable error
);

NSDictionary<NSString *, id> * _Nullable RNArchiveCreateZip(
	NSArray<NSString *> *rawSources,
	NSString *rawDestination,
	NSDictionary * _Nullable options,
	RNArchiveTaskContext *ctx,
	NSError * _Nullable * _Nullable error
);

NSDictionary<NSString *, id> * _Nullable RNArchiveUnzipFile(
	NSString *rawSource,
	NSString *rawDestination,
	NSDictionary * _Nullable options,
	RNArchiveTaskContext *ctx,
	NSError * _Nullable * _Nullable error
);

NS_ASSUME_NONNULL_END
