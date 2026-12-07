export type ShareErrorCode =
	| 'EINVAL'
	| 'ENOENT'
	| 'EUNSUPPORTED'
	| 'ENOAPP'
	| 'EBUSY'
	| 'ENOACTIVITY'
	| 'ECANCELLED'
	| 'EFAILED';

export interface ShareError<C extends ShareErrorCode = ShareErrorCode> extends Error {
	code: C;
}

/** Window-space anchor rect (in pt, e.g. from measureInWindow) for iPad popovers. */
export interface ShareAnchor {
	x: number;
	y: number;
	width?: number;
	height?: number;
}

/** Input descriptor for sharing a local file. */
export interface ShareFileItem {
	/** Local file path, file:// URI, or Android content:// URI. */
	path: string;
	/** Optional MIME type override (e.g. 'application/pdf', 'text/plain'). */
	mimeType?: string;
	/** Optional display filename used when sharing (stages a clean temporary copy). */
	filename?: string;
}

export interface ShareOptions {
	/** Plain text content to share. */
	message?: string;
	/** Web or custom-scheme URL to share (do not pass file:// or content://; use file/files). */
	url?: string;
	/** Single local file shorthand (prepended before `files` when both are provided). */
	file?: string | ShareFileItem;
	/** One or more local files (bare path, file:// URI, or Android content:// URI). */
	files?: Array<string | ShareFileItem>;
	/** Title shown in the share sheet header (iOS LPLinkMetadata / Android Chooser EXTRA_TITLE). */
	title?: string;
	/** Subject line used by mail and notes receivers. */
	subject?: string;
	/** Default MIME type for shared file(s) when item-level mimeType is omitted. */
	mimeType?: string;
	/** iOS-only: UIActivityType identifiers to exclude from UIActivityViewController. */
	excludedActivityTypes?: Array<IOSActivityTypeValue | (string & {})>;
	/** iOS iPad-only: popover anchor rect in window coordinates. Falls back safely to view center. */
	anchor?: ShareAnchor;
}

export type ShareAction = 'shared' | 'dismissed';

export interface ShareResult {
	/**
	 * - 'shared': user completed sharing (iOS) or selected a target app (Android).
	 * - 'dismissed': user dismissed the share sheet without selecting a target app.
	 */
	action: ShareAction;
	/**
	 * Target identifier when available:
	 * - iOS: UIActivityType (e.g. 'com.apple.UIKit.activity.CopyToPasteboard')
	 * - Android: chosen ComponentName short string (e.g. 'com.android.mms/.ui.ComposeMessageActivity')
	 */
	activityType?: string;
}

export interface PreviewFileOptions {
	/** Preview header title (iOS QLPreviewItem.previewItemTitle). */
	title?: string;
	/** Optional MIME type override (helps Android ACTION_VIEW and iOS QuickLook extension inference). */
	mimeType?: string;
	/** Optional display filename used when staging. */
	filename?: string;
}

export interface OpenWithOptions {
	/** Chooser dialog title (Android) or document display name (iOS). */
	title?: string;
	/** Optional MIME type override (e.g. 'application/pdf', 'text/plain'). */
	mimeType?: string;
	/** Optional display filename used when staging. */
	filename?: string;
	/** iOS popover anchor rect in window coordinates. Falls back safely to view center. */
	anchor?: ShareAnchor;
}

export type OpenWithAction = 'opened' | 'dismissed';

export interface OpenWithResult {
	/**
	 * - 'opened': user chose a target application to open the document.
	 * - 'dismissed': user dismissed the menu without opening the document.
	 */
	action: OpenWithAction;
	/**
	 * Target identifier when available:
	 * - iOS: destination app bundle identifier
	 * - Android: chosen ComponentName short string
	 */
	activityType?: string;
}

/** Standard iOS UIActivityType constants for `excludedActivityTypes`. */
export const IOSActivityType = {
	airDrop: 'com.apple.UIKit.activity.AirDrop',
	addToReadingList: 'com.apple.UIKit.activity.AddToReadingList',
	assignToContact: 'com.apple.UIKit.activity.AssignToContact',
	copyToPasteboard: 'com.apple.UIKit.activity.CopyToPasteboard',
	mail: 'com.apple.UIKit.activity.Mail',
	markupAsPDF: 'com.apple.UIKit.activity.MarkupAsPDF',
	message: 'com.apple.UIKit.activity.Message',
	openInIBooks: 'com.apple.UIKit.activity.OpenInIBooks',
	postToFacebook: 'com.apple.UIKit.activity.PostToFacebook',
	postToFlickr: 'com.apple.UIKit.activity.PostToFlickr',
	postToTencentWeibo: 'com.apple.UIKit.activity.PostToTencentWeibo',
	postToTwitter: 'com.apple.UIKit.activity.PostToTwitter',
	postToVimeo: 'com.apple.UIKit.activity.PostToVimeo',
	postToWeibo: 'com.apple.UIKit.activity.PostToWeibo',
	print: 'com.apple.UIKit.activity.Print',
	saveToCameraRoll: 'com.apple.UIKit.activity.SaveToCameraRoll',
} as const;

export type IOSActivityTypeValue = (typeof IOSActivityType)[keyof typeof IOSActivityType];
