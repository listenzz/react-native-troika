package com.reactnative.pdfviewer;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.annotation.SuppressLint;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.SparseArray;
import android.view.GestureDetector;
import android.view.MotionEvent;
import android.view.ScaleGestureDetector;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewParent;
import android.view.animation.DecelerateInterpolator;
import android.widget.OverScroller;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.ReactContext;
import com.facebook.react.uimanager.UIManagerHelper;
import com.facebook.react.uimanager.events.Event;
import com.facebook.react.uimanager.events.EventDispatcher;

import java.io.File;
import java.util.Locale;
import java.util.Objects;

/**
 * Single-canvas native PDF viewer with dual-layer (base + 512px vector tiles) rendering,
 * focal-point pinch zoom, OverScroller inertial fling, animated double-tap zoom,
 * PagerView touch arbitration, and reading-position preservation across rotation and mode changes.
 */
@SuppressLint("ViewConstructor")
public class PdfViewerView extends View {

	private static final float MIN_ZOOM_LIMIT = 0.5f;
	private static final float MAX_ZOOM_LIMIT = 12f;
	private static final int TILE_SIZE_PX = 512;
	private static final int MAX_BASE_EDGE_PX = 2048;
	private static final float TILE_ACTIVATION_ZOOM = 1.15f;
	private static final float DOUBLE_TAP_TARGET_ZOOM = 2.5f;
	private static final int PREFETCH_RADIUS = 2;
	private static final int VIEWPORT_KEEP_RADIUS = 3;
	private static final float[] ZOOM_BUCKETS = new float[]{
		1.5f, 2.0f, 2.5f, 3.0f, 4.0f, 5.0f, 6.0f, 8.0f, 10.0f, 12.0f
	};
	private static final long SCROLLBAR_FADE_DELAY_MS = 900L;

	private final float mDensity;
	private final int mTouchSlop;
	private final Handler mMainHandler = new Handler(Looper.getMainLooper());
	private final PdfRenderScheduler mScheduler = new PdfRenderScheduler();
	private final PdfTileCache mCache;

	private final OverScroller mScroller;
	private final ScaleGestureDetector mScaleDetector;
	private final GestureDetector mGestureDetector;

	private final Paint mBitmapPaint = new Paint(Paint.FILTER_BITMAP_FLAG);
	private final Paint mScrollbarPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
	private final Rect mSrcRect = new Rect();
	private final RectF mDstRect = new RectF();
	private final RectF mScrollbarRect = new RectF();

	// Props (staged before commitProps so prop order never matters)
	@Nullable
	private String mSource;
	@Nullable
	private String mLoadedSource;
	private float mPageSpacingDp = 0f;
	private float mRawMinZoom = 1f;
	private float mRawMaxZoom = 5f;
	private float mMinZoom = 1f;
	private float mMaxZoom = 5f;
	private boolean mSinglePage = false;
	private int mInitialPage = 0;
	private boolean mShowsVerticalScrollIndicator = true;

	// Document & layout state
	@Nullable
	private volatile SystemPdfRendererBackend mBackend;
	@Nullable
	private SystemPdfRendererBackend.PageSize[] mPageSizes;
	@Nullable
	private PdfDocumentLayout mLayout;
	private int mSinglePageIndex = 0;
	private volatile int mDocumentGeneration = 0;
	private volatile int mLayoutGeneration = 0;
	private int mTileGeneration = 0;

	// Viewport transform state
	private float mZoom = 1f;
	private float mScrollX = 0f;
	private float mScrollY = 0f;
	private boolean mIsPinching = false;
	private boolean mIsFlinging = false;
	@Nullable
	private ValueAnimator mZoomAnimator;
	@Nullable
	private ValueAnimator mScrollAnimator;

	// Pending navigation & reporting state
	private int mPendingScrollPage = -1;
	private int mLastReportedPage = -1;
	private float mLastReportedScale = -1f;
	private volatile int mFirstVisiblePage = 0;
	private volatile int mLastVisiblePage = 0;
	private volatile int mTargetScrollPage = -1;
	private boolean mIsLongProgrammaticJump = false;
	private volatile int mActiveZoomBucket = 0;

	// Touch arbitration
	private float mDownX = 0f;
	private float mDownY = 0f;
	private boolean mDragAxisDecided = false;

	// Scrollbar visibility
	private float mScrollbarAlpha = 0f;
	@Nullable
	private ValueAnimator mScrollbarFadeAnimator;
	private final Runnable mHideScrollbarRunnable = this::fadeOutScrollbar;

	private volatile boolean mDestroyed = false;
	private boolean mSourceDirty = false;
	private boolean mLayoutDirty = false;
	private boolean mZoomBoundsDirty = false;

	public PdfViewerView(@NonNull Context context) {
		super(context);
		mCache = new PdfTileCache(context);
		mDensity = context.getResources().getDisplayMetrics().density;
		mTouchSlop = ViewConfiguration.get(context).getScaledTouchSlop();
		mScroller = new OverScroller(context);

		mScrollbarPaint.setColor(Color.argb(120, 60, 60, 67));
		mScrollbarPaint.setStyle(Paint.Style.FILL);

		mScaleDetector = new ScaleGestureDetector(context, new ScaleListener());
		mScaleDetector.setQuickScaleEnabled(false);
		mGestureDetector = new GestureDetector(context, new GestureListener());

		setClickable(true);
		setFocusable(true);
	}

	// ---- Props setters ----

	public void setSource(@Nullable String source) {
		if (!Objects.equals(mSource, source)) {
			mSource = source;
			mSourceDirty = true;
		}
	}

	public void setPageSpacing(float pageSpacingDp) {
		float clamped = Float.isFinite(pageSpacingDp) ? Math.max(0f, pageSpacingDp) : 0f;
		if (Math.abs(mPageSpacingDp - clamped) > 0.01f) {
			mPageSpacingDp = clamped;
			mLayoutDirty = true;
		}
	}

	public void setMinZoom(float minZoom) {
		float resolved = Float.isFinite(minZoom) ? minZoom : 1f;
		if (Math.abs(mRawMinZoom - resolved) > 0.001f) {
			mRawMinZoom = resolved;
			mZoomBoundsDirty = true;
		}
	}

	public void setMaxZoom(float maxZoom) {
		float resolved = Float.isFinite(maxZoom) ? maxZoom : 5f;
		if (Math.abs(mRawMaxZoom - resolved) > 0.001f) {
			mRawMaxZoom = resolved;
			mZoomBoundsDirty = true;
		}
	}

	public void setSinglePage(boolean singlePage) {
		if (mSinglePage != singlePage) {
			mSinglePage = singlePage;
			mLayoutDirty = true;
		}
	}

	public void setInitialPage(int initialPage) {
		mInitialPage = Math.max(0, initialPage);
	}

	public void setShowsVerticalScrollIndicator(boolean show) {
		mShowsVerticalScrollIndicator = show;
		if (!show) {
			mScrollbarAlpha = 0f;
			invalidate();
		}
	}

