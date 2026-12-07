#import "RNMediaPickerLibraryHelper.h"
#import "RNMediaPickerFileHelper.h"

#import <Photos/Photos.h>

static NSString *RNMediaPickerTrimmedAlbum(NSString * _Nullable albumName) {
	if (![albumName isKindOfClass:[NSString class]]) {
		return @"";
	}
	return [albumName stringByTrimmingCharactersInSet:[NSCharacterSet whitespaceAndNewlineCharacterSet]];
}

static PHAssetCollection * _Nullable RNMediaPickerFindAlbumWithTitle(NSString *albumTitle) {
	PHFetchOptions *options = [[PHFetchOptions alloc] init];
	options.predicate = [NSPredicate predicateWithFormat:@"title = %@", albumTitle];
	PHFetchResult<PHAssetCollection *> *collections =
		[PHAssetCollection fetchAssetCollectionsWithType:PHAssetCollectionTypeAlbum
												 subtype:PHAssetCollectionSubtypeAlbumRegular
												 options:options];
	return collections.firstObject;
}

BOOL RNMediaPickerValidateLibraryConfiguration(NSString * _Nullable albumName, NSError **error) {
	BOOL needsCustomAlbum = RNMediaPickerTrimmedAlbum(albumName).length > 0;
	if (needsCustomAlbum) {
		if (!RNMediaPickerHasInfoPlistKey(@"NSPhotoLibraryUsageDescription")) {
			if (error != NULL) {
				*error = RNMediaPickerMakeError(
					@"ECONFIGURATION",
					@"Missing NSPhotoLibraryUsageDescription in Info.plist (required to save into a custom album)."
				);
			}
			return NO;
		}
	} else {
		if (!RNMediaPickerHasInfoPlistKey(@"NSPhotoLibraryAddUsageDescription")) {
			if (error != NULL) {
				*error = RNMediaPickerMakeError(
					@"ECONFIGURATION",
					@"Missing NSPhotoLibraryAddUsageDescription in Info.plist (required to save to Photos library)."
				);
			}
			return NO;
		}
	}
	return YES;
}

void RNMediaPickerEnsureLibraryPermission(
	NSString * _Nullable albumName,
	void (^completion)(NSError * _Nullable error)
) {
	NSError *configErr = nil;
	if (!RNMediaPickerValidateLibraryConfiguration(albumName, &configErr)) {
		completion(configErr);
		return;
	}

	BOOL needsCustomAlbum = RNMediaPickerTrimmedAlbum(albumName).length > 0;
	PHAccessLevel accessLevel = needsCustomAlbum ? PHAccessLevelReadWrite : PHAccessLevelAddOnly;

	NSError *(^makePermissionError)(void) = ^{
		return RNMediaPickerMakeError(
			@"EPERMISSION",
			needsCustomAlbum
				? @"Full Photos library permission is required to save media into a custom album."
				: @"Photos library add permission was denied."
		);
	};

	PHAuthorizationStatus status = [PHPhotoLibrary authorizationStatusForAccessLevel:accessLevel];
	if (status == PHAuthorizationStatusAuthorized ||
		(!needsCustomAlbum && status == PHAuthorizationStatusLimited)) {
		completion(nil);
		return;
	}
	if (status == PHAuthorizationStatusDenied || status == PHAuthorizationStatusRestricted ||
		(needsCustomAlbum && status == PHAuthorizationStatusLimited)) {
		completion(makePermissionError());
		return;
	}

	[PHPhotoLibrary requestAuthorizationForAccessLevel:accessLevel handler:^(PHAuthorizationStatus nextStatus) {
		if (nextStatus == PHAuthorizationStatusAuthorized ||
			(!needsCustomAlbum && nextStatus == PHAuthorizationStatusLimited)) {
			completion(nil);
		} else {
			completion(makePermissionError());
		}
	}];
}

