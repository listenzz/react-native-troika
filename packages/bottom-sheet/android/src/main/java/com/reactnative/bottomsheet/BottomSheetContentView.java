package com.reactnative.bottomsheet;

import android.content.Context;
import android.graphics.PixelFormat;
import android.graphics.drawable.Drawable;

import androidx.annotation.NonNull;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.uimanager.PixelUtil;
import com.facebook.react.uimanager.PointerEvents;
import com.facebook.react.uimanager.StateWrapper;
import com.facebook.react.views.view.ReactViewGroup;

/**
 * Content view for BottomSheet. Implements getContentOriginOffset via state so that
 * hit-testing uses the correct coordinates when the parent BottomSheet moves this view.
 */
public class BottomSheetContentView extends ReactViewGroup {

    private StateWrapper stateWrapper;
    private double lastSyncedOffsetDip = Double.NaN;

    public BottomSheetContentView(Context context) {
        super(context);
    }

    public void setStateWrapper(StateWrapper wrapper) {
        this.stateWrapper = wrapper;
        this.lastSyncedOffsetDip = Double.NaN;
    }

    /**
     * Updates Fabric state with content offset (actual top - layout top) so that
     * getContentOriginOffset can correct hit-testing. Called by the parent BottomSheet.
     */
    public void updateContentOffset(int offsetPx) {
        updateContentOffset(offsetPx, false);
    }

    public void updateContentOffset(int offsetPx, boolean force) {
        if (stateWrapper == null) {
            return;
        }
        double offsetDip = PixelUtil.toDIPFromPixel(offsetPx);
        if (!force && !Double.isNaN(lastSyncedOffsetDip) && Math.abs(lastSyncedOffsetDip - offsetDip) < 0.1) {
            return;
        }
        lastSyncedOffsetDip = offsetDip;
        WritableMap map = Arguments.createMap();
        map.putDouble("contentOffset", offsetDip);
        stateWrapper.updateState(map);
    }

	@NonNull
	@Override
	public PointerEvents getPointerEvents() {
		Drawable bg = getBackground();
		if (bg == null || bg.getOpacity() != PixelFormat.OPAQUE) {
			return PointerEvents.BOX_NONE;
		}
		return PointerEvents.AUTO;
	}
}