	public void commitProps() {
		if (mDestroyed) return;

		boolean zoomChanged = false;
		if (mZoomBoundsDirty) {
			mZoomBoundsDirty = false;
			float nextMin = Math.max(MIN_ZOOM_LIMIT, Math.min(MAX_ZOOM_LIMIT, mRawMinZoom));
			float nextMax = Math.max(nextMin, Math.min(MAX_ZOOM_LIMIT, mRawMaxZoom));
			if (Math.abs(nextMin - mMinZoom) > 0.001f || Math.abs(nextMax - mMaxZoom) > 0.001f) {
				mMinZoom = nextMin;
				mMaxZoom = nextMax;
				zoomChanged = true;
			}
		}

		if (mSourceDirty) {
			mSourceDirty = false;
			mLayoutDirty = false;
			if (!Objects.equals(mSource, mLoadedSource)) {
				loadDocument(mSource);
			}
			return;
		}

		if (mLayoutDirty && mPageSizes != null && getWidth() > 0 && getHeight() > 0) {
			mLayoutDirty = false;
			rebuildLayout(getWidth(), getHeight(), true);
			return;
		}

		if (zoomChanged && mLayout != null) {
			float clampedZoom = clampZoom(mZoom);
			if (Math.abs(clampedZoom - mZoom) > 0.001f) {
				applyZoomAtCenter(clampedZoom);
			}
		}
	}

	// ---- Commands ----

	public void scrollToPage(int page, boolean animated) {
		if (mDestroyed) return;
		int clampedPage = Math.max(0, page);
		if (mLayout == null || mPageSizes == null || mPageSizes.length == 0) {
			mPendingScrollPage = clampedPage;
			return;
		}
		int targetPage = Math.min(clampedPage, mPageSizes.length - 1);
		if (mSinglePage) {
			if (targetPage != mSinglePageIndex) {
				mSinglePageIndex = targetPage;
				rebuildLayout(getWidth(), getHeight(), false);
			}
			return;
		}
		float targetY = clampScrollY(mLayout.scrollYForPage(targetPage, mZoom));
		int currentPage = mLayout.findCurrentDocumentPage(mScrollY, mZoom);

		if (animated && Math.abs(targetY - mScrollY) > 1f) {
			boolean longJump = Math.abs(targetPage - currentPage) > 2;
			animateScrollY(mScrollY, targetY, targetPage, longJump);
		} else {
			cancelAnimations();
			mTargetScrollPage = -1;
			mIsLongProgrammaticJump = false;
			mScrollY = targetY;
			clampScroll();
			onViewportMoved(true);
		}
	}

	private void enqueueDestinationPages(int targetPage) {
		PdfDocumentLayout layout = mLayout;
		if (layout == null || layout.isSinglePage()) return;
		int total = layout.getLayoutPageCount();
		if (targetPage >= 0 && targetPage < total && mCache.getBase(targetPage) == null) {
			enqueueBaseRender(targetPage, layout.getPageRect(targetPage), PdfRenderScheduler.PRIORITY_VISIBLE_BASE);
		}
		if (targetPage + 1 < total && mCache.getBase(targetPage + 1) == null) {
			enqueueBaseRender(targetPage + 1, layout.getPageRect(targetPage + 1), PdfRenderScheduler.PRIORITY_VISIBLE_BASE);
		}
	}

	public void setZoom(float scale, boolean animated) {
		if (mDestroyed || mLayout == null || !Float.isFinite(scale)) return;
		float target = clampZoom(scale);
		float cx = getWidth() * 0.5f;
		float cy = getHeight() * 0.5f;
		if (animated && Math.abs(target - mZoom) > 0.01f) {
			animateZoom(mZoom, target, cx, cy);
		} else {
			cancelAnimations();
			zoomAroundFocalPoint(target, cx, cy);
			onZoomSettled();
		}
	}

	// ---- Document loading ----

	private void loadDocument(@Nullable String source) {
		cancelAnimations();
		mLoadedSource = source;
		mDocumentGeneration = mScheduler.nextGeneration();
		mLayoutGeneration++;
		mTileGeneration++;
		mCache.evictAll();
		mPageSizes = null;
		mLayout = null;
		mSinglePageIndex = 0;
		mPendingScrollPage = -1;
		mZoom = mMinZoom;
		mScrollX = 0f;
		mScrollY = 0f;
		mFirstVisiblePage = 0;
		mLastVisiblePage = 0;
		mLastReportedPage = -1;
		mLastReportedScale = -1f;
		mActiveZoomBucket = 0;

		SystemPdfRendererBackend oldBackend = mBackend;
		mBackend = null;
		if (oldBackend != null) {
			oldBackend.close();
		}

		invalidate();

		if (source == null || source.trim().isEmpty()) {
			return;
		}

		final int gen = mDocumentGeneration;
		final String requestedSource = source;
		final int hintWidth = getWidth() > 0 ? getWidth() : getResources().getDisplayMetrics().widthPixels;
		final int hintHeight = getHeight() > 0 ? getHeight() : getResources().getDisplayMetrics().heightPixels;
		final float spacingPx = mPageSpacingDp * mDensity;
		final boolean singlePageSnapshot = mSinglePage;
		final int initialPageSnapshot = mInitialPage;

		mScheduler.submit(PdfRenderScheduler.PRIORITY_DOCUMENT_OPEN, gen, () -> {
			if (mDestroyed || gen != mDocumentGeneration) return;
			File file = resolveLocalFile(requestedSource);
			if (file == null) {
				postError(gen, "INVALID_URI", "Invalid PDF file path or URI");
				return;
			}
			if (!file.exists() || !file.isFile()) {
				postError(gen, "FILE_NOT_FOUND", "PDF file not found: " + file.getPath());
				return;
			}
			if (file.length() <= 0) {
				postError(gen, "INVALID_PDF", "PDF file is empty: " + file.getPath());
				return;
			}

			SystemPdfRendererBackend backend = null;
			SystemPdfRendererBackend.PageSize[] sizes;
			try {
				backend = SystemPdfRendererBackend.open(file);
				sizes = backend.readAllPageSizes();
			} catch (SystemPdfRendererBackend.PdfOpenException e) {
				if (backend != null) {
					backend.close();
				}
				postError(gen, e.code, e.getMessage() != null ? e.getMessage() : "Failed to open PDF");
				return;
			} catch (Throwable t) {
				if (backend != null) {
					backend.close();
				}
				postError(gen, "INVALID_PDF", t.getMessage() != null ? t.getMessage() : "Failed to parse PDF document");
				return;
			}

			if (mDestroyed || gen != mDocumentGeneration) {
				backend.close();
				return;
			}
			if (sizes.length == 0) {
				backend.close();
				postError(gen, "EMPTY_PDF", "PDF document has zero pages");
				return;
			}

			// Pre-render the initial visible page(s) in the same background task so the very
			// first frame drawn on the UI thread already contains crisp ink (zero blank flash).
			PdfDocumentLayout preLayout = new PdfDocumentLayout(
				sizes,
				hintWidth,
				hintHeight,
				spacingPx,
				singlePageSnapshot,
				initialPageSnapshot
			);
			int startPage = Math.max(0, Math.min(initialPageSnapshot, sizes.length - 1));
			float startScrollY = preLayout.scrollYForPage(startPage, 1f);
			int firstSlot = preLayout.findFirstVisibleSlot(startScrollY);
			int slotCount = preLayout.getLayoutPageCount();
			SparseArray<Bitmap> preRendered = new SparseArray<>(2);
			for (int slot = firstSlot; slot < slotCount && preRendered.size() < 2; slot++) {
				if (mDestroyed || gen != mDocumentGeneration) {
					recycleBitmaps(preRendered);
					backend.close();
					return;
				}
				RectF pr = preLayout.getPageRect(slot);
				if (pr.top > startScrollY + hintHeight) {
					break;
				}
				int docPage = preLayout.getDocumentPageIndex(slot);
				Bitmap bmp = renderBaseBitmap(backend, docPage, sizes[docPage], pr);
				if (bmp != null) {
					preRendered.put(docPage, bmp);
				}
			}

			final SystemPdfRendererBackend openedBackend = backend;
			mMainHandler.post(() -> {
				if (mDestroyed || gen != mDocumentGeneration) {
					recycleBitmaps(preRendered);
					openedBackend.close();
					return;
				}
				mBackend = openedBackend;
				mPageSizes = sizes;
				int firstIdx = Math.min(Math.max(0, mInitialPage), sizes.length - 1);
				mSinglePageIndex = firstIdx;

				// Emit onLoadComplete BEFORE initial onScaleChange / onPageChange (matches iOS)
				SystemPdfRendererBackend.PageSize firstSize = sizes[firstIdx];
				dispatchEvent(new PdfViewerEvents.OnLoadCompleteEvent(
					getSurfaceId(), getId(), sizes.length, firstSize.widthPt, firstSize.heightPt
				));

				int vw = getWidth();
				int vh = getHeight();
				if (vw > 0 && vh > 0) {
					boolean preRenderMatches =
						singlePageSnapshot == mSinglePage
							&& vw <= hintWidth * 1.15f
							&& (!mSinglePage || vh <= hintHeight * 1.15f);
					if (!preRenderMatches) {
						recycleBitmaps(preRendered);
					}
					rebuildLayout(vw, vh, false, preRenderMatches ? preRendered : null);
				} else {
					recycleBitmaps(preRendered);
				}
			});
		});
	}

