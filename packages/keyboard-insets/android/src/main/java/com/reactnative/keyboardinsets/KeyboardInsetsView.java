package com.reactnative.keyboardinsets;

import android.content.Context;
import android.view.View;

import com.facebook.common.logging.FLog;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.uimanager.StateWrapper;
import com.facebook.react.uimanager.PixelUtil;
import com.facebook.react.views.view.ReactViewGroup;
import androidx.core.view.ViewCompat;

public class KeyboardInsetsView extends ReactViewGroup {

    private String mode = "auto";

    private float extraHeight = 0.0f;

    private StateWrapper mStateWrapper;
    private double lastSyncedTranslationDip = Double.NaN;

    public KeyboardInsetsView(Context context) {
        super(context);
    }

    public void setStateWrapper(StateWrapper wrapper) {
        mStateWrapper = wrapper;
        lastSyncedTranslationDip = Double.NaN;
    }

    /**
     * Updates Fabric state with current translationY so that getContentOriginOffset
     * can correct hit-testing. Call this whenever setTranslationY is applied.
     */
    public void updateTranslationY(float translationY) {
        updateTranslationY(translationY, false);
    }

    public void updateTranslationY(float translationY, boolean force) {
        if (mStateWrapper == null) {
            return;
        }
        double translationDip = PixelUtil.toDIPFromPixel(translationY);
        if (!force && !Double.isNaN(lastSyncedTranslationDip) && Math.abs(lastSyncedTranslationDip - translationDip) < 0.1) {
            return;
        }
        lastSyncedTranslationDip = translationDip;
        WritableMap map = Arguments.createMap();
        map.putDouble("translationY", translationDip);
        mStateWrapper.updateState(map);
    }

    public void setMode(String mode) {
        this.mode = mode;
    }

    public boolean isAutoMode() {
        return this.mode.equals("auto");
    }

    public void setExtraHeight(float extraHeight) {
        if (Math.abs(this.extraHeight - extraHeight) <= 0.01f) {
            return;
        }
        this.extraHeight = extraHeight;
        if (isAttachedToWindow()) {
            ViewCompat.requestApplyInsets(this);
        }
    }

    public float getExtraHeight() {
        return this.extraHeight;
    }


    @Override
    public void requestChildFocus(View child, View focused) {
        super.requestChildFocus(child, focused);
        requestApplyInsets();
    }
}
