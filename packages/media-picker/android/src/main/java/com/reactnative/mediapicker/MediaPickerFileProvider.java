package com.reactnative.mediapicker;

import androidx.core.content.FileProvider;

/**
 * Dedicated FileProvider subclass to prevent authority and manifest-merger collisions
 * with the host app or other third-party libraries.
 */
public class MediaPickerFileProvider extends FileProvider {
}