	private static void recycleBitmaps(@NonNull SparseArray<Bitmap> bitmaps) {
		for (int i = 0; i < bitmaps.size(); i++) {
			Bitmap bmp = bitmaps.valueAt(i);
			if (bmp != null && !bmp.isRecycled()) {
				bmp.recycle();
			}
		}
		bitmaps.clear();
	}

	private static boolean hasNonFileUriScheme(@NonNull String str) {
		int colon = str.indexOf(':');
		if (colon <= 0) return false;
		char first = str.charAt(0);
		if (!((first >= 'a' && first <= 'z') || (first >= 'A' && first <= 'Z'))) {
			return false;
		}
		for (int i = 1; i < colon; i++) {
			char c = str.charAt(i);
			boolean valid = (c >= 'a' && c <= 'z')
				|| (c >= 'A' && c <= 'Z')
				|| (c >= '0' && c <= '9')
				|| c == '+' || c == '-' || c == '.';
			if (!valid) return false;
		}
		String scheme = str.substring(0, colon).toLowerCase(Locale.US);
		return !"file".equals(scheme);
	}

	@Nullable
	private static File resolveLocalFile(@NonNull String source) {
		String trimmed = source.trim();
		if (trimmed.isEmpty() || hasNonFileUriScheme(trimmed)) {
			return null;
		}
		if (trimmed.length() >= 7 && trimmed.substring(0, 7).equalsIgnoreCase("file://")) {
			String rest = trimmed.substring(7);
			if (rest.length() >= 10 && rest.substring(0, 10).equalsIgnoreCase("localhost/")) {
				rest = rest.substring(9);
			}
			String decoded = Uri.decode(rest);
			if (decoded == null || !decoded.startsWith("/")) {
				return null;
			}
			return new File(decoded);
		}
		return new File(trimmed);
	}

	private void postError(int gen, @NonNull String code, @NonNull String message) {
		mMainHandler.post(() -> {
			if (mDestroyed || gen != mDocumentGeneration) return;
			dispatchEvent(new PdfViewerEvents.OnErrorEvent(getSurfaceId(), getId(), code, message));
		});
	}

	// ---- Layout & reading-position preservation ----

	@Override
	protected void onSizeChanged(int w, int h, int oldw, int oldh) {
		super.onSizeChanged(w, h, oldw, oldh);
		if (w <= 0 || h <= 0 || mPageSizes == null) return;
		boolean preserveReadingPosition = (oldw > 0 && oldh > 0 && mLayout != null);
		rebuildLayout(w, h, preserveReadingPosition);
	}

	private void rebuildLayout(int vw, int vh, boolean preserveAnchor) {
		rebuildLayout(vw, vh, preserveAnchor, null);
	}

	private void rebuildLayout(
		int vw,
		int vh,
		boolean preserveAnchor,
		@Nullable SparseArray<Bitmap> preRendered
	) {
		if (mPageSizes == null || mPageSizes.length == 0 || vw <= 0 || vh <= 0) {
			if (preRendered != null) {
				recycleBitmaps(preRendered);
			}
			return;
		}
		mLayoutDirty = false;

		PdfDocumentLayout.ReadingAnchor anchor = null;
		if (preserveAnchor && mLayout != null) {
			anchor = mLayout.captureAnchor(mScrollY, mZoom);
		}

		cancelAnimations();

		int pendingTarget = -1;
		if (mPendingScrollPage >= 0) {
			pendingTarget = Math.min(mPendingScrollPage, mPageSizes.length - 1);
			mPendingScrollPage = -1;
		}

		if (pendingTarget >= 0) {
			mSinglePageIndex = pendingTarget;
		} else if (mSinglePage && anchor != null) {
			mSinglePageIndex = Math.max(0, Math.min(anchor.pageIndex, mPageSizes.length - 1));
		} else {
			mSinglePageIndex = Math.max(0, Math.min(mSinglePageIndex, mPageSizes.length - 1));
		}

		boolean hadLayout = mLayout != null;
		boolean singlePageChanged = hadLayout && mLayout.isSinglePage() != mSinglePage;
		boolean viewportWidthChanged = !hadLayout || Math.abs(mLayout.getViewportWidth() - vw) > 1f;
		boolean viewportHeightChanged = !hadLayout || Math.abs(mLayout.getViewportHeight() - vh) > 1f;
		boolean baseCacheInvalidated = viewportWidthChanged || singlePageChanged || (mSinglePage && viewportHeightChanged);
		boolean resetZoom = !hadLayout || viewportWidthChanged || singlePageChanged || mSinglePage;

		mLayout = new PdfDocumentLayout(
			mPageSizes,
			vw,
			vh,
			mPageSpacingDp * mDensity,
			mSinglePage,
			mSinglePageIndex
		);

		if (resetZoom) {
			mZoom = mMinZoom;
			mActiveZoomBucket = 0;
		} else {
			mZoom = clampZoom(mZoom);
			mActiveZoomBucket = mZoom >= TILE_ACTIVATION_ZOOM
				? toBucketKey(quantizeZoomBucket(mZoom))
				: 0;
		}

		if (baseCacheInvalidated) {
			mLayoutGeneration++;
			mTileGeneration++;
			mCache.evictAll();
		} else if (resetZoom) {
			mTileGeneration++;
			mCache.evictTiles();
		}

		if (preRendered != null) {
			for (int i = 0; i < preRendered.size(); i++) {
				mCache.putBase(preRendered.keyAt(i), preRendered.valueAt(i));
			}
		}

		if (mSinglePage) {
			mScrollX = (mLayout.getDocumentWidth() * mZoom - vw) * 0.5f;
			mScrollY = (mLayout.getDocumentHeight() * mZoom - vh) * 0.5f;
		} else if (pendingTarget >= 0) {
			mScrollX = 0f;
			mScrollY = mLayout.scrollYForPage(pendingTarget, mZoom);
		} else if (anchor != null) {
			if (resetZoom) {
				mScrollX = 0f;
			}
			mScrollY = mLayout.scrollYForAnchor(anchor, mZoom);
		} else if (mInitialPage > 0) {
			int target = Math.min(mInitialPage, mLayout.getTotalDocumentPageCount() - 1);
			mScrollX = 0f;
			mScrollY = mLayout.scrollYForPage(target, mZoom);
		} else {
			mScrollX = 0f;
			mScrollY = 0f;
		}

		clampScroll();
		updateVisiblePageRange();
		notifyScaleIfChanged();
		notifyPageIfChanged();
		invalidate();
		schedulePrefetchIfIdle();
	}

