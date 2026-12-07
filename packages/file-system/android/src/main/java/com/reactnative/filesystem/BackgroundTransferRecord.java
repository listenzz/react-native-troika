package com.reactnative.filesystem;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;

import com.facebook.react.bridge.Arguments;
import com.facebook.react.bridge.WritableMap;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

final class BackgroundTransferRecord {

	@NonNull
	String id = "";
	@NonNull
	String direction = "download"; // "download" | "upload"
	@NonNull
	String state = "pending"; // pending | running | paused | completed | failed | cancelled
	@NonNull
	String url = "";
	@NonNull
	String method = "GET";
	@Nullable
	String destination;
	@Nullable
	String filePath;

	@NonNull
	Map<String, String> headers = new HashMap<>();
	@NonNull
	Map<String, String> metadata = new HashMap<>();

	boolean atomic = true;
	boolean createParentDirectories = true;
	long progressIntervalMs = 100L;
	int maxErrorBodyBytes = 16384;
	int maxResponseBodyBytes = 65536;
	boolean allowsCellular = true;
	boolean discretionary = false;
	boolean ephemeral = false;
	@Nullable
	String ownerToken;

	// Upload options
	@NonNull
	String mode = "binary";
	@NonNull
	String fieldName = "file";
	@NonNull
	String fileName = "";
	@NonNull
	String mimeType = "application/octet-stream";
	@NonNull
	Map<String, String> fields = new HashMap<>();

	// Notification customization
	@Nullable
	String notificationTitle;
	@Nullable
	String notificationText;
	@Nullable
	String notificationChannelId;
	@Nullable
	String notificationChannelName;

	// Resume metadata (downloads)
	@Nullable
	String partFilePath;
	@Nullable
	String etag;
	@Nullable
	String lastModified;

	// Progress & timestamps
	long bytesTransferred = 0L;
	long totalBytes = -1L;
	double progress = -1.0;
	long createdAt = 0L;
	long updatedAt = 0L;

	// Completion payloads
	@Nullable
	DownloadResult downloadResult;
	@Nullable
	UploadResult uploadResult;
	@Nullable
	String errorCode;
	@Nullable
	String errorMessage;

	static final class DownloadResult {
		int statusCode;
		long bytesWritten;
		long contentLength;
		@NonNull
		Map<String, String> headers = new HashMap<>();
		@Nullable
		String errorBody;
		@NonNull
		String path = "";

		@NonNull
		DownloadResult copy() {
			DownloadResult c = new DownloadResult();
			c.statusCode = statusCode;
			c.bytesWritten = bytesWritten;
			c.contentLength = contentLength;
			c.headers = new HashMap<>(headers);
			c.errorBody = errorBody;
			c.path = path;
			return c;
		}

		@NonNull
		JSONObject toJson() throws JSONException {
			JSONObject o = new JSONObject();
			o.put("statusCode", statusCode);
			o.put("bytesWritten", bytesWritten);
			o.put("contentLength", contentLength);
			o.put("headers", mapToJson(headers));
			if (errorBody != null) {
				o.put("errorBody", errorBody);
			}
			o.put("path", path);
			return o;
		}

		@NonNull
		static DownloadResult fromJson(@NonNull JSONObject o) {
			DownloadResult r = new DownloadResult();
			r.statusCode = o.optInt("statusCode", 0);
			r.bytesWritten = o.optLong("bytesWritten", 0L);
			r.contentLength = o.optLong("contentLength", -1L);
			r.headers = jsonToMap(o.optJSONObject("headers"));
			if (o.has("errorBody") && !o.isNull("errorBody")) {
				r.errorBody = o.optString("errorBody", "");
			}
			r.path = o.optString("path", "");
			return r;
		}

		@NonNull
		WritableMap toWritableMap() {
			WritableMap m = Arguments.createMap();
			m.putInt("statusCode", statusCode);
			m.putDouble("bytesWritten", (double) bytesWritten);
			m.putDouble("contentLength", (double) contentLength);
			m.putMap("headers", stringMapToWritableMap(headers));
			if (errorBody != null) {
				m.putString("errorBody", errorBody);
			}
			m.putString("path", path);
			return m;
		}
	}

	static final class UploadResult {
		int statusCode;
		@NonNull
		Map<String, String> headers = new HashMap<>();
		@NonNull
		String body = "";
		long bytesSent;

		@NonNull
		UploadResult copy() {
			UploadResult c = new UploadResult();
			c.statusCode = statusCode;
			c.headers = new HashMap<>(headers);
			c.body = body;
			c.bytesSent = bytesSent;
			return c;
		}

		@NonNull
		JSONObject toJson() throws JSONException {
			JSONObject o = new JSONObject();
			o.put("statusCode", statusCode);
			o.put("headers", mapToJson(headers));
			o.put("body", body);
			o.put("bytesSent", bytesSent);
			return o;
		}

		@NonNull
		static UploadResult fromJson(@NonNull JSONObject o) {
			UploadResult r = new UploadResult();
			r.statusCode = o.optInt("statusCode", 0);
			r.headers = jsonToMap(o.optJSONObject("headers"));
			r.body = o.optString("body", "");
			r.bytesSent = o.optLong("bytesSent", 0L);
			return r;
		}

