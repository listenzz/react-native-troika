#import "RNMediaPickerVideoHelper.h"
#import "RNMediaPickerFileHelper.h"

#import <AVFoundation/AVFoundation.h>
#import <CoreGraphics/CoreGraphics.h>
#import <CoreMedia/CoreMedia.h>
#import <ImageIO/ImageIO.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

static BOOL RNMediaPickerWriteThumbnailCGImage(CGImageRef image, NSURL *destURL) {
	CGImageDestinationRef dest = CGImageDestinationCreateWithURL(
		(__bridge CFURLRef)destURL,
		(__bridge CFStringRef)UTTypeJPEG.identifier,
		1,
		NULL
	);
	if (dest == NULL) {
		return NO;
	}
	NSDictionary *props = @{
		(__bridge NSString *)kCGImageDestinationLossyCompressionQuality: @(0.82),
	};
	CGImageDestinationAddImage(dest, image, (__bridge CFDictionaryRef)props);
	BOOL ok = CGImageDestinationFinalize(dest);
	CFRelease(dest);
	if (!ok) {
		[[NSFileManager defaultManager] removeItemAtURL:destURL error:nil];
	}
	return ok;
}

NSDictionary * _Nullable RNMediaPickerProcessVideoFile(
	NSURL *stagedFileURL,
	NSString *sessionDir,
	NSString * _Nullable assetId,
	RNMediaPickerVideoConfig config,
	NSMutableSet<NSString *> * _Nullable usedNames,
	NSLock * _Nullable nameLock,
	NSError **error
) {
	AVURLAsset *avAsset = [AVURLAsset URLAssetWithURL:stagedFileURL
											  options:@{ AVURLAssetPreferPreciseDurationAndTimingKey: @YES }];
	if (avAsset == nil) {
		if (error != NULL) {
			*error = RNMediaPickerMakeError(@"EUNSUPPORTED", @"Failed to inspect video file.");
		}
		return nil;
	}

	NSInteger width = 0;
	NSInteger height = 0;
	double bitrate = 0;

#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
	NSArray<AVAssetTrack *> *videoTracks = [avAsset tracksWithMediaType:AVMediaTypeVideo];
	AVAssetTrack *videoTrack = videoTracks.firstObject;
	if (videoTrack == nil) {
		if (error != NULL) {
			*error = RNMediaPickerMakeError(@"EUNSUPPORTED", @"Selected video contains no readable video track.");
		}
		return nil;
	}

	CGSize natural = videoTrack.naturalSize;
	CGRect transformed = CGRectApplyAffineTransform(
		CGRectMake(0, 0, natural.width, natural.height),
		videoTrack.preferredTransform
	);
	width = (NSInteger)llround(fabs(transformed.size.width));
	height = (NSInteger)llround(fabs(transformed.size.height));
	if (videoTrack.estimatedDataRate > 0 && isfinite(videoTrack.estimatedDataRate)) {
		bitrate = (double)videoTrack.estimatedDataRate;
	}

	CMTime cmDuration = avAsset.duration;
	double durationSec = 0;
	if (CMTIME_IS_NUMERIC(cmDuration)) {
		double sec = CMTimeGetSeconds(cmDuration);
		if (isfinite(sec) && sec > 0) {
			durationSec = sec;
		}
	}

	NSNumber *creationTimeMs = nil;
	AVMetadataItem *creationItem = avAsset.creationDate;
	if (creationItem.dateValue != nil) {
		creationTimeMs = @(llround(creationItem.dateValue.timeIntervalSince1970 * 1000.0));
	}
#pragma clang diagnostic pop

	NSMutableDictionary *result = [NSMutableDictionary dictionary];
	result[@"uri"] = stagedFileURL.absoluteString;
	result[@"path"] = stagedFileURL.path;
	result[@"mediaType"] = @"video";
	result[@"mimeType"] = RNMediaPickerMimeTypeForURL(stagedFileURL, nil);
	result[@"fileName"] = stagedFileURL.lastPathComponent;
	result[@"fileSize"] = @(RNMediaPickerFileSizeAtURL(stagedFileURL));
	result[@"width"] = @(width);
	result[@"height"] = @(height);
	result[@"duration"] = @(durationSec);
	if (bitrate > 0) {
		result[@"bitrate"] = @(llround(bitrate));
	}
	if (creationTimeMs != nil) {
		result[@"creationTime"] = creationTimeMs;
	}
	if (assetId.length > 0) {
		result[@"assetId"] = assetId;
	}

	if (config.includeThumbnail) {
		AVAssetImageGenerator *generator = [[AVAssetImageGenerator alloc] initWithAsset:avAsset];
		generator.appliesPreferredTrackTransform = YES;
		NSInteger maxDim = MAX((NSInteger)1, config.thumbnailMaxSize);
		generator.maximumSize = CGSizeMake((CGFloat)maxDim, (CGFloat)maxDim);
		generator.requestedTimeToleranceBefore = kCMTimePositiveInfinity;
		generator.requestedTimeToleranceAfter = kCMTimePositiveInfinity;

#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
		NSError *thumbErr = nil;
		CGImageRef frameRef = [generator copyCGImageAtTime:kCMTimeZero actualTime:NULL error:&thumbErr];
#pragma clang diagnostic pop
		if (frameRef != NULL) {
			NSString *stem = stagedFileURL.lastPathComponent.stringByDeletingPathExtension;
			if (stem.length == 0) {
				stem = @"video";
			}
			NSString *preferredThumb = [NSString stringWithFormat:@"%@_thumb.jpg", stem];
			NSString *thumbName = RNMediaPickerReserveUniqueFilename(preferredThumb, @"video_thumb.jpg", usedNames, nameLock);
			NSURL *thumbURL = [NSURL fileURLWithPath:[sessionDir stringByAppendingPathComponent:thumbName]];
			if (RNMediaPickerWriteThumbnailCGImage(frameRef, thumbURL)) {
				result[@"thumbnailUri"] = thumbURL.absoluteString;
				result[@"thumbnailWidth"] = @(CGImageGetWidth(frameRef));
				result[@"thumbnailHeight"] = @(CGImageGetHeight(frameRef));
			}
			CGImageRelease(frameRef);
		}
	}

	return result;
}