	// ---- Rendering & tiling ----

	@Override
	protected void onDraw(@NonNull Canvas canvas) {
		super.onDraw(canvas);
		PdfDocumentLayout layout = mLayout;
		SystemPdfRendererBackend backend = mBackend;
		if (layout == null || backend == null || backend.isClosed() || layout.getLayoutPageCount() == 0) {
			return;
		}

		int vw = getWidth();
		int vh = getHeight();
		if (vw <= 0 || vh <= 0) return;

		int saveCount = canvas.save();
		canvas.clipRect(0, 0, vw, vh);

		float docTopY = mScrollY / mZoom;
		float docBottomY = (mScrollY + vh) / mZoom;

		int firstSlot = layout.findFirstVisibleSlot(docTopY);
		int slotCount = layout.getLayoutPageCount();
		boolean shouldRenderTiles = mZoom >= TILE_ACTIVATION_ZOOM;
		float targetTileZoom = shouldRenderTiles ? quantizeZoomBucket(mZoom) : 0f;
		int targetBucketInt = shouldRenderTiles ? toBucketKey(targetTileZoom) : 0;
		if (!isZooming()) {
			mActiveZoomBucket = targetBucketInt;
		}

		int firstVisPage = Integer.MAX_VALUE;
		int lastVisPage = -1;

		for (int slot = firstSlot; slot < slotCount; slot++) {
			RectF pageRect = layout.getPageRect(slot);
			if (pageRect.top > docBottomY) {
				break;
			}
			int docPage = layout.getDocumentPageIndex(slot);
			if (docPage < firstVisPage) firstVisPage = docPage;
			if (docPage > lastVisPage) lastVisPage = docPage;

			float screenLeft = pageRect.left * mZoom - mScrollX;
			float screenTop = pageRect.top * mZoom - mScrollY;
			float screenRight = pageRect.right * mZoom - mScrollX;
			float screenBottom = pageRect.bottom * mZoom - mScrollY;

			// Draw base bitmap atomically (white page background is already baked into the
			// rendered bitmap, avoiding a stark blank-white flash before pixels are ready).
			mDstRect.set(screenLeft, screenTop, screenRight, screenBottom);
			Bitmap baseBitmap = mCache.getBase(docPage);
			if (baseBitmap != null) {
				mSrcRect.set(0, 0, baseBitmap.getWidth(), baseBitmap.getHeight());
				canvas.drawBitmap(baseBitmap, mSrcRect, mDstRect, mBitmapPaint);
			} else if (!mIsLongProgrammaticJump || isNearTargetPage(docPage)) {
				enqueueBaseRender(docPage, pageRect, PdfRenderScheduler.PRIORITY_VISIBLE_BASE);
			}

			// High-resolution vector tile overlay when zoomed in
			if (shouldRenderTiles) {
				drawAndRequestTiles(
					canvas,
					docPage,
					pageRect,
					screenLeft,
					screenTop,
					screenRight - screenLeft,
					screenBottom - screenTop,
					vw,
					vh,
					targetTileZoom,
					targetBucketInt
				);
			}
		}

		if (lastVisPage >= 0) {
			if (firstVisPage != mFirstVisiblePage || lastVisPage != mLastVisiblePage) {
				mFirstVisiblePage = firstVisPage;
				mLastVisiblePage = lastVisPage;
				mCache.updateVisibleRange(firstVisPage, lastVisPage);
			}
		}

		drawVerticalScrollbar(canvas, layout, vw, vh);
		canvas.restoreToCount(saveCount);
	}

	private void drawAndRequestTiles(
		@NonNull Canvas canvas,
		int docPage,
		@NonNull RectF pageRect,
		float screenPageLeft,
		float screenPageTop,
		float screenPageW,
		float screenPageH,
		int vw,
		int vh,
		float targetTileZoom,
		int targetBucketInt
	) {
		int fullW = Math.max(1, Math.round(pageRect.width() * targetTileZoom));
		int fullH = Math.max(1, Math.round(pageRect.height() * targetTileZoom));
		int cols = (fullW + TILE_SIZE_PX - 1) / TILE_SIZE_PX;
		int rows = (fullH + TILE_SIZE_PX - 1) / TILE_SIZE_PX;

		// Visible fraction of this page in [0, 1]
		float visLeftFrac = Math.max(0f, (0f - screenPageLeft) / Math.max(1f, screenPageW));
		float visRightFrac = Math.min(1f, (vw - screenPageLeft) / Math.max(1f, screenPageW));
		float visTopFrac = Math.max(0f, (0f - screenPageTop) / Math.max(1f, screenPageH));
		float visBottomFrac = Math.min(1f, (vh - screenPageTop) / Math.max(1f, screenPageH));
		if (visLeftFrac >= visRightFrac || visTopFrac >= visBottomFrac) {
			return;
		}

		int colStart = Math.max(0, (int) Math.floor(visLeftFrac * fullW / TILE_SIZE_PX));
		int colEnd = Math.min(cols - 1, (int) Math.floor(visRightFrac * fullW / TILE_SIZE_PX));
		int rowStart = Math.max(0, (int) Math.floor(visTopFrac * fullH / TILE_SIZE_PX));
		int rowEnd = Math.min(rows - 1, (int) Math.floor(visBottomFrac * fullH / TILE_SIZE_PX));

		for (int row = rowStart; row <= rowEnd; row++) {
			int tileTop = row * TILE_SIZE_PX;
			int tileH = Math.min(TILE_SIZE_PX, fullH - tileTop);
			if (tileH <= 0) continue;

			float dstTop = screenPageTop + ((float) tileTop / fullH) * screenPageH;
			float dstBottom = screenPageTop + ((float) (tileTop + tileH) / fullH) * screenPageH;

			for (int col = colStart; col <= colEnd; col++) {
				int tileLeft = col * TILE_SIZE_PX;
				int tileW = Math.min(TILE_SIZE_PX, fullW - tileLeft);
				if (tileW <= 0) continue;

				PdfTileCache.TileKey key = new PdfTileCache.TileKey(docPage, targetBucketInt, col, row);
				Bitmap tile = mCache.getTile(key);
				if (tile != null) {
					float dstLeft = screenPageLeft + ((float) tileLeft / fullW) * screenPageW;
					float dstRight = screenPageLeft + ((float) (tileLeft + tileW) / fullW) * screenPageW;
					// Snap to integer pixel bounds to prevent 1px hairline seams between tiles
					mDstRect.set(
						(float) Math.floor(dstLeft),
						(float) Math.floor(dstTop),
						(float) Math.ceil(dstRight),
						(float) Math.ceil(dstBottom)
					);
					mSrcRect.set(0, 0, tile.getWidth(), tile.getHeight());
					canvas.drawBitmap(tile, mSrcRect, mDstRect, mBitmapPaint);
				} else if (!isZooming() && (!mIsLongProgrammaticJump || isNearTargetPage(docPage))) {
					enqueueTileRender(key, docPage, fullW, fullH, tileLeft, tileTop, tileW, tileH);
				}
			}
		}
	}

