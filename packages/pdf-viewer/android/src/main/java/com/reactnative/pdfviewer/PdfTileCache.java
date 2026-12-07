package com.reactnative.pdfviewer;

import android.app.ActivityManager;
import android.content.Context;
import android.graphics.Bitmap;
import android.util.LruCache;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import java.util.HashSet;
import java.util.Iterator;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Dual-layer bounded LRU bitmap cache with visible-page pinning:
 * - Base layer: fit-width (or fit-page in single-page mode) 1x page bitmaps.
 * - Pinned visible pages: currently visible pages are pinned outside LRU eviction so
 *   background prefetch can never evict an on-screen page and cause white flashes.
 * - Tile layer: zoomed 512px sub-region bitmaps keyed by (page, zoomBucket, col, row).
 *
 * Pending render sets are mutated exclusively on the UI thread; worker threads may only
 * perform read-only existence checks via {@link #hasBase(int)} and {@link #hasTile(TileKey)}.
 */
final class PdfTileCache {

	static final class TileKey {
		final int pageIndex;
		final int zoomBucket;
		final int col;
		final int row;
		private final int hash;

		TileKey(int pageIndex, int zoomBucket, int col, int row) {
			this.pageIndex = pageIndex;
			this.zoomBucket = zoomBucket;
			this.col = col;
			this.row = row;
			this.hash = Objects.hash(pageIndex, zoomBucket, col, row);
		}

		@Override
		public boolean equals(Object o) {
			if (this == o) return true;
			if (!(o instanceof TileKey)) return false;
			TileKey other = (TileKey) o;
			return pageIndex == other.pageIndex
				&& zoomBucket == other.zoomBucket
				&& col == other.col
				&& row == other.row;
		}

		@Override
		public int hashCode() {
			return hash;
		}
	}

	private final LruCache<Integer, Bitmap> mBaseCache;
	private final LruCache<TileKey, Bitmap> mTileCache;
	private final ConcurrentHashMap<Integer, Bitmap> mPinnedBase = new ConcurrentHashMap<>();
	private final Set<Integer> mPendingBase = new HashSet<>();
	private final Set<TileKey> mPendingTiles = new HashSet<>();

	private int mPinnedFirst = 0;
	private int mPinnedLast = 0;

	PdfTileCache(@NonNull Context context) {
		ActivityManager am = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
		boolean lowRam = am != null && am.isLowRamDevice();
		int baseBudget = lowRam ? (24 * 1024 * 1024) : (48 * 1024 * 1024);
		int tileBudget = lowRam ? (24 * 1024 * 1024) : (48 * 1024 * 1024);

		mBaseCache = new LruCache<Integer, Bitmap>(baseBudget) {
			@Override
			protected int sizeOf(@NonNull Integer key, @NonNull Bitmap value) {
				return value.getByteCount();
			}
		};

		mTileCache = new LruCache<TileKey, Bitmap>(tileBudget) {
			@Override
			protected int sizeOf(@NonNull TileKey key, @NonNull Bitmap value) {
				return value.getByteCount();
			}
		};
	}

	void updateVisibleRange(int firstPage, int lastPage) {
		mPinnedFirst = firstPage;
		mPinnedLast = lastPage;

		Iterator<Map.Entry<Integer, Bitmap>> it = mPinnedBase.entrySet().iterator();
		while (it.hasNext()) {
			int page = it.next().getKey();
			if (page < firstPage || page > lastPage) {
				it.remove();
			}
		}
		for (int p = firstPage; p <= lastPage; p++) {
			Bitmap cached = mBaseCache.get(p);
			if (cached != null && !cached.isRecycled()) {
				mPinnedBase.put(p, cached);
			}
		}
	}

	/** Thread-safe read-only check without pinning side-effects (safe to call from worker thread). */
	boolean hasBase(int pageIndex) {
		Bitmap pinned = mPinnedBase.get(pageIndex);
		if (pinned != null && !pinned.isRecycled()) {
			return true;
		}
		Bitmap bmp = mBaseCache.get(pageIndex);
		return bmp != null && !bmp.isRecycled();
	}

	/** Main-thread lookup with visible-page pinning. */
	@Nullable
	Bitmap getBase(int pageIndex) {
		Bitmap pinned = mPinnedBase.get(pageIndex);
		if (pinned != null && !pinned.isRecycled()) {
			mBaseCache.get(pageIndex);
			return pinned;
		}
		Bitmap bmp = mBaseCache.get(pageIndex);
		if (bmp != null && !bmp.isRecycled()) {
			if (pageIndex >= mPinnedFirst && pageIndex <= mPinnedLast) {
				mPinnedBase.put(pageIndex, bmp);
			}
			return bmp;
		}
		return null;
	}

	void putBase(int pageIndex, @NonNull Bitmap bitmap) {
		mBaseCache.put(pageIndex, bitmap);
		if (pageIndex >= mPinnedFirst && pageIndex <= mPinnedLast) {
			mPinnedBase.put(pageIndex, bitmap);
		}
	}

	boolean markBasePending(int pageIndex) {
		return mPendingBase.add(pageIndex);
	}

	void clearBasePending(int pageIndex) {
		mPendingBase.remove(pageIndex);
	}

	/** Thread-safe read-only check (safe to call from worker thread). */
	boolean hasTile(@NonNull TileKey key) {
		Bitmap bmp = mTileCache.get(key);
		return bmp != null && !bmp.isRecycled();
	}

	@Nullable
	Bitmap getTile(@NonNull TileKey key) {
		Bitmap bmp = mTileCache.get(key);
		return (bmp != null && !bmp.isRecycled()) ? bmp : null;
	}

	void putTile(@NonNull TileKey key, @NonNull Bitmap bitmap) {
		mTileCache.put(key, bitmap);
	}

	boolean markTilePending(@NonNull TileKey key) {
		return mPendingTiles.add(key);
	}

	void clearTilePending(@NonNull TileKey key) {
		mPendingTiles.remove(key);
	}

	void evictTiles() {
		mTileCache.evictAll();
		mPendingTiles.clear();
	}

	void evictAll() {
		mPinnedBase.clear();
		mBaseCache.evictAll();
		mTileCache.evictAll();
		mPendingBase.clear();
		mPendingTiles.clear();
	}
}
