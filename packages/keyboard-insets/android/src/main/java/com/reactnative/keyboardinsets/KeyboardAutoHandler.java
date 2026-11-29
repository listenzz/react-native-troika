package com.reactnative.keyboardinsets;

import android.view.View;

import androidx.core.graphics.Insets;
import androidx.core.view.WindowInsetsCompat;

import com.facebook.react.uimanager.PixelUtil;
import com.facebook.react.uimanager.ThemedReactContext;
import com.sdcx.coordination.FocusVisibilityHelper;
import com.sdcx.coordination.KeyboardCoordination;

import java.lang.ref.WeakReference;

public class KeyboardAutoHandler {

    private final KeyboardInsetsView view;
    private final ThemedReactContext reactContext;

    public KeyboardAutoHandler(KeyboardInsetsView view, ThemedReactContext reactContext) {
        this.view = view;
        this.reactContext = reactContext;
    }

    private int keyboardHeight;
    private boolean forceUpdated = false;
    private boolean activeAvoidance = false;
    private WeakReference<View> delegatedHostRef;

    boolean hasActiveKeyboardAvoidance() {
        View delegated = delegatedHostRef != null ? delegatedHostRef.get() : null;
        return activeAvoidance || delegated != null || Math.abs(view.getTranslationY()) > 0.5f;
    }

    private float effectiveInsetForHost(View host, float rawInsetPx) {
        if (rawInsetPx <= 0f || host == null || !host.isAttachedToWindow()) {
            return Math.max(0f, rawInsetPx);
        }
        EdgeInsets hostEdge = SystemUI.getEdgeInsetsForView(host);
        float hostBottomGap = Math.max(0f, hostEdge.bottom);
        return Math.max(0f, rawInsetPx - hostBottomGap);
    }

    private void clearDelegatedHostIfNeeded(View nextHost) {
        View previous = delegatedHostRef != null ? delegatedHostRef.get() : null;
        if (previous != null && previous != nextHost) {
            float extraHeightPx = PixelUtil.toPixelFromDIP(view.getExtraHeight());
            KeyboardCoordination.applyKeyboardInset(previous, 0f, keyboardHeight, extraHeightPx, null, false);
        }
        if (previous != nextHost) {
            forceUpdated = true;
        }
        delegatedHostRef = nextHost != null ? new WeakReference<>(nextHost) : null;
    }

    private void resetSelfTranslation(boolean syncFabric) {
        if (view.getTranslationY() != 0f) {
            view.setTranslationY(0f);
        }
        if (syncFabric) {
            view.updateTranslationY(0f, true);
        }
    }

    void onStart(View focusView, int keyboardHeight) {
        if (SystemUI.isImeVisible(view)) {
            activeAvoidance = true;
        }
        View delegatedHost = KeyboardCoordination.findDelegatedHost(focusView, view);
        if (delegatedHost != null) {
            activeAvoidance = true;
            clearDelegatedHostIfNeeded(delegatedHost);
            resetSelfTranslation(true);
        } else {
            clearDelegatedHostIfNeeded(null);
            adjustScrollViewOffsetIfNeeded(focusView);
        }

        if (keyboardHeight != this.keyboardHeight) {
            forceUpdated = true;
        }
        this.keyboardHeight = keyboardHeight;
    }

    void onEnd(View focusView, int keyboardHeight) {
        float extraHeightPx = PixelUtil.toPixelFromDIP(view.getExtraHeight());
        View attachedFocus = focusView != null && focusView.isAttachedToWindow() ? focusView : null;
        View delegatedHost = attachedFocus != null
            ? KeyboardCoordination.findDelegatedHost(attachedFocus, view)
            : (delegatedHostRef != null ? delegatedHostRef.get() : null);
        if (delegatedHost != null) {
            float rawFinalInset = SystemUI.isImeVisible(view) ? SystemUI.imeHeight(view) : 0f;
            float finalInset = effectiveInsetForHost(delegatedHost, rawFinalInset);
            resetSelfTranslation(true);
            KeyboardCoordination.applyKeyboardInset(delegatedHost, finalInset, keyboardHeight, extraHeightPx, attachedFocus, false);
            if (finalInset <= 0f) {
                delegatedHostRef = null;
                activeAvoidance = false;
            } else {
                activeAvoidance = true;
            }
            return;
        }
        if (!SystemUI.isImeVisible(view)) {
            resetSelfTranslation(true);
            activeAvoidance = false;
            return;
        }
        activeAvoidance = Math.abs(view.getTranslationY()) > 0.5f;
        view.updateTranslationY(view.getTranslationY(), true);
    }

