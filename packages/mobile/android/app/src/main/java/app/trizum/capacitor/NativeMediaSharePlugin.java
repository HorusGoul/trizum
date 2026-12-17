package app.trizum.capacitor;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(
    name = "NativeMediaShare",
    permissions = {
        @Permission(alias = "storage", strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }),
    }
)
public class NativeMediaSharePlugin extends Plugin {

    private static final String TAG = "NativeMediaShare";
    private static final String SHARE_SUBDIR = "wrapped-share";
    private static final String GALLERY_ALBUM = "trizum";
    private static final String DEFAULT_FILE_NAME = "trizum-wrapped.png";

    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();

    @Override
    protected void handleOnDestroy() {
        ioExecutor.shutdown();
        super.handleOnDestroy();
    }

    @PluginMethod
    public void writeShareImage(PluginCall call) {
        String base64 = call.getString("base64");
        String fileName = sanitizeFileName(call.getString("fileName"));

        if (base64 == null || base64.isEmpty()) {
            call.reject("base64 image data is required");
            return;
        }

        ioExecutor.execute(() -> {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                if (bytes.length == 0) {
                    call.reject("Decoded image data is empty");
                    return;
                }

                File shareDir = new File(getContext().getCacheDir(), SHARE_SUBDIR);
                if (!shareDir.exists() && !shareDir.mkdirs()) {
                    call.reject("Could not create share cache directory");
                    return;
                }

                clearDirectory(shareDir);

                File outputFile = new File(shareDir, fileName);
                try (FileOutputStream stream = new FileOutputStream(outputFile)) {
                    stream.write(bytes);
                    stream.flush();
                }

                JSObject result = new JSObject();
                result.put("uri", Uri.fromFile(outputFile).toString());
                call.resolve(result);
            } catch (IllegalArgumentException exception) {
                Logger.error(TAG, "Invalid base64 image payload", exception);
                call.reject("Invalid image data");
            } catch (IOException exception) {
                Logger.error(TAG, "Failed to write share image", exception);
                call.reject("Could not prepare image for sharing");
            }
        });
    }

    @PluginMethod
    public void saveImageToGallery(PluginCall call) {
        String base64 = call.getString("base64");

        if (base64 == null || base64.isEmpty()) {
            call.reject("base64 image data is required");
            return;
        }

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q && getPermissionState("storage") != PermissionState.GRANTED) {
            requestPermissionForAlias("storage", call, "saveImagePermissionCallback");
            return;
        }

        performSaveImageToGallery(call);
    }

    @PermissionCallback
    private void saveImagePermissionCallback(PluginCall call) {
        if (getPermissionState("storage") != PermissionState.GRANTED) {
            call.reject("Storage permission is required to save images");
            return;
        }

        performSaveImageToGallery(call);
    }

    private void performSaveImageToGallery(PluginCall call) {
        String base64 = call.getString("base64");
        String fileName = sanitizeFileName(call.getString("fileName"));
        String mimeType = call.getString("mimeType", "image/png");

        if (base64 == null || base64.isEmpty()) {
            call.reject("base64 image data is required");
            return;
        }

        ioExecutor.execute(() -> {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                if (bytes.length == 0) {
                    call.reject("Decoded image data is empty");
                    return;
                }

                String savedUri = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? saveWithMediaStore(bytes, fileName, mimeType)
                    : saveLegacyPublicPictures(bytes, fileName, mimeType);

                JSObject result = new JSObject();
                result.put("saved", true);
                result.put("uri", savedUri);
                call.resolve(result);
            } catch (IllegalArgumentException exception) {
                Logger.error(TAG, "Invalid base64 image payload", exception);
                call.reject("Invalid image data");
            } catch (IOException | SecurityException exception) {
                Logger.error(TAG, "Failed to save image to gallery", exception);
                call.reject("Could not save image to gallery");
            }
        });
    }

    private String saveWithMediaStore(byte[] bytes, String fileName, String mimeType) throws IOException {
        ContentResolver resolver = getContext().getContentResolver();
        ContentValues values = new ContentValues();
        values.put(MediaStore.Images.Media.DISPLAY_NAME, fileName);
        values.put(MediaStore.Images.Media.MIME_TYPE, mimeType);
        values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + File.separator + GALLERY_ALBUM);
        values.put(MediaStore.Images.Media.IS_PENDING, 1);

        Uri uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
        if (uri == null) {
            throw new IOException("MediaStore insert returned null");
        }

        try {
            try (OutputStream stream = resolver.openOutputStream(uri)) {
                if (stream == null) {
                    throw new IOException("Could not open MediaStore output stream");
                }
                stream.write(bytes);
                stream.flush();
            }

            ContentValues publishValues = new ContentValues();
            publishValues.put(MediaStore.Images.Media.IS_PENDING, 0);
            resolver.update(uri, publishValues, null, null);
            return uri.toString();
        } catch (IOException | RuntimeException exception) {
            resolver.delete(uri, null, null);
            throw exception;
        }
    }

    @SuppressWarnings("deprecation")
    private String saveLegacyPublicPictures(byte[] bytes, String fileName, String mimeType) throws IOException {
        File picturesDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES);
        File albumDir = new File(picturesDir, GALLERY_ALBUM);
        if (!albumDir.exists() && !albumDir.mkdirs()) {
            throw new IOException("Could not create Pictures directory");
        }

        File outputFile = new File(albumDir, fileName);
        try (FileOutputStream stream = new FileOutputStream(outputFile)) {
            stream.write(bytes);
            stream.flush();
        }

        MediaScannerConnection.scanFile(
            getContext(),
            new String[] { outputFile.getAbsolutePath() },
            new String[] { mimeType },
            null
        );

        return Uri.fromFile(outputFile).toString();
    }

    private static void clearDirectory(File directory) {
        File[] children = directory.listFiles();
        if (children == null) {
            return;
        }
        for (File child : children) {
            if (child.isFile()) {
                //noinspection ResultOfMethodCallIgnored
                child.delete();
            }
        }
    }

    private static String sanitizeFileName(String rawName) {
        if (rawName == null) {
            return DEFAULT_FILE_NAME;
        }
        String trimmed = rawName.trim().replaceAll("[^a-zA-Z0-9._-]", "_").replaceAll("^\\.+", "");
        if (trimmed.isEmpty()) {
            return DEFAULT_FILE_NAME;
        }
        if (!trimmed.toLowerCase().endsWith(".png")) {
            return trimmed + ".png";
        }
        return trimmed;
    }
}
