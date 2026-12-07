package com.reactnative.pdfviewer;

import android.graphics.RectF;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

/**
 * Pure-geometry layout model for all pages in unscaled (zoom = 1.0) document space.
 *
 * - Continuous mode: pages fit viewport width, stacked vertically with {@code pageSpacingPx}.
 *   If the entire document is shorter than the viewport (e.g. a single landscape A3 sheet in
 *   portrait orientation), it is vertically centered without stretching or white borders.
 * - Single-page mode: only the target page is shown, fit-contained and centered inside viewport.
 */
final class PdfDocumentLayout {

	static final class ReadingAnchor {
		final int pageIndex;
		final float normalizedY;
		final float anchorViewportRatio;

		ReadingAnchor(int pageIndex, float normalizedY, float anchorViewportRatio) {
			this.pageIndex = pageIndex;
			this.normalizedY = normalizedY;
			this.anchorViewportRatio = anchorViewportRatio;
		}
	}

	private final SystemPdfRendererBackend.PageSize[] mPageSizes;
	private final RectF[] mPageRects;
	private final int[] mVisiblePageIndices;
	private final float mViewportWidth;
	private final float mViewportHeight;
	private final float mDocumentWidth;
	private final float mDocumentHeight;
	private final boolean mSinglePage;

	PdfDocumentLayout(
		@NonNull SystemPdfRendererBackend.PageSize[] pageSizes,
		float viewportWidth,
		float viewportHeight,
		float pageSpacingPx,
		boolean singlePage,
		int singlePageIndex
	) {
		mPageSizes = pageSizes;
		mViewportWidth = Math.max(1f, viewportWidth);
		mViewportHeight = Math.max(1f, viewportHeight);
		mSinglePage = singlePage;

		int totalPages = pageSizes.length;
		if (totalPages == 0) {
			mPageRects = new RectF[0];
			mVisiblePageIndices = new int[0];
			mDocumentWidth = mViewportWidth;
			mDocumentHeight = mViewportHeight;
			return;
		}

		if (singlePage) {
			int idx = Math.max(0, Math.min(singlePageIndex, totalPages - 1));
			SystemPdfRendererBackend.PageSize sz = pageSizes[idx];
			float scale = Math.min(mViewportWidth / sz.widthPt, mViewportHeight / sz.heightPt);
			float w = sz.widthPt * scale;
			float h = sz.heightPt * scale;
			float left = (mViewportWidth - w) * 0.5f;
			float top = (mViewportHeight - h) * 0.5f;
			mVisiblePageIndices = new int[]{idx};
			mPageRects = new RectF[]{new RectF(left, top, left + w, top + h)};
			mDocumentWidth = mViewportWidth;
			mDocumentHeight = mViewportHeight;
			return;
		}

		mVisiblePageIndices = new int[totalPages];
		mPageRects = new RectF[totalPages];
		float y = 0f;
		float spacing = Math.max(0f, pageSpacingPx);
		for (int i = 0; i < totalPages; i++) {
			mVisiblePageIndices[i] = i;
			SystemPdfRendererBackend.PageSize sz = pageSizes[i];
			float h = mViewportWidth * (sz.heightPt / sz.widthPt);
			mPageRects[i] = new RectF(0f, y, mViewportWidth, y + h);
			y += h;
			if (i < totalPages - 1) {
				y += spacing;
			}
		}

		if (y < mViewportHeight) {
			float verticalOffset = (mViewportHeight - y) * 0.5f;
			for (RectF rect : mPageRects) {
				rect.offset(0f, verticalOffset);
			}
			mDocumentHeight = mViewportHeight;
		} else {
			mDocumentHeight = y;
		}
		mDocumentWidth = mViewportWidth;
	}

	int getLayoutPageCount() {
		return mPageRects.length;
	}

	int getTotalDocumentPageCount() {
		return mPageSizes.length;
	}

	boolean isSinglePage() {
		return mSinglePage;
	}

	float getViewportWidth() {
		return mViewportWidth;
	}

	float getViewportHeight() {
		return mViewportHeight;
	}

	float getDocumentWidth() {
		return mDocumentWidth;
	}

	float getDocumentHeight() {
		return mDocumentHeight;
	}

	int getDocumentPageIndex(int layoutSlot) {
		return mVisiblePageIndices[layoutSlot];
	}

	@NonNull
	RectF getPageRect(int layoutSlot) {
		return mPageRects[layoutSlot];
	}

