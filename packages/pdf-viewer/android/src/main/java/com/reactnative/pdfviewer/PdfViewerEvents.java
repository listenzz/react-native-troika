package com.reactnative.pdfviewer;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.uimanager.events.Event;

final class PdfViewerEvents {

	private PdfViewerEvents() {}

	static final class OnLoadCompleteEvent extends Event<OnLoadCompleteEvent> {
		static final String NAME = "topLoadComplete";
		static final String JS_EVENT_NAME = "onLoadComplete";

		private final int mPageCount;
		private final float mPageWidth;
		private final float mPageHeight;

		OnLoadCompleteEvent(int surfaceId, int viewTag, int pageCount, float pageWidth, float pageHeight) {
			super(surfaceId, viewTag);
			mPageCount = pageCount;
			mPageWidth = pageWidth;
			mPageHeight = pageHeight;
		}

		@NonNull
		@Override
		public String getEventName() {
			return NAME;
		}

		@Nullable
		@Override
		protected WritableMap getEventData() {
			WritableMap data = Arguments.createMap();
			data.putInt("pageCount", mPageCount);
			data.putDouble("pageWidth", mPageWidth);
			data.putDouble("pageHeight", mPageHeight);
			return data;
		}
	}

	static final class OnPageChangeEvent extends Event<OnPageChangeEvent> {
		static final String NAME = "topPageChange";
		static final String JS_EVENT_NAME = "onPageChange";

		private final int mPage;
		private final int mPageCount;

		OnPageChangeEvent(int surfaceId, int viewTag, int page, int pageCount) {
			super(surfaceId, viewTag);
			mPage = page;
			mPageCount = pageCount;
		}

		@NonNull
		@Override
		public String getEventName() {
			return NAME;
		}

		@Nullable
		@Override
		protected WritableMap getEventData() {
			WritableMap data = Arguments.createMap();
			data.putInt("page", mPage);
			data.putInt("pageCount", mPageCount);
			return data;
		}
	}

	static final class OnScaleChangeEvent extends Event<OnScaleChangeEvent> {
		static final String NAME = "topScaleChange";
		static final String JS_EVENT_NAME = "onScaleChange";

		private final float mScale;

		OnScaleChangeEvent(int surfaceId, int viewTag, float scale) {
			super(surfaceId, viewTag);
			mScale = scale;
		}

		@NonNull
		@Override
		public String getEventName() {
			return NAME;
		}

		@Nullable
		@Override
		protected WritableMap getEventData() {
			WritableMap data = Arguments.createMap();
			data.putDouble("scale", mScale);
			return data;
		}
	}

	static final class OnErrorEvent extends Event<OnErrorEvent> {
		static final String NAME = "topError";
		static final String JS_EVENT_NAME = "onError";

		private final String mCode;
		private final String mMessage;

		OnErrorEvent(int surfaceId, int viewTag, @NonNull String code, @NonNull String message) {
			super(surfaceId, viewTag);
			mCode = code;
			mMessage = message;
		}

		@NonNull
		@Override
		public String getEventName() {
			return NAME;
		}

		@Nullable
		@Override
		protected WritableMap getEventData() {
			WritableMap data = Arguments.createMap();
			data.putString("code", mCode);
			data.putString("message", mMessage);
			return data;
		}
	}
}
