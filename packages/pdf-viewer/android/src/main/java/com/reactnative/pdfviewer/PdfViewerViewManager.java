package com.reactnative.pdfviewer;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.common.MapBuilder;
import com.facebook.react.uimanager.SimpleViewManager;
import com.facebook.react.uimanager.ThemedReactContext;
import com.facebook.react.uimanager.ViewManagerDelegate;
import com.facebook.react.viewmanagers.PdfViewerManagerDelegate;
import com.facebook.react.viewmanagers.PdfViewerManagerInterface;

import java.util.Map;

public class PdfViewerViewManager extends SimpleViewManager<PdfViewerView>
	implements PdfViewerManagerInterface<PdfViewerView> {

	public static final String REACT_CLASS = "PdfViewer";

	private final PdfViewerManagerDelegate<PdfViewerView, PdfViewerViewManager> mDelegate =
		new PdfViewerManagerDelegate<>(this);

	@NonNull
	@Override
	public String getName() {
		return REACT_CLASS;
	}

	@Override
	protected ViewManagerDelegate<PdfViewerView> getDelegate() {
		return mDelegate;
	}

	@NonNull
	@Override
	protected PdfViewerView createViewInstance(@NonNull ThemedReactContext reactContext) {
		return new PdfViewerView(reactContext);
	}

	@Override
	public void setSource(PdfViewerView view, @Nullable String value) {
		view.setSource(value);
	}

	@Override
	public void setPageSpacing(PdfViewerView view, float value) {
		view.setPageSpacing(value);
	}

	@Override
	public void setMinZoom(PdfViewerView view, float value) {
		view.setMinZoom(value);
	}

	@Override
	public void setMaxZoom(PdfViewerView view, float value) {
		view.setMaxZoom(value);
	}

	@Override
	public void setSinglePage(PdfViewerView view, boolean value) {
		view.setSinglePage(value);
	}

	@Override
	public void setInitialPage(PdfViewerView view, int value) {
		view.setInitialPage(value);
	}

	@Override
	public void setShowsVerticalScrollIndicator(PdfViewerView view, boolean value) {
		view.setShowsVerticalScrollIndicator(value);
	}

	@Override
	public void scrollToPage(PdfViewerView view, int page, boolean animated) {
		view.scrollToPage(page, animated);
	}

	@Override
	public void setZoom(PdfViewerView view, float scale, boolean animated) {
		view.setZoom(scale, animated);
	}

	@Override
	protected void onAfterUpdateTransaction(@NonNull PdfViewerView view) {
		super.onAfterUpdateTransaction(view);
		view.commitProps();
	}

	@Override
	public void onDropViewInstance(@NonNull PdfViewerView view) {
		view.destroy();
		super.onDropViewInstance(view);
	}

	@Nullable
	@Override
	public Map<String, Object> getExportedCustomDirectEventTypeConstants() {
		return MapBuilder.<String, Object>builder()
			.put(
				PdfViewerEvents.OnLoadCompleteEvent.NAME,
				MapBuilder.of("registrationName", PdfViewerEvents.OnLoadCompleteEvent.JS_EVENT_NAME)
			)
			.put(
				PdfViewerEvents.OnPageChangeEvent.NAME,
				MapBuilder.of("registrationName", PdfViewerEvents.OnPageChangeEvent.JS_EVENT_NAME)
			)
			.put(
				PdfViewerEvents.OnScaleChangeEvent.NAME,
				MapBuilder.of("registrationName", PdfViewerEvents.OnScaleChangeEvent.JS_EVENT_NAME)
			)
			.put(
				PdfViewerEvents.OnErrorEvent.NAME,
				MapBuilder.of("registrationName", PdfViewerEvents.OnErrorEvent.JS_EVENT_NAME)
			)
			.build();
	}
}
