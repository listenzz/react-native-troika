import React, { useCallback, useImperativeHandle, useRef } from 'react';
import type { NativeSyntheticEvent, ViewProps } from 'react-native';
import PdfViewerNativeComponent, { Commands } from './PdfViewerNativeComponent';
import type {
	OnErrorEventPayload,
	OnLoadCompleteEventPayload,
	OnPageChangeEventPayload,
	OnScaleChangeEventPayload,
} from './PdfViewerNativeComponent';

export type PdfErrorCode =
	| 'INVALID_URI'
	| 'FILE_NOT_FOUND'
	| 'IO_ERROR'
	| 'PASSWORD_PROTECTED'
	| 'INVALID_PDF'
	| 'EMPTY_PDF';

export type PdfLoadCompleteEvent = OnLoadCompleteEventPayload;
export type PdfPageChangeEvent = OnPageChangeEventPayload;
export type PdfScaleChangeEvent = OnScaleChangeEventPayload;

export type PdfErrorEvent = Readonly<{
	code: PdfErrorCode;
	message: string;
}>;

export interface PdfViewerRef {
	scrollToPage: (page: number, animated?: boolean) => void;
	setZoom: (scale: number, animated?: boolean) => void;
	resetZoom: (animated?: boolean) => void;
}

export interface PdfViewerProps extends ViewProps {
	/** Local file path or `file://` URI of the PDF document. */
	source?: string;
	/** Vertical gap between consecutive pages in dp/pt. Defaults to `0`. */
	pageSpacing?: number;
	/** Minimum zoom multiplier relative to fit scale (`[0.5, 12]`). Defaults to `1`. */
	minZoom?: number;
	/** Maximum zoom multiplier relative to fit scale (`[minZoom, 12]`). Defaults to `5`. */
	maxZoom?: number;
	/** When `true`, displays a single page fitted inside the viewport. Defaults to `false`. */
	singlePage?: boolean;
	/** 0-based initial page index to display when a document loads. Defaults to `0`. */
	initialPage?: number;
	/** Whether to show the vertical scroll indicator. Defaults to `true`. */
	showsVerticalScrollIndicator?: boolean;
	/** Called after the PDF document metadata is loaded (`pageWidth`/`pageHeight` are in pt for the initial page). */
	onLoadComplete?: (event: PdfLoadCompleteEvent) => void;
	/** Called when the current 0-based page changes. */
	onPageChange?: (event: PdfPageChangeEvent) => void;
	/** Called when the normalized zoom multiplier (`1.0` = fit-width, or fit-page in `singlePage` mode) changes. */
	onScaleChange?: (event: PdfScaleChangeEvent) => void;
	/** Called when opening or parsing the PDF fails. */
	onError?: (event: PdfErrorEvent) => void;
}

const MIN_ZOOM_LIMIT = 0.5;
const MAX_ZOOM_LIMIT = 12;

function clampZoomBound(value: number, fallback: number, min: number, max: number): number {
	const resolved = Number.isFinite(value) ? value : fallback;
	return Math.max(min, Math.min(max, resolved));
}

export const PdfViewer: React.ForwardRefExoticComponent<
	PdfViewerProps & React.RefAttributes<PdfViewerRef>
> = React.forwardRef<PdfViewerRef, PdfViewerProps>(
	(
		{
			source,
			pageSpacing = 0,
			minZoom = 1,
			maxZoom = 5,
			singlePage = false,
			initialPage = 0,
			showsVerticalScrollIndicator = true,
			onLoadComplete,
			onPageChange,
			onScaleChange,
			onError,
			...rest
		},
		ref,
	) => {
		const nativeRef = useRef<React.ComponentRef<typeof PdfViewerNativeComponent>>(null);

		const safePageSpacing = Number.isFinite(pageSpacing) ? Math.max(0, pageSpacing) : 0;
		const safeMinZoom = clampZoomBound(minZoom, 1, MIN_ZOOM_LIMIT, MAX_ZOOM_LIMIT);
		const safeMaxZoom = clampZoomBound(maxZoom, 5, safeMinZoom, MAX_ZOOM_LIMIT);
		const safeInitialPage = Number.isFinite(initialPage) ? Math.max(0, Math.floor(initialPage)) : 0;

		const minZoomRef = useRef(safeMinZoom);
		minZoomRef.current = safeMinZoom;

		useImperativeHandle(
			ref,
			() => ({
				scrollToPage: (page: number, animated = true) => {
					if (nativeRef.current && Number.isFinite(page)) {
						Commands.scrollToPage(nativeRef.current, Math.max(0, Math.floor(page)), animated);
					}
				},
				setZoom: (scale: number, animated = true) => {
					if (nativeRef.current && Number.isFinite(scale)) {
						Commands.setZoom(nativeRef.current, scale, animated);
					}
				},
				resetZoom: (animated = true) => {
					if (nativeRef.current) {
						Commands.setZoom(nativeRef.current, minZoomRef.current, animated);
					}
				},
			}),
			[],
		);

		const handleLoadComplete = useCallback(
			(event: NativeSyntheticEvent<OnLoadCompleteEventPayload>) => {
				onLoadComplete?.(event.nativeEvent);
			},
			[onLoadComplete],
		);

		const handlePageChange = useCallback(
			(event: NativeSyntheticEvent<OnPageChangeEventPayload>) => {
				onPageChange?.(event.nativeEvent);
			},
			[onPageChange],
		);

		const handleScaleChange = useCallback(
			(event: NativeSyntheticEvent<OnScaleChangeEventPayload>) => {
				onScaleChange?.(event.nativeEvent);
			},
			[onScaleChange],
		);

		const handleError = useCallback(
			(event: NativeSyntheticEvent<OnErrorEventPayload>) => {
				onError?.({
					code: event.nativeEvent.code as PdfErrorCode,
					message: event.nativeEvent.message,
				});
			},
			[onError],
		);

		return (
			<PdfViewerNativeComponent
				{...rest}
				ref={nativeRef}
				source={source}
				pageSpacing={safePageSpacing}
				minZoom={safeMinZoom}
				maxZoom={safeMaxZoom}
				singlePage={singlePage}
				initialPage={safeInitialPage}
				showsVerticalScrollIndicator={showsVerticalScrollIndicator}
				onLoadComplete={onLoadComplete ? handleLoadComplete : undefined}
				onPageChange={onPageChange ? handlePageChange : undefined}
				onScaleChange={onScaleChange ? handleScaleChange : undefined}
				onError={onError ? handleError : undefined}
			/>
		);
	},
);

PdfViewer.displayName = 'PdfViewer';

export default PdfViewer;
