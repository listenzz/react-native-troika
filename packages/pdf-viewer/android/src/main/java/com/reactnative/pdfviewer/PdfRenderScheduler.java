package com.reactnative.pdfviewer;

import androidx.annotation.NonNull;

import java.util.Comparator;
import java.util.concurrent.PriorityBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Single-threaded priority render scheduler with generation-based cancellation.
 * Lower priority number executes first:
 * - {@link #PRIORITY_DOCUMENT_OPEN} (0)
 * - {@link #PRIORITY_VISIBLE_BASE} (1)
 * - {@link #PRIORITY_VISIBLE_TILE} (2)
 * - {@link #PRIORITY_PREFETCH} (3)
 *
 * Within the same priority tier, newer requests run first (LIFO) so fast fling
 * prioritizes pages currently entering the viewport.
 */
final class PdfRenderScheduler {

	static final int PRIORITY_DOCUMENT_OPEN = 0;
	static final int PRIORITY_VISIBLE_BASE = 1;
	static final int PRIORITY_VISIBLE_TILE = 2;
	static final int PRIORITY_PREFETCH = 3;

	private static final class PrioritizedTask implements Runnable {
		final int priority;
		final long sequence;
		final Runnable action;

		PrioritizedTask(int priority, long sequence, Runnable action) {
			this.priority = priority;
			this.sequence = sequence;
			this.action = action;
		}

		@Override
		public void run() {
			action.run();
		}
	}

	private final AtomicInteger mGeneration = new AtomicInteger(0);
	private final AtomicLong mSequence = new AtomicLong(0);
	private final PriorityBlockingQueue<Runnable> mQueue;
	private final ThreadPoolExecutor mExecutor;

	PdfRenderScheduler() {
		Comparator<Runnable> comparator = (a, b) -> {
			PrioritizedTask ta = (PrioritizedTask) a;
			PrioritizedTask tb = (PrioritizedTask) b;
			int p = Integer.compare(ta.priority, tb.priority);
			if (p != 0) return p;
			// Higher sequence (newer request) runs first within same priority tier
			return Long.compare(tb.sequence, ta.sequence);
		};
		mQueue = new PriorityBlockingQueue<>(32, comparator);
		mExecutor = new ThreadPoolExecutor(
			1,
			1,
			0L,
			TimeUnit.MILLISECONDS,
			mQueue,
			r -> {
				Thread t = new Thread(r, "SdcxPdfRender");
				t.setDaemon(true);
				t.setPriority(Thread.NORM_PRIORITY - 1);
				return t;
			}
		);
	}

	int nextGeneration() {
		int gen = mGeneration.incrementAndGet();
		mQueue.clear();
		return gen;
	}

	boolean submit(int priority, int generation, @NonNull Runnable action) {
		if (mExecutor.isShutdown() || generation != mGeneration.get()) {
			return false;
		}
		long seq = mSequence.incrementAndGet();
		try {
			mExecutor.execute(new PrioritizedTask(priority, seq, action));
			return true;
		} catch (RejectedExecutionException ignored) {
			return false;
		}
	}

	void shutdown() {
		mGeneration.incrementAndGet();
		mQueue.clear();
		mExecutor.shutdownNow();
	}
}