	@NonNull
	SystemPdfRendererBackend.PageSize getPageSize(int documentPageIndex) {
		return mPageSizes[documentPageIndex];
	}

	/**
	 * Computes the unscaled fit-contain rect for an arbitrary page in single-page mode
	 * (used to prefetch adjacent pages cleanly without changing the active layout).
	 */
	@NonNull
	RectF computeSinglePageRect(int documentPageIndex) {
		int idx = Math.max(0, Math.min(documentPageIndex, mPageSizes.length - 1));
		SystemPdfRendererBackend.PageSize sz = mPageSizes[idx];
		float scale = Math.min(mViewportWidth / sz.widthPt, mViewportHeight / sz.heightPt);
		float w = sz.widthPt * scale;
		float h = sz.heightPt * scale;
		float left = (mViewportWidth - w) * 0.5f;
		float top = (mViewportHeight - h) * 0.5f;
		return new RectF(left, top, left + w, top + h);
	}

	int findLayoutSlotForDocumentPage(int documentPageIndex) {
		if (mPageRects.length == 0) return -1;
		if (!mSinglePage) {
			return Math.max(0, Math.min(documentPageIndex, mPageRects.length - 1));
		}
		return 0;
	}

	/**
	 * Binary-searches the first layout slot whose bottom >= {@code docTopY}.
	 */
	int findFirstVisibleSlot(float docTopY) {
		int lo = 0;
		int hi = mPageRects.length - 1;
		int ans = mPageRects.length;
		while (lo <= hi) {
			int mid = (lo + hi) >>> 1;
			if (mPageRects[mid].bottom >= docTopY) {
				ans = mid;
				hi = mid - 1;
			} else {
				lo = mid + 1;
			}
		}
		return ans;
	}

	/**
	 * Finds the dominant visible document page index at the viewport center.
	 */
	int findCurrentDocumentPage(float scrollY, float zoom) {
		if (mPageRects.length == 0) return 0;
		if (mSinglePage) return mVisiblePageIndices[0];
		float centerDocY = (scrollY + mViewportHeight * 0.5f) / Math.max(0.01f, zoom);
		int slot = findSlotClosestToDocY(centerDocY);
		return mVisiblePageIndices[slot];
	}

	@Nullable
	ReadingAnchor captureAnchor(float scrollY, float zoom) {
		if (mPageRects.length == 0) return null;
		float safeZoom = Math.max(0.01f, zoom);
		// At top of document, anchor to top so rotation keeps the user cleanly at page 0 top.
		float viewportRatio = scrollY <= 2f ? 0f : 0.35f;
		float docY = (scrollY + mViewportHeight * viewportRatio) / safeZoom;
		int slot = findSlotClosestToDocY(docY);
		RectF rect = mPageRects[slot];
		float h = Math.max(1f, rect.height());
		float normY = Math.max(0f, Math.min(1f, (docY - rect.top) / h));
		return new ReadingAnchor(mVisiblePageIndices[slot], normY, viewportRatio);
	}

	float scrollYForAnchor(@NonNull ReadingAnchor anchor, float zoom) {
		int slot = findLayoutSlotForDocumentPage(anchor.pageIndex);
		if (slot < 0) return 0f;
		RectF rect = mPageRects[slot];
		float targetDocY = rect.top + anchor.normalizedY * rect.height();
		return targetDocY * zoom - mViewportHeight * anchor.anchorViewportRatio;
	}

	float scrollYForPage(int documentPageIndex, float zoom) {
		int slot = findLayoutSlotForDocumentPage(documentPageIndex);
		if (slot < 0) return 0f;
		return mPageRects[slot].top * zoom;
	}

	private int findSlotClosestToDocY(float docY) {
		int lo = 0;
		int hi = mPageRects.length - 1;
		while (lo <= hi) {
			int mid = (lo + hi) >>> 1;
			RectF r = mPageRects[mid];
			if (docY < r.top) {
				hi = mid - 1;
			} else if (docY > r.bottom) {
				lo = mid + 1;
			} else {
				return mid;
			}
		}
		if (lo >= mPageRects.length) return mPageRects.length - 1;
		if (hi < 0) return 0;
		float distHi = Math.abs(docY - mPageRects[hi].bottom);
		float distLo = Math.abs(mPageRects[lo].top - docY);
		return distHi <= distLo ? hi : lo;
	}
}
