package com.reactnative.pagerview;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.uimanager.events.Event;

final class PagerViewEvents {

	private PagerViewEvents() {}

	static final class OnPageScrollEvent extends Event<OnPageScrollEvent> {
		static final String NAME = "topPageScroll";
		static final String JS_EVENT_NAME = "onPageScroll";

		private final int mPosition;
		private final double mOffset;

		OnPageScrollEvent(int surfaceId, int viewTag, int position, double offset) {
			super(surfaceId, viewTag);
			mPosition = position;
			mOffset = Double.isFinite(offset) ? offset : 0.0;
		}

		@NonNull
		@Override
		public String getEventName() {
			return NAME;
		}

		@Override
		public boolean canCoalesce() {
			return true;
		}

		@Nullable
		@Override
		protected WritableMap getEventData() {
			WritableMap data = Arguments.createMap();
			data.putDouble("position", mPosition);
			data.putDouble("offset", mOffset);
			return data;
		}
	}

	static final class OnPageSelectedEvent extends Event<OnPageSelectedEvent> {
		static final String NAME = "topPageSelected";
		static final String JS_EVENT_NAME = "onPageSelected";

		private final int mPosition;

		OnPageSelectedEvent(int surfaceId, int viewTag, int position) {
			super(surfaceId, viewTag);
			mPosition = position;
		}

		@NonNull
		@Override
		public String getEventName() {
			return NAME;
		}

		@Override
		public boolean canCoalesce() {
			return false;
		}

		@Nullable
		@Override
		protected WritableMap getEventData() {
			WritableMap data = Arguments.createMap();
			data.putDouble("position", mPosition);
			return data;
		}
	}

	static final class OnPageScrollStateChangedEvent extends Event<OnPageScrollStateChangedEvent> {
		static final String NAME = "topPageScrollStateChanged";
		static final String JS_EVENT_NAME = "onPageScrollStateChanged";

		private final String mState;

		OnPageScrollStateChangedEvent(int surfaceId, int viewTag, @NonNull String state) {
			super(surfaceId, viewTag);
			mState = state;
		}

		@NonNull
		@Override
		public String getEventName() {
			return NAME;
		}

		@Override
		public boolean canCoalesce() {
			return false;
		}

		@Nullable
		@Override
		protected WritableMap getEventData() {
			WritableMap data = Arguments.createMap();
			data.putString("pageScrollState", mState);
			return data;
		}
	}
}
