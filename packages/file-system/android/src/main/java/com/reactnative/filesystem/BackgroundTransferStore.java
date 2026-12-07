package com.reactnative.filesystem;

import android.content.Context;

import androidx.annotation.NonNull;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Map;
import java.util.Set;

final class BackgroundTransferStore {

	private final File baseDir;
	private final File partsDir;
	private final File tasksFile;

	BackgroundTransferStore(@NonNull Context appContext) {
		this.baseDir = new File(appContext.getFilesDir(), "sdcx_fs_bg");
		this.partsDir = new File(baseDir, "parts");
		this.tasksFile = new File(baseDir, "tasks.json");
		ensureDirs();
	}

	private void ensureDirs() {
		if (!baseDir.exists()) {
			//noinspection ResultOfMethodCallIgnored
			baseDir.mkdirs();
		}
		if (!partsDir.exists()) {
			//noinspection ResultOfMethodCallIgnored
			partsDir.mkdirs();
		}
	}

	@NonNull
	File partFileForTaskId(@NonNull String taskId) {
		ensureDirs();
		return new File(partsDir, FileSystemUtils.sha256String(taskId) + ".part");
	}

	void cleanupOrphanPartFiles(@NonNull Collection<BackgroundTransferRecord> records) {
		File[] children = partsDir.listFiles();
		if (children == null || children.length == 0) {
			return;
		}
		Set<String> referenced = new HashSet<>();
		for (BackgroundTransferRecord record : records) {
			if (record.partFilePath != null && !record.partFilePath.isEmpty()) {
				referenced.add(new File(record.partFilePath).getAbsolutePath());
			}
		}
		for (File child : children) {
			if (!referenced.contains(child.getAbsolutePath())) {
				//noinspection ResultOfMethodCallIgnored
				child.delete();
			}
		}
	}

	@NonNull
	synchronized Map<String, BackgroundTransferRecord> loadAll() {
		Map<String, BackgroundTransferRecord> records = new HashMap<>();
		if (!tasksFile.exists() || !tasksFile.isFile()) {
			return records;
		}
		try (FileInputStream in = new FileInputStream(tasksFile)) {
			byte[] bytes = FileSystemUtils.readAllBytes(in);
			if (bytes.length == 0) {
				return records;
			}
			JSONObject root = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
			Iterator<String> it = root.keys();
			while (it.hasNext()) {
				String key = it.next();
				JSONObject item = root.optJSONObject(key);
				BackgroundTransferRecord record = BackgroundTransferRecord.fromJson(item);
				if (record != null) {
					records.put(record.id, record);
				}
			}
		} catch (Exception ignored) {
			// Corrupt store should never crash app startup.
		}
		return records;
	}

	synchronized void saveAll(@NonNull Map<String, BackgroundTransferRecord> records) {
		ensureDirs();
		File tempFile = null;
		try {
			JSONObject root = new JSONObject();
			for (Map.Entry<String, BackgroundTransferRecord> entry : records.entrySet()) {
				if (!entry.getValue().ephemeral) {
					root.put(entry.getKey(), entry.getValue().toJson());
				}
			}
			byte[] bytes = root.toString().getBytes(StandardCharsets.UTF_8);
			tempFile = FileSystemUtils.siblingTempFile(tasksFile, "tasks");
			try (FileOutputStream out = new FileOutputStream(tempFile)) {
				out.write(bytes);
				out.getFD().sync();
			}
			FileSystemUtils.atomicReplace(tempFile, tasksFile, true);
			tempFile = null;
		} catch (Exception ignored) {
			if (tempFile != null && tempFile.exists()) {
				//noinspection ResultOfMethodCallIgnored
				tempFile.delete();
			}
		}
	}
}