void RNMediaPickerSaveFileToLibrary(
	NSURL *fileURL,
	NSString *mediaType,
	NSString * _Nullable albumName,
	NSString * _Nullable customFileName,
	void (^completion)(NSDictionary * _Nullable result, NSError * _Nullable error)
) {
	BOOL detectedIsVideo = NO;
	NSString *detectedUTType = nil;
	NSString *detectedExt = nil;
	BOOL detected = RNMediaPickerDetectMediaURL(fileURL, &detectedIsVideo, &detectedUTType, &detectedExt);

	BOOL isVideo = NO;
	if ([mediaType isEqualToString:@"video"]) {
		isVideo = YES;
	} else if ([mediaType isEqualToString:@"photo"]) {
		isVideo = NO;
	} else {
		if (!detected) {
			completion(nil, RNMediaPickerMakeError(
				@"EUNSUPPORTED",
				[NSString stringWithFormat:@"Unable to detect photo or video format for file: %@", fileURL.lastPathComponent]
			));
			return;
		}
		isVideo = detectedIsVideo;
	}

	NSString *trimmedAlbum = RNMediaPickerTrimmedAlbum(albumName);
	BOOL needsCustomAlbum = trimmedAlbum.length > 0;
	NSString *defaultExt = detectedExt.length > 0 ? detectedExt : (isVideo ? @"mp4" : @"jpg");

	RNMediaPickerEnsureLibraryPermission(trimmedAlbum, ^(NSError * _Nullable permErr) {
		if (permErr != nil) {
			completion(nil, permErr);
			return;
		}

		__block NSString *createdAssetId = nil;
		PHAssetCollection *existingAlbum = needsCustomAlbum ? RNMediaPickerFindAlbumWithTitle(trimmedAlbum) : nil;

		[[PHPhotoLibrary sharedPhotoLibrary] performChanges:^{
			PHAssetCreationRequest *creationRequest = [PHAssetCreationRequest creationRequestForAsset];
			PHAssetResourceCreationOptions *resourceOptions = [[PHAssetResourceCreationOptions alloc] init];

			NSString *desiredName = nil;
			if ([customFileName isKindOfClass:[NSString class]] && customFileName.length > 0) {
				desiredName = RNMediaPickerSanitizeFilename(customFileName, fileURL.lastPathComponent ?: @"media");
			} else if (!RNMediaPickerIsRecognizedMediaExtension(fileURL.pathExtension)) {
				desiredName = RNMediaPickerSanitizeFilename(fileURL.lastPathComponent, isVideo ? @"video" : @"photo");
			}
			if (desiredName.length > 0) {
				if (!RNMediaPickerIsRecognizedMediaExtension(desiredName.pathExtension)) {
					desiredName = [NSString stringWithFormat:@"%@.%@", desiredName, defaultExt];
				}
				resourceOptions.originalFilename = desiredName;
			}
			if (detectedUTType.length > 0 && !RNMediaPickerIsRecognizedMediaExtension(fileURL.pathExtension)) {
				resourceOptions.uniformTypeIdentifier = detectedUTType;
			}

			PHAssetResourceType resourceType = isVideo ? PHAssetResourceTypeVideo : PHAssetResourceTypePhoto;
			[creationRequest addResourceWithType:resourceType fileURL:fileURL options:resourceOptions];

			PHObjectPlaceholder *assetPlaceholder = creationRequest.placeholderForCreatedAsset;
			createdAssetId = assetPlaceholder.localIdentifier;

			if (needsCustomAlbum && assetPlaceholder != nil) {
				if (existingAlbum != nil) {
					PHAssetCollectionChangeRequest *albumRequest =
						[PHAssetCollectionChangeRequest changeRequestForAssetCollection:existingAlbum];
					[albumRequest addAssets:@[assetPlaceholder]];
				} else {
					PHAssetCollectionChangeRequest *createAlbumRequest =
						[PHAssetCollectionChangeRequest creationRequestForAssetCollectionWithTitle:trimmedAlbum];
					[createAlbumRequest addAssets:@[assetPlaceholder]];
				}
			}
		} completionHandler:^(BOOL success, NSError * _Nullable changeError) {
			if (!success) {
				completion(nil, RNMediaPickerMakeError(
					@"EFAILED",
					changeError.localizedDescription ?: @"Failed to save media to Photos library."
				));
				return;
			}
			NSMutableDictionary *res = [NSMutableDictionary dictionary];
			if (createdAssetId.length > 0) {
				res[@"assetId"] = createdAssetId;
			}
			if (needsCustomAlbum) {
				res[@"album"] = trimmedAlbum;
			}
			completion(res, nil);
		}];
	});
}
