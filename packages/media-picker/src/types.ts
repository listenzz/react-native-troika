export type MediaPickerErrorCode =
	| 'EINVAL'
	| 'ENOENT'
	| 'EPERMISSION'
	| 'ECAMERA_UNAVAILABLE'
	| 'ECONFIGURATION'
	| 'EUNSUPPORTED'
	| 'EBUSY'
	| 'ENOACTIVITY'
	| 'ECANCELLED'
	| 'EFAILED';

export interface MediaPickerError<C extends MediaPickerErrorCode = MediaPickerErrorCode>
	extends Error {
	code: C;
}

export type MediaType = 'photo' | 'video' | 'mixed';
export type CaptureMediaType = 'photo' | 'video';
export type SaveMediaType = 'auto' | 'photo' | 'video';
export type AssetMediaType = 'photo' | 'video';
export type CameraDevice = 'back' | 'front';
export type VideoQuality = 'low' | 'medium' | 'high';

export interface ImageProcessingOptions {
	/** Maximum output image width in pixels (aspect ratio preserved, never upscaled). 0 or omitted means unlimited. */
	maxWidth?: number;
	/** Maximum output image height in pixels (aspect ratio preserved, never upscaled). 0 or omitted means unlimited. */
	maxHeight?: number;
	/** JPEG encoding quality in (0, 1], default 0.9. Applied when resizing, normalizing orientation, transcoding HEIC, or encoding captured iOS photos. */
	quality?: number;
	/** Bake EXIF orientation (2-8) into upright pixels. Default: false (automatically baked whenever resizing or transcoding). */
	normalizeOrientation?: boolean;
	/** Convert HEIC/HEIF photos to JPEG for universal compatibility. PNG alpha and animated GIFs are preserved. Default: true. */
	convertHeicToJpeg?: boolean;
}

export interface VideoProcessingOptions {
	/** Generate a first-frame JPEG poster image for picked/captured videos. Default: false. */
	includeVideoThumbnail?: boolean;
	/** Max edge size in pixels for the generated video thumbnail. Default: 640. */
	videoThumbnailMaxSize?: number;
}

export interface PickMediaOptions extends ImageProcessingOptions, VideoProcessingOptions {
	/** Media types to show in the system picker. Default: 'photo'. */
	mediaType?: MediaType;
	/** Maximum number of selectable items: 1 (single, default), >1 (multi), or 0 (unlimited up to system max). */
	selectionLimit?: number;
	/** Show ordered selection badges and preserve tap order (iOS 15+ / Android 15+ native support). Default: true. */
	orderedSelection?: boolean;
}

export interface CaptureMediaOptions extends ImageProcessingOptions, VideoProcessingOptions {
	/** Capture mode: 'photo' or 'video'. Default: 'photo'. */
	mediaType?: CaptureMediaType;
	/** Preferred camera lens: 'back' or 'front'. Default: 'back' (best-effort on Android). */
	cameraDevice?: CameraDevice;
	/** Maximum video recording duration in seconds. 0 or omitted means unlimited. */
	durationLimit?: number;
	/** Video capture quality preset. Default: 'high'. */
	videoQuality?: VideoQuality;
	/** Automatically save the captured photo/video to the system photo library. Default: false. */
	saveToAlbum?: boolean;
	/** Optional target album name when `saveToAlbum` is true. */
	album?: string;
}

export interface SaveToLibraryOptions {
	/** Explicit media type or 'auto' to infer from MIME / extension / magic bytes. Default: 'auto'. */
	mediaType?: SaveMediaType;
	/** Target album name. Omitted saves to the default Photos / Gallery collection. On iOS, custom albums require ReadWrite permission. */
	album?: string;
	/** Optional display file name override when saving. */
	fileName?: string;
}

export interface MediaAsset {
	/** Staged local file:// URI inside the module cache directory. */
	uri: string;
	/** Staged local filesystem path without file:// prefix. */
	path: string;
	/** Normalized media category. */
	mediaType: AssetMediaType;
	/** Resolved MIME type (e.g. 'image/jpeg', 'image/png', 'video/mp4'). */
	mimeType: string;
	/** Display / staged filename including extension. */
	fileName: string;
	/** File size in bytes. */
	fileSize: number;
	/** Display-oriented pixel width (EXIF / video rotation applied). */
	width: number;
	/** Display-oriented pixel height (EXIF / video rotation applied). */
	height: number;
	/** EXIF orientation (1-8) for photos; 1 when upright or orientation-normalized. Omitted for videos. */
	exifOrientation?: number;
	/** Duration in seconds for videos. Omitted for photos. */
	duration?: number;
	/** Average video bitrate in bps when available. Omitted for photos. */
	bitrate?: number;
	/** First-frame JPEG poster URI for videos (only present when `includeVideoThumbnail` is true). */
	thumbnailUri?: string;
	/** Video thumbnail width in pixels. */
	thumbnailWidth?: number;
	/** Video thumbnail height in pixels. */
	thumbnailHeight?: number;
	/** Original media creation timestamp in Unix milliseconds when available. */
	creationTime?: number;
	/** Platform asset identifier when available (iOS PHPicker assetIdentifier / Android MediaStore ID). */
	assetId?: string;
}

export type MediaPickerResult =
	| {
			/** True when the user dismissed or canceled the picker/camera without selecting media. */
			canceled: true;
			/** Always empty when canceled. */
			assets: [];
	  }
	| {
			/** False when one or more media assets were selected or captured. */
			canceled: false;
			/** Ordered list of selected or captured media assets. */
			assets: MediaAsset[];
	  };

export interface SaveToLibraryResult {
	/** Saved content:// URI on Android (may be omitted on iOS when saved under AddOnly permission). */
	uri?: string;
	/** Platform asset identifier (iOS PHAsset.localIdentifier / Android MediaStore ID). */
	assetId?: string;
	/** Target album name when saved into a named album. */
	album?: string;
}
