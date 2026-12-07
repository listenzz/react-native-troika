package com.reactnative.pdfviewer;

import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import java.io.Closeable;
import java.io.File;
import java.io.IOException;

/**
 * Thread-safe wrapper around Android's built-in {@link PdfRenderer} (zero bundled .so
 * binaries, natively 16KB page-size compliant) with non-blocking deferred close so
 * closing on the UI thread never stalls behind an in-flight rasterization.
 */
final class SystemPdfRendererBackend implements Closeable {

	static final class PageSize {
		final float widthPt;
		final float heightPt;

		PageSize(float widthPt, float heightPt) {
			this.widthPt = Math.max(1f, widthPt);
			this.heightPt = Math.max(1f, heightPt);
		}
	}

	static final class PdfOpenException extends Exception {
		@NonNull
		final String code;

		PdfOpenException(@NonNull String code, @NonNull String message, @Nullable Throwable cause) {
			super(message, cause);
			this.code = code;
		}
	}

	private final Object mStateLock = new Object();
	private final Object mRenderLock = new Object();
	@Nullable
	private ParcelFileDescriptor mFileDescriptor;
	@Nullable
	private PdfRenderer mRenderer;
	private final int mPageCount;
	private volatile boolean mClosed = false;
	private boolean mResourcesClosed = false;
	private int mActiveOps = 0;

	static SystemPdfRendererBackend open(@NonNull File file) throws PdfOpenException {
		ParcelFileDescriptor pfd;
		try {
			pfd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
		} catch (IOException | SecurityException e) {
			String msg = e.getMessage() != null ? e.getMessage() : "Failed to open PDF file";
			throw new PdfOpenException("IO_ERROR", msg, e);
		}

		try {
			PdfRenderer renderer = new PdfRenderer(pfd);
			return new SystemPdfRendererBackend(pfd, renderer);
		} catch (SecurityException e) {
			closeQuietly(pfd);
			String msg = e.getMessage() != null ? e.getMessage() : "PDF document is password protected";
			throw new PdfOpenException("PASSWORD_PROTECTED", msg, e);
		} catch (Throwable t) {
			closeQuietly(pfd);
			String msg = t.getMessage() != null ? t.getMessage() : "Failed to parse PDF document";
			throw new PdfOpenException("INVALID_PDF", msg, t);
		}
	}

	private SystemPdfRendererBackend(@NonNull ParcelFileDescriptor pfd, @NonNull PdfRenderer renderer) {
		mFileDescriptor = pfd;
		mRenderer = renderer;
		mPageCount = renderer.getPageCount();
	}

	boolean isClosed() {
		return mClosed;
	}

	@NonNull
	PageSize[] readAllPageSizes() {
		if (!beginOp()) {
			return new PageSize[0];
		}
		try {
			synchronized (mRenderLock) {
				if (mClosed || mRenderer == null || mPageCount <= 0) {
					return new PageSize[0];
				}
				PageSize[] sizes = new PageSize[mPageCount];
				for (int i = 0; i < mPageCount; i++) {
					if (mClosed) {
						return new PageSize[0];
					}
					try (PdfRenderer.Page page = mRenderer.openPage(i)) {
						sizes[i] = new PageSize(page.getWidth(), page.getHeight());
					}
				}
				return sizes;
			}
		} finally {
			endOp();
		}
	}

	@Nullable
	Bitmap renderRegion(int pageIndex, int bitmapWidth, int bitmapHeight, @NonNull Matrix transform) {
		if (bitmapWidth <= 0 || bitmapHeight <= 0 || pageIndex < 0 || pageIndex >= mPageCount) {
			return null;
		}
		if (!transform.isAffine() || !beginOp()) {
			return null;
		}
		try {
			synchronized (mRenderLock) {
				if (mClosed || mRenderer == null) {
					return null;
				}
				Bitmap bitmap = Bitmap.createBitmap(bitmapWidth, bitmapHeight, Bitmap.Config.ARGB_8888);
				bitmap.eraseColor(Color.WHITE);
				try (PdfRenderer.Page page = mRenderer.openPage(pageIndex)) {
					page.render(bitmap, null, transform, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
					return bitmap;
				} catch (Throwable t) {
					bitmap.recycle();
					return null;
				}
			}
		} finally {
			endOp();
		}
	}

	/**
	 * Marks this backend closed without blocking the caller if a rasterization is currently
	 * running on the render thread; the last active operation will release native resources
	 * immediately upon exiting.
	 */
	@Override
	public void close() {
		boolean releaseNow = false;
		synchronized (mStateLock) {
			mClosed = true;
			if (mActiveOps == 0 && !mResourcesClosed) {
				mResourcesClosed = true;
				releaseNow = true;
			}
		}
		if (releaseNow) {
			releaseResources();
		}
	}

	private boolean beginOp() {
		synchronized (mStateLock) {
			if (mClosed || mResourcesClosed) {
				return false;
			}
			mActiveOps++;
			return true;
		}
	}

	private void endOp() {
		boolean releaseNow = false;
		synchronized (mStateLock) {
			mActiveOps--;
			if (mClosed && mActiveOps == 0 && !mResourcesClosed) {
				mResourcesClosed = true;
				releaseNow = true;
			}
		}
		if (releaseNow) {
			releaseResources();
		}
	}

	private void releaseResources() {
		synchronized (mRenderLock) {
			if (mRenderer != null) {
				try {
					mRenderer.close();
				} catch (Throwable ignored) {
				}
				mRenderer = null;
			}
			closeQuietly(mFileDescriptor);
			mFileDescriptor = null;
		}
	}

	private static void closeQuietly(@Nullable ParcelFileDescriptor pfd) {
		if (pfd != null) {
			try {
				pfd.close();
			} catch (IOException ignored) {
			}
		}
	}
}