	@Nullable
	private static Bitmap renderBaseBitmap(
		@NonNull SystemPdfRendererBackend backend,
		int docPage,
		@NonNull SystemPdfRendererBackend.PageSize ptSize,
		@NonNull RectF pageRect
	) {
		int targetW = Math.max(1, Math.round(pageRect.width()));
		int targetH = Math.max(1, Math.round(pageRect.height()));
		float capScale = Math.min(1f, Math.min(
			(float) MAX_BASE_EDGE_PX / targetW,
			(float) MAX_BASE_EDGE_PX / targetH
		));
		int bmpW = Math.max(1, Math.round(targetW * capScale));
		int bmpH = Math.max(1, Math.round(targetH * capScale));
		Matrix m = new Matrix();
		m.setScale((float) bmpW / ptSize.widthPt, (float) bmpH / ptSize.heightPt);
		return backend.renderRegion(docPage, bmpW, bmpH, m);
	}

	private void enqueueBaseRender(int docPage, @NonNull RectF pageRect, int priority) {
		SystemPdfRendererBackend backend = mBackend;
		PdfDocumentLayout layout = mLayout;
		if (backend == null || layout == null || backend.isClosed()) return;
		if (mCache.getBase(docPage) != null) return;
		if (!mCache.markBasePending(docPage)) return;

		SystemPdfRendererBackend.PageSize ptSize = layout.getPageSize(docPage);
		int targetW = Math.max(1, Math.round(pageRect.width()));
		int targetH = Math.max(1, Math.round(pageRect.height()));
		float capScale = Math.min(1f, Math.min(
			(float) MAX_BASE_EDGE_PX / targetW,
			(float) MAX_BASE_EDGE_PX / targetH
		));
		final int bmpW = Math.max(1, Math.round(targetW * capScale));
		final int bmpH = Math.max(1, Math.round(targetH * capScale));
		final int docGen = mDocumentGeneration;
		final int layGen = mLayoutGeneration;

		boolean submitted = mScheduler.submit(priority, docGen, () -> {
			Bitmap bmp = null;
			boolean skipped = false;
			if (!mDestroyed && docGen == mDocumentGeneration && layGen == mLayoutGeneration) {
				if (!isPageNearViewport(docPage)) {
					skipped = true;
				} else if (!mCache.hasBase(docPage)) {
					Matrix m = new Matrix();
					m.setScale((float) bmpW / ptSize.widthPt, (float) bmpH / ptSize.heightPt);
					bmp = backend.renderRegion(docPage, bmpW, bmpH, m);
				}
			}
			final Bitmap rendered = bmp;
			final boolean wasSkipped = skipped;
			mMainHandler.post(() -> {
				if (mDestroyed || docGen != mDocumentGeneration || layGen != mLayoutGeneration) {
					if (rendered != null && !rendered.isRecycled()) {
						rendered.recycle();
					}
					return;
				}
				mCache.clearBasePending(docPage);
				if (rendered != null) {
					mCache.putBase(docPage, rendered);
					invalidate();
				} else if (wasSkipped && isPageNearViewport(docPage)) {
					invalidate();
				}
			});
		});

		if (!submitted) {
			mCache.clearBasePending(docPage);
		}
	}

	private void enqueueTileRender(
		@NonNull PdfTileCache.TileKey key,
		int docPage,
		int fullW,
		int fullH,
		int tileLeft,
		int tileTop,
		int tileW,
		int tileH
	) {
		SystemPdfRendererBackend backend = mBackend;
		PdfDocumentLayout layout = mLayout;
		if (backend == null || layout == null || backend.isClosed()) return;
		if (mCache.getTile(key) != null) return;
		if (!mCache.markTilePending(key)) return;

		SystemPdfRendererBackend.PageSize ptSize = layout.getPageSize(docPage);
		final int docGen = mDocumentGeneration;
		final int layGen = mLayoutGeneration;
		final int tileGen = mTileGeneration;

		boolean submitted = mScheduler.submit(PdfRenderScheduler.PRIORITY_VISIBLE_TILE, docGen, () -> {
			Bitmap bmp = null;
			boolean skipped = false;
			if (!mDestroyed && docGen == mDocumentGeneration && layGen == mLayoutGeneration) {
				if (key.zoomBucket != mActiveZoomBucket || !isPageNearViewport(docPage)) {
					skipped = true;
				} else if (!mCache.hasTile(key)) {
					Matrix m = new Matrix();
					m.setScale((float) fullW / ptSize.widthPt, (float) fullH / ptSize.heightPt);
					m.postTranslate(-tileLeft, -tileTop);
					bmp = backend.renderRegion(docPage, tileW, tileH, m);
				}
			}
			final Bitmap rendered = bmp;
			final boolean wasSkipped = skipped;
			mMainHandler.post(() -> {
				if (mDestroyed
					|| docGen != mDocumentGeneration
					|| layGen != mLayoutGeneration
					|| tileGen != mTileGeneration) {
					if (rendered != null && !rendered.isRecycled()) {
						rendered.recycle();
					}
					return;
				}
				mCache.clearTilePending(key);
				if (rendered != null) {
					if (key.zoomBucket == mActiveZoomBucket) {
						mCache.putTile(key, rendered);
						invalidate();
					} else if (!rendered.isRecycled()) {
						rendered.recycle();
					}
				} else if (wasSkipped && key.zoomBucket == mActiveZoomBucket && isPageNearViewport(docPage)) {
					invalidate();
				}
			});
		});

		if (!submitted) {
			mCache.clearTilePending(key);
		}
	}