    void onApplyWindowInsets(WindowInsetsCompat insets, View focusView, int keyboardHeight) {
        if (focusView == null) {
            clearDelegatedHostIfNeeded(null);
            view.setTranslationY(0);
            view.updateTranslationY(0, true);
            activeAvoidance = false;
            return;
        }

        View delegatedHost = KeyboardCoordination.findDelegatedHost(focusView, view);
        if (delegatedHost != null) {
            clearDelegatedHostIfNeeded(delegatedHost);
            resetSelfTranslation(true);
        } else {
            clearDelegatedHostIfNeeded(null);
            adjustScrollViewOffsetIfNeeded(focusView);
        }

        if (keyboardHeight != this.keyboardHeight) {
            forceUpdated = true;
        }
        this.keyboardHeight = keyboardHeight;
        forceUpdated = true;

        handleKeyboardTransition(insets, focusView, false);
    }

    void handleKeyboardTransition(WindowInsetsCompat insets, View focusView) {
        handleKeyboardTransition(insets, focusView, true);
    }

    void handleKeyboardTransition(WindowInsetsCompat insets, View focusView, boolean transitioning) {
        Insets imeInsets = insets.getInsets(WindowInsetsCompat.Type.ime());
        float extraHeight = PixelUtil.toPixelFromDIP(view.getExtraHeight());
        View attachedFocus = focusView != null && focusView.isAttachedToWindow() ? focusView : null;

        View delegatedHost = attachedFocus != null
            ? KeyboardCoordination.findDelegatedHost(attachedFocus, view)
            : (delegatedHostRef != null ? delegatedHostRef.get() : null);
        if (delegatedHost != null) {
            if (attachedFocus != null) {
                clearDelegatedHostIfNeeded(delegatedHost);
            }
            resetSelfTranslation(!transitioning);
            float effectiveInset = effectiveInsetForHost(delegatedHost, imeInsets.bottom);
            KeyboardCoordination.applyKeyboardInset(
                delegatedHost,
                effectiveInset,
                keyboardHeight,
                extraHeight,
                attachedFocus,
                transitioning
            );
            if (!transitioning && effectiveInset <= 0f) {
                delegatedHostRef = null;
                activeAvoidance = false;
            } else if (effectiveInset > 0f) {
                activeAvoidance = true;
            }
            return;
        }
        if (attachedFocus == null) {
            view.setTranslationY(0);
            if (!transitioning) {
                view.updateTranslationY(0, true);
                activeAvoidance = false;
            }
            return;
        }

        int rawBottom = SystemUI.getRawBottomInsetForView(attachedFocus);
        double settledDelta = KeyboardCoordination.getAccumulatedSettledVerticalOffsetDelta(attachedFocus, view);
        float adjustedBottom = (float) Math.max(rawBottom - settledDelta, 0.0);
        float translationY = 0;
        if (imeInsets.bottom > 0) {
            float bottomInset = Math.max(adjustedBottom - extraHeight, 0);
            translationY = -Math.max(imeInsets.bottom - bottomInset, 0);
        }

        if (forceUpdated) {
            forceUpdated = false;
            view.setTranslationY(translationY);
            if (!transitioning) {
                view.updateTranslationY(translationY, true);
            }
        }

        if (SystemUI.isImeVisible(view) && view.getTranslationY() < translationY) {
            if (Math.abs(view.getTranslationY()) > 0.5f) {
                activeAvoidance = true;
            }
            return;
        }

        view.setTranslationY(translationY);
        if (!transitioning) {
            view.updateTranslationY(translationY, true);
        }
        if (Math.abs(translationY) > 0.5f) {
            activeAvoidance = true;
        } else if (!transitioning && imeInsets.bottom <= 0) {
            activeAvoidance = false;
        }
    }

    private void adjustScrollViewOffsetIfNeeded(View focusView) {
        if (focusView == null) {
            return;
        }
        int extraHeightPx = Math.round(PixelUtil.toPixelFromDIP(view.getExtraHeight()));
        FocusVisibilityHelper.ensureViewVisibleInContainer(view, focusView, extraHeightPx);
    }
}