		@NonNull
		WritableMap toWritableMap() {
			WritableMap m = Arguments.createMap();
			m.putInt("statusCode", statusCode);
			m.putMap("headers", stringMapToWritableMap(headers));
			m.putString("body", body);
			m.putDouble("bytesSent", (double) bytesSent);
			return m;
		}
	}

	boolean isTerminal() {
		return "completed".equals(state) || "failed".equals(state) || "cancelled".equals(state);
	}

	boolean canPause() {
		return "download".equals(direction) && "running".equals(state);
	}

	boolean canResume() {
		return "download".equals(direction) && ("paused".equals(state) || "failed".equals(state));
	}

	@NonNull
	BackgroundTransferRecord copy() {
		BackgroundTransferRecord c = new BackgroundTransferRecord();
		c.id = id;
		c.direction = direction;
		c.state = state;
		c.url = url;
		c.method = method;
		c.destination = destination;
		c.filePath = filePath;
		c.headers = new HashMap<>(headers);
		c.metadata = new HashMap<>(metadata);
		c.atomic = atomic;
		c.createParentDirectories = createParentDirectories;
		c.progressIntervalMs = progressIntervalMs;
		c.maxErrorBodyBytes = maxErrorBodyBytes;
		c.maxResponseBodyBytes = maxResponseBodyBytes;
		c.allowsCellular = allowsCellular;
		c.discretionary = discretionary;
		c.ephemeral = ephemeral;
		c.ownerToken = ownerToken;
		c.mode = mode;
		c.fieldName = fieldName;
		c.fileName = fileName;
		c.mimeType = mimeType;
		c.fields = new HashMap<>(fields);
		c.notificationTitle = notificationTitle;
		c.notificationText = notificationText;
		c.notificationChannelId = notificationChannelId;
		c.notificationChannelName = notificationChannelName;
		c.partFilePath = partFilePath;
		c.etag = etag;
		c.lastModified = lastModified;
		c.bytesTransferred = bytesTransferred;
		c.totalBytes = totalBytes;
		c.progress = progress;
		c.createdAt = createdAt;
		c.updatedAt = updatedAt;
		c.downloadResult = downloadResult != null ? downloadResult.copy() : null;
		c.uploadResult = uploadResult != null ? uploadResult.copy() : null;
		c.errorCode = errorCode;
		c.errorMessage = errorMessage;
		return c;
	}

	@NonNull
	WritableMap toWritableMap() {
		WritableMap m = Arguments.createMap();
		m.putString("id", id);
		m.putString("direction", direction);
		m.putString("state", state);
		m.putString("url", url);
		m.putString("method", method);
		if (destination != null) {
			m.putString("destination", destination);
		}
		if (filePath != null) {
			m.putString("filePath", filePath);
		}
		m.putDouble("bytesTransferred", (double) bytesTransferred);
		m.putDouble("totalBytes", (double) totalBytes);
		m.putDouble("progress", progress);
		m.putBoolean("canPause", canPause());
		m.putBoolean("canResume", canResume());
		m.putMap("metadata", stringMapToWritableMap(metadata));
		m.putDouble("createdAt", (double) createdAt);
		m.putDouble("updatedAt", (double) updatedAt);
		if (ephemeral) {
			m.putBoolean("ephemeral", true);
		}
		if (downloadResult != null) {
			m.putMap("downloadResult", downloadResult.toWritableMap());
		}
		if (uploadResult != null) {
			m.putMap("uploadResult", uploadResult.toWritableMap());
		}
		if (errorCode != null) {
			m.putString("errorCode", errorCode);
		}
		if (errorMessage != null) {
			m.putString("errorMessage", errorMessage);
		}
		return m;
	}

	@NonNull
	JSONObject toJson() throws JSONException {
		JSONObject o = new JSONObject();
		o.put("id", id);
		o.put("direction", direction);
		o.put("state", state);
		o.put("url", url);
		o.put("method", method);
		if (destination != null) {
			o.put("destination", destination);
		}
		if (filePath != null) {
			o.put("filePath", filePath);
		}
		o.put("headers", mapToJson(headers));
		o.put("metadata", mapToJson(metadata));
		o.put("atomic", atomic);
		o.put("createParentDirectories", createParentDirectories);
		o.put("progressIntervalMs", progressIntervalMs);
		o.put("maxErrorBodyBytes", maxErrorBodyBytes);
		o.put("maxResponseBodyBytes", maxResponseBodyBytes);
		o.put("allowsCellular", allowsCellular);
		o.put("discretionary", discretionary);
		o.put("mode", mode);
		o.put("fieldName", fieldName);
		o.put("fileName", fileName);
		o.put("mimeType", mimeType);
		o.put("fields", mapToJson(fields));
		if (notificationTitle != null) {
			o.put("notificationTitle", notificationTitle);
		}
		if (notificationText != null) {
			o.put("notificationText", notificationText);
		}
		if (notificationChannelId != null) {
			o.put("notificationChannelId", notificationChannelId);
		}
		if (notificationChannelName != null) {
			o.put("notificationChannelName", notificationChannelName);
		}
		if (partFilePath != null) {
			o.put("partFilePath", partFilePath);
		}
		if (etag != null) {
			o.put("etag", etag);
		}
		if (lastModified != null) {
			o.put("lastModified", lastModified);
		}
		o.put("bytesTransferred", bytesTransferred);
		o.put("totalBytes", totalBytes);
		o.put("progress", progress);
		o.put("createdAt", createdAt);
		o.put("updatedAt", updatedAt);
		if (downloadResult != null) {
			o.put("downloadResult", downloadResult.toJson());
		}
		if (uploadResult != null) {
			o.put("uploadResult", uploadResult.toJson());
		}
		if (errorCode != null) {
			o.put("errorCode", errorCode);
		}
		if (errorMessage != null) {
			o.put("errorMessage", errorMessage);
		}
		return o;
	}