	private boolean isNearTargetPage(int docPage) {
		int target = mTargetScrollPage;
		return target >= 0 && Math.abs(docPage - target) <= 1;
	}

	private boolean isPageNearViewport(int docPage) {
		if (isNearTargetPage(docPage)) {
			return true;
		}
		return docPage >= mFirstVisiblePage - VIEWPORT_KEEP_RADIUS
			&& docPage <= mLastVisiblePage + VIEWPORT_KEEP_RADIUS;
	}

	private boolean isZooming() {
		return mIsPinching || mZoomAnimator != null;
	}

	private void schedulePrefetchIfIdle() {
		PdfDocumentLayout layout = mLayout;
		if (layout == null || isZooming() || mIsFlinging) return;

		// Pin/promote currently visible pages before prefetching off-screen neighbors
		mCache.updateVisibleRange(mFirstVisiblePage, mLastVisiblePage);

		if (mSinglePage) {
			int totalDoc = layout.getTotalDocumentPageCount();
			if (totalDoc <= 1) return;
			int cur = mSinglePageIndex;
			if (cur - 1 >= 0 && mCache.getBase(cur - 1) == null) {
				enqueueBaseRender(cur - 1, layout.computeSinglePageRect(cur - 1), PdfRenderScheduler.PRIORITY_PREFETCH);
			}
			if (cur + 1 < totalDoc && mCache.getBase(cur + 1) == null) {
				enqueueBaseRender(cur + 1, layout.computeSinglePageRect(cur + 1), PdfRenderScheduler.PRIORITY_PREFETCH);
			}
			return;
		}

		int total = layout.getLayoutPageCount();
		if (total <= 1) return;
		// Enqueue farthest pages first so LIFO scheduler renders immediate +1 / -1 neighbors first
		for (int dist = PREFETCH_RADIUS; dist >= 1; dist--) {
			int prevSlot = mFirstVisiblePage - dist;
			if (prevSlot >= 0) {
				int docPage = layout.getDocumentPageIndex(prevSlot);
				if (mCache.getBase(docPage) == null) {
					enqueueBaseRender(docPage, layout.getPageRect(prevSlot), PdfRenderScheduler.PRIORITY_PREFETCH);
				}
			}
			int nextSlot = mLastVisiblePage + dist;
			if (nextSlot < total) {
				int docPage = layout.getDocumentPageIndex(nextSlot);
				if (mCache.getBase(docPage) == null) {
					enqueueBaseRender(docPage, layout.getPageRect(nextSlot), PdfRenderScheduler.PRIORITY_PREFETCH);
				}
			}
		}
	}

	private float quantizeZoomBucket(float zoom) {
		float clamped = Math.min(zoom, mMaxZoom);
		for (float bucket : ZOOM_BUCKETS) {
			if (bucket >= clamped - 0.05f) {
				return Math.min(bucket, mMaxZoom);
			}
		}
		return clamped;
	}

	private static int toBucketKey(float zoomBucket) {
		return Math.round(zoomBucket * 100f);
	}

	private void drawVerticalScrollbar(@NonNull Canvas canvas, @NonNull PdfDocumentLayout layout, int vw, int vh) {
		if (!mShowsVerticalScrollIndicator || mScrollbarAlpha <= 0.01f) return;
		float contentH = layout.getDocumentHeight() * mZoom;
		if (contentH <= vh + 2f) return;

		float barWidth = 3f * mDensity;
		float margin = 3f * mDensity;
		float minThumbH = 32f * mDensity;
		float trackH = vh - margin * 2f;
		float thumbH = Math.max(minThumbH, Math.min(trackH, trackH * (vh / contentH)));
		float progress = Math.max(0f, Math.min(1f, mScrollY / Math.max(1f, contentH - vh)));
		float thumbTop = margin + progress * (trackH - thumbH);

		mScrollbarPaint.setAlpha(Math.round(135f * mScrollbarAlpha));
		mScrollbarRect.set(vw - margin - barWidth, thumbTop, vw - margin, thumbTop + thumbH);
		canvas.drawRoundRect(mScrollbarRect, barWidth * 0.5f, barWidth * 0.5f, mScrollbarPaint);
	}

	private void wakeScrollbar() {
		if (!mShowsVerticalScrollIndicator || mLayout == null) return;
		if (mLayout.getDocumentHeight() * mZoom <= getHeight() + 2f) return;
		if (mScrollbarFadeAnimator != null) {
			mScrollbarFadeAnimator.cancel();
			mScrollbarFadeAnimator = null;
		}
		mMainHandler.removeCallbacks(mHideScrollbarRunnable);
		mScrollbarAlpha = 1f;
		mMainHandler.postDelayed(mHideScrollbarRunnable, SCROLLBAR_FADE_DELAY_MS);
	}

	private void fadeOutScrollbar() {
		if (mDestroyed || mScrollbarAlpha <= 0f) return;
		if (mScrollbarFadeAnimator != null) {
			mScrollbarFadeAnimator.cancel();
		}
		mScrollbarFadeAnimator = ValueAnimator.ofFloat(mScrollbarAlpha, 0f);
		mScrollbarFadeAnimator.setDuration(250L);
		mScrollbarFadeAnimator.addUpdateListener(anim -> {
			mScrollbarAlpha = (float) anim.getAnimatedValue();
			invalidate();
		});
		mScrollbarFadeAnimator.start();
	}

	// ---- Gestures, physics & parent touch arbitration ----

	@Override
	@SuppressLint("ClickableViewAccessibility")
	public boolean onTouchEvent(MotionEvent event) {
		if (mLayout == null) {
			return super.onTouchEvent(event);
		}

		int action = event.getActionMasked();
		boolean canPanHorizontally = getMaxScrollX() > 0.5f;

		if (action == MotionEvent.ACTION_DOWN) {
			mDownX = event.getX();
			mDownY = event.getY();
			mDragAxisDecided = false;
			if (canPanHorizontally || event.getPointerCount() > 1) {
				requestParentDisallowIntercept(true);
			}
		} else if (action == MotionEvent.ACTION_POINTER_DOWN) {
			requestParentDisallowIntercept(true);
		} else if (action == MotionEvent.ACTION_MOVE) {
			if (isZooming() || event.getPointerCount() > 1) {
				requestParentDisallowIntercept(true);
			} else if (!mDragAxisDecided) {
				float totalDx = event.getX() - mDownX;
				float totalDy = event.getY() - mDownY;
				if (Math.abs(totalDx) > mTouchSlop || Math.abs(totalDy) > mTouchSlop) {
					mDragAxisDecided = true;
					if (Math.abs(totalDy) >= Math.abs(totalDx)) {
						requestParentDisallowIntercept(true);
					} else if (canPanHorizontally) {
						boolean canPanLeft = totalDx > 0 && mScrollX > 0.5f;
						boolean canPanRight = totalDx < 0 && mScrollX < getMaxScrollX() - 0.5f;
						requestParentDisallowIntercept(canPanLeft || canPanRight);
					} else {
						requestParentDisallowIntercept(false);
					}
				}
			}
		} else if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
			requestParentDisallowIntercept(false);
		}

