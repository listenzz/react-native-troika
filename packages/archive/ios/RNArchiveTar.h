#import <Foundation/Foundation.h>
#import "RNArchiveUtils.h"

NS_ASSUME_NONNULL_BEGIN

NSArray<NSDictionary<NSString *, id> *> * _Nullable RNArchiveListTarEntries(
	NSString *rawSource,
	BOOL gzipCompressed,
	NSDictionary * _Nullable options,
	RNArchiveTaskContext *ctx,
	NSError * _Nullable * _Nullable error
);

NSDictionary<NSString *, id> * _Nullable RNArchiveCreateTar(
	NSArray<NSString *> *rawSources,
	NSString *rawDestination,
	BOOL gzipCompressed,
	NSDictionary * _Nullable options,
	RNArchiveTaskContext *ctx,
	NSError * _Nullable * _Nullable error
);

NSDictionary<NSString *, id> * _Nullable RNArchiveExtractTar(
	NSString *rawSource,
	NSString *rawDestination,
	BOOL gzipCompressed,
	NSDictionary * _Nullable options,
	RNArchiveTaskContext *ctx,
	NSError * _Nullable * _Nullable error
);

NS_ASSUME_NONNULL_END