	@Nullable
	static BackgroundTransferRecord fromJson(@Nullable JSONObject o) {
		if (o == null) {
			return null;
		}
		String tid = o.optString("id", "");
		if (tid.isEmpty()) {
			return null;
		}
		BackgroundTransferRecord r = new BackgroundTransferRecord();
		r.id = tid;
		r.direction = o.optString("direction", "download");
		r.state = o.optString("state", "failed");
		r.url = o.optString("url", "");
		r.method = o.optString("method", "GET");
		r.destination = optNullableString(o, "destination");
		r.filePath = optNullableString(o, "filePath");
		r.headers = jsonToMap(o.optJSONObject("headers"));
		r.metadata = jsonToMap(o.optJSONObject("metadata"));
		r.atomic = o.optBoolean("atomic", true);
		r.createParentDirectories = o.optBoolean("createParentDirectories", true);
		r.progressIntervalMs = o.optLong("progressIntervalMs", 100L);
		r.maxErrorBodyBytes = o.optInt("maxErrorBodyBytes", 16384);
		r.maxResponseBodyBytes = o.optInt("maxResponseBodyBytes", 65536);
		r.allowsCellular = o.optBoolean("allowsCellular", true);
		r.discretionary = o.optBoolean("discretionary", false);
		r.mode = o.optString("mode", "binary");
		r.fieldName = o.optString("fieldName", "file");
		r.fileName = o.optString("fileName", "");
		r.mimeType = o.optString("mimeType", "application/octet-stream");
		r.fields = jsonToMap(o.optJSONObject("fields"));
		r.notificationTitle = optNullableString(o, "notificationTitle");
		r.notificationText = optNullableString(o, "notificationText");
		r.notificationChannelId = optNullableString(o, "notificationChannelId");
		r.notificationChannelName = optNullableString(o, "notificationChannelName");
		r.partFilePath = optNullableString(o, "partFilePath");
		r.etag = optNullableString(o, "etag");
		r.lastModified = optNullableString(o, "lastModified");
		r.bytesTransferred = o.optLong("bytesTransferred", 0L);
		r.totalBytes = o.optLong("totalBytes", -1L);
		r.progress = o.optDouble("progress", -1.0);
		r.createdAt = o.optLong("createdAt", 0L);
		r.updatedAt = o.optLong("updatedAt", 0L);
		JSONObject dlRes = o.optJSONObject("downloadResult");
		if (dlRes != null) {
			r.downloadResult = DownloadResult.fromJson(dlRes);
		}
		JSONObject ulRes = o.optJSONObject("uploadResult");
		if (ulRes != null) {
			r.uploadResult = UploadResult.fromJson(ulRes);
		}
		r.errorCode = optNullableString(o, "errorCode");
		r.errorMessage = optNullableString(o, "errorMessage");
		return r;
	}

	@Nullable
	private static String optNullableString(@NonNull JSONObject o, @NonNull String key) {
		if (!o.has(key) || o.isNull(key)) {
			return null;
		}
		return o.optString(key, null);
	}

	@NonNull
	private static JSONObject mapToJson(@NonNull Map<String, String> map) throws JSONException {
		JSONObject obj = new JSONObject();
		for (Map.Entry<String, String> entry : map.entrySet()) {
			if (entry.getKey() != null && entry.getValue() != null) {
				obj.put(entry.getKey(), entry.getValue());
			}
		}
		return obj;
	}

	@NonNull
	private static Map<String, String> jsonToMap(@Nullable JSONObject obj) {
		Map<String, String> result = new HashMap<>();
		if (obj == null) {
			return result;
		}
		Iterator<String> it = obj.keys();
		while (it.hasNext()) {
			String key = it.next();
			if (!obj.isNull(key)) {
				result.put(key, obj.optString(key, ""));
			}
		}
		return result;
	}

	@NonNull
	private static WritableMap stringMapToWritableMap(@NonNull Map<String, String> map) {
		WritableMap out = Arguments.createMap();
		for (Map.Entry<String, String> entry : map.entrySet()) {
			if (entry.getKey() != null && entry.getValue() != null) {
				out.putString(entry.getKey(), entry.getValue());
			}
		}
		return out;
	}
}