		boolean handledScale = mScaleDetector.onTouchEvent(event);
		boolean handledGesture = mGestureDetector.onTouchEvent(event);

		if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_CANCEL) {
			if (mIsPinching && !mScaleDetector.isInProgress()) {
				onZoomSettled();
			} else if (!mIsFlinging && !isZooming()) {
				schedulePrefetchIfIdle();
			}
		}

		return handledScale || handledGesture || super.onTouchEvent(event);
	}

	private void requestParentDisallowIntercept(boolean disallow) {
		ViewParent parent = getParent();
		if (parent != null) {
			parent.requestDisallowInterceptTouchEvent(disallow);
		}
	}

	@Override
	public void computeScroll() {
		if (mScroller.computeScrollOffset()) {
			mScrollX = mScroller.getCurrX();
			mScrollY = mScroller.getCurrY();
			clampScroll();
			onViewportMoved(false);
			postInvalidateOnAnimation();
		} else if (mIsFlinging) {
			mIsFlinging = false;
			schedulePrefetchIfIdle();
		}
	}

	private void onViewportMoved(boolean triggerPrefetch) {
		updateVisiblePageRange();
		wakeScrollbar();
		notifyPageIfChanged();
		invalidate();
		if (triggerPrefetch) {
			schedulePrefetchIfIdle();
		}
	}

	private void onZoomSettled() {
		if (mDestroyed) return;
		mIsPinching = false;
		mActiveZoomBucket = mZoom >= TILE_ACTIVATION_ZOOM
			? toBucketKey(quantizeZoomBucket(mZoom))
			: 0;
		notifyScaleIfChanged();
		notifyPageIfChanged();
		invalidate();
		schedulePrefetchIfIdle();
	}

	private void zoomAroundFocalPoint(float targetZoom, float focalX, float focalY) {
		float oldZoom = mZoom;
		float newZoom = clampZoom(targetZoom);
		if (Math.abs(newZoom - oldZoom) < 0.0001f) return;

		float docX = (focalX + mScrollX) / oldZoom;
		float docY = (focalY + mScrollY) / oldZoom;
		mZoom = newZoom;
		mScrollX = docX * newZoom - focalX;
		mScrollY = docY * newZoom - focalY;
		clampScroll();
		updateVisiblePageRange();
		wakeScrollbar();
		notifyScaleIfChanged();
		notifyPageIfChanged();
		invalidate();
	}

	private void applyZoomAtCenter(float targetZoom) {
		zoomAroundFocalPoint(targetZoom, getWidth() * 0.5f, getHeight() * 0.5f);
		onZoomSettled();
	}

	private void animateZoom(float fromZoom, float toZoom, float focalX, float focalY) {
		cancelAnimations();
		final float anchorDocX = (focalX + mScrollX) / fromZoom;
		final float anchorDocY = (focalY + mScrollY) / fromZoom;

		ValueAnimator animator = ValueAnimator.ofFloat(fromZoom, toZoom);
		mZoomAnimator = animator;
		animator.setDuration(240L);
		animator.setInterpolator(new DecelerateInterpolator());
		animator.addUpdateListener(anim -> {
			if (mDestroyed || mZoomAnimator != anim) return;
			float z = (float) anim.getAnimatedValue();
			mZoom = z;
			mScrollX = anchorDocX * z - focalX;
			mScrollY = anchorDocY * z - focalY;
			clampScroll();
			updateVisiblePageRange();
			notifyScaleIfChanged();
			notifyPageIfChanged();
			invalidate();
		});
		animator.addListener(new AnimatorListenerAdapter() {
			private boolean mCancelled = false;

			@Override
			public void onAnimationCancel(Animator animation) {
				mCancelled = true;
				if (mZoomAnimator == animation) {
					mZoomAnimator = null;
					mActiveZoomBucket = mZoom >= TILE_ACTIVATION_ZOOM
						? toBucketKey(quantizeZoomBucket(mZoom))
						: 0;
					if (!mDestroyed) {
						invalidate();
					}
				}
			}

			@Override
			public void onAnimationEnd(Animator animation) {
				if (mCancelled || mDestroyed || mZoomAnimator != animation) return;
				mZoomAnimator = null;
				onZoomSettled();
			}
		});
		animator.start();
	}

	private void animateScrollY(float fromY, float toY, int targetPage, boolean longJump) {
		cancelAnimations();
		mTargetScrollPage = targetPage;
		mIsLongProgrammaticJump = longJump;
		enqueueDestinationPages(targetPage);

		ValueAnimator animator = ValueAnimator.ofFloat(fromY, toY);
		mScrollAnimator = animator;
		animator.setDuration(280L);
		animator.setInterpolator(new DecelerateInterpolator());
		animator.addUpdateListener(anim -> {
			if (mDestroyed || mScrollAnimator != anim) return;
			mScrollY = (float) anim.getAnimatedValue();
			clampScroll();
			onViewportMoved(false);
		});
		animator.addListener(new AnimatorListenerAdapter() {
			private boolean mCancelled = false;

			@Override
			public void onAnimationCancel(Animator animation) {
				mCancelled = true;
				if (mScrollAnimator == animation) {
					mScrollAnimator = null;
					mTargetScrollPage = -1;
					mIsLongProgrammaticJump = false;
					if (!mDestroyed) {
						invalidate();
					}
				}
			}

			@Override
			public void onAnimationEnd(Animator animation) {
				if (mCancelled || mDestroyed || mScrollAnimator != animation) return;
				mScrollAnimator = null;
				mTargetScrollPage = -1;
				mIsLongProgrammaticJump = false;
				schedulePrefetchIfIdle();
				invalidate();
			}
		});
		animator.start();
	}

	private void cancelAnimations() {
		if (!mScroller.isFinished()) {
			mScroller.forceFinished(true);
		}
		mIsFlinging = false;
		if (mZoomAnimator != null) {
			mZoomAnimator.cancel();
			mZoomAnimator = null;
		}
		if (mScrollAnimator != null) {
			mScrollAnimator.cancel();
			mScrollAnimator = null;
			mTargetScrollPage = -1;
			mIsLongProgrammaticJump = false;
		}
	}

	private float clampZoom(float zoom) {
		return Math.max(mMinZoom, Math.min(mMaxZoom, zoom));
	}

	private float getMaxScrollX() {
		if (mLayout == null) return 0f;
		return Math.max(0f, mLayout.getDocumentWidth() * mZoom - getWidth());
	}

	private float getMaxScrollY() {
		if (mLayout == null) return 0f;
		return Math.max(0f, mLayout.getDocumentHeight() * mZoom - getHeight());
	}

	private float clampScrollY(float y) {
		if (mLayout == null) return 0f;
		float scaledH = mLayout.getDocumentHeight() * mZoom;
		int vh = getHeight();
		if (scaledH <= vh) {
			return -(vh - scaledH) * 0.5f;
		}
		return Math.max(0f, Math.min(y, scaledH - vh));
	}

	private void clampScroll() {
		if (mLayout == null) return;
		int vw = getWidth();
		int vh = getHeight();
		float scaledW = mLayout.getDocumentWidth() * mZoom;
		float scaledH = mLayout.getDocumentHeight() * mZoom;

		if (scaledW <= vw) {
			mScrollX = -(vw - scaledW) * 0.5f;
		} else {
			mScrollX = Math.max(0f, Math.min(mScrollX, scaledW - vw));
		}

		if (scaledH <= vh) {
			mScrollY = -(vh - scaledH) * 0.5f;
		} else {
			mScrollY = Math.max(0f, Math.min(mScrollY, scaledH - vh));
		}
	}

	private void updateVisiblePageRange() {
		PdfDocumentLayout layout = mLayout;
		if (layout == null || layout.getLayoutPageCount() == 0) return;
		float docTop = mScrollY / mZoom;
		float docBottom = (mScrollY + getHeight()) / mZoom;
		int firstSlot = layout.findFirstVisibleSlot(docTop);
		int count = layout.getLayoutPageCount();
		if (firstSlot >= count) {
			firstSlot = count - 1;
		}
		int lastSlot = firstSlot;
		for (int s = firstSlot; s < count; s++) {
			if (layout.getPageRect(s).top > docBottom) break;
			lastSlot = s;
		}
		mFirstVisiblePage = layout.getDocumentPageIndex(firstSlot);
		mLastVisiblePage = layout.getDocumentPageIndex(lastSlot);
		mCache.updateVisibleRange(mFirstVisiblePage, mLastVisiblePage);
	}

	private class ScaleListener extends ScaleGestureDetector.SimpleOnScaleGestureListener {
		@Override
		public boolean onScaleBegin(@NonNull ScaleGestureDetector detector) {
			cancelAnimations();
			mIsPinching = true;
			return true;
		}

		@Override
		public boolean onScale(@NonNull ScaleGestureDetector detector) {
			float factor = detector.getScaleFactor();
			if (!Float.isFinite(factor) || factor <= 0f) return false;
			zoomAroundFocalPoint(mZoom * factor, detector.getFocusX(), detector.getFocusY());
			return true;
		}

		@Override
		public void onScaleEnd(@NonNull ScaleGestureDetector detector) {
			onZoomSettled();
		}
	}

	private class GestureListener extends GestureDetector.SimpleOnGestureListener {
		@Override
		public boolean onDown(@NonNull MotionEvent e) {
			cancelAnimations();
			return true;
		}

		@Override
		public boolean onScroll(
			@Nullable MotionEvent e1,
			@NonNull MotionEvent e2,
			float distanceX,
			float distanceY
		) {
			if (isZooming()) return false;
			mScrollX += distanceX;
			mScrollY += distanceY;
			clampScroll();
			onViewportMoved(false);
			return true;
		}

		@Override
		public boolean onFling(
			@Nullable MotionEvent e1,
			@NonNull MotionEvent e2,
			float velocityX,
			float velocityY
		) {
			if (isZooming() || mLayout == null) return false;
			int maxX = Math.round(getMaxScrollX());
			int maxY = Math.round(getMaxScrollY());
			if (maxX <= 0 && maxY <= 0) return false;

			int startX = Math.round(mScrollX);
			int startY = Math.round(mScrollY);
			int minX = maxX > 0 ? 0 : startX;
			int boundMaxX = maxX > 0 ? maxX : startX;
			int minY = maxY > 0 ? 0 : startY;
			int boundMaxY = maxY > 0 ? maxY : startY;

			mIsFlinging = true;
			mScroller.fling(
				startX,
				startY,
				maxX > 0 ? Math.round(-velocityX) : 0,
				maxY > 0 ? Math.round(-velocityY) : 0,
				minX,
				boundMaxX,
				minY,
				boundMaxY
			);
			postInvalidateOnAnimation();
			return true;
		}

		@Override
		public boolean onDoubleTap(@NonNull MotionEvent e) {
			if (e.getPointerCount() > 1 || mLayout == null) return false;
			float targetZoom = (mZoom > mMinZoom + 0.08f)
				? mMinZoom
				: Math.min(mMaxZoom, Math.max(mMinZoom, DOUBLE_TAP_TARGET_ZOOM));
			if (Math.abs(targetZoom - mZoom) < 0.01f) {
				return false;
			}
			animateZoom(mZoom, targetZoom, e.getX(), e.getY());
			return true;
		}
	}

	// ---- Event dispatch ----

	private void notifyPageIfChanged() {
		PdfDocumentLayout layout = mLayout;
		if (layout == null || layout.getTotalDocumentPageCount() == 0) return;
		int page = layout.findCurrentDocumentPage(mScrollY, mZoom);
		if (page != mLastReportedPage) {
			mLastReportedPage = page;
			dispatchEvent(new PdfViewerEvents.OnPageChangeEvent(
				getSurfaceId(), getId(), page, layout.getTotalDocumentPageCount()
			));
		}
	}

	private void notifyScaleIfChanged() {
		float rounded = Math.round(mZoom * 100f) / 100f;
		if (Math.abs(rounded - mLastReportedScale) >= 0.005f) {
			mLastReportedScale = rounded;
			dispatchEvent(new PdfViewerEvents.OnScaleChangeEvent(getSurfaceId(), getId(), rounded));
		}
	}

	private int getSurfaceId() {
		return UIManagerHelper.getSurfaceId(this);
	}

	private void dispatchEvent(@NonNull Event<?> event) {
		Context ctx = getContext();
		if (ctx instanceof ReactContext) {
			EventDispatcher dispatcher = UIManagerHelper.getEventDispatcherForReactTag((ReactContext) ctx, getId());
			if (dispatcher != null) {
				dispatcher.dispatchEvent(event);
			}
		}
	}

	// ---- Lifecycle & cleanup ----

	@Override
	protected void onDetachedFromWindow() {
		super.onDetachedFromWindow();
		cancelAnimations();
		mMainHandler.removeCallbacks(mHideScrollbarRunnable);
		if (mScrollbarFadeAnimator != null) {
			mScrollbarFadeAnimator.cancel();
			mScrollbarFadeAnimator = null;
		}
		mScrollbarAlpha = 0f;
	}

	public void destroy() {
		if (mDestroyed) return;
		mDestroyed = true;
		cancelAnimations();
		// Only cancel scrollbar timer so posted worker-completion Runnables still run their
		// mDestroyed branch to close any in-flight PdfRenderer and recycle rendered bitmaps.
		mMainHandler.removeCallbacks(mHideScrollbarRunnable);
		if (mScrollbarFadeAnimator != null) {
			mScrollbarFadeAnimator.cancel();
			mScrollbarFadeAnimator = null;
		}
		mScheduler.shutdown();
		mCache.evictAll();
		SystemPdfRendererBackend backend = mBackend;
		mBackend = null;
		if (backend != null) {
			backend.close();
		}
		mLayout = null;
		mPageSizes = null;
	}
}
