package app.trizum.capacitor;

import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Process;
import android.util.Base64;
import android.util.Base64OutputStream;
import androidx.core.content.IntentCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.concurrent.atomic.AtomicReference;

@CapacitorPlugin(name = "SharedPhoto")
public class SharedPhotoPlugin extends Plugin {
    private static final int MAX_BYTES = 16 * 1024 * 1024;
    private final AtomicReference<Intent> pending = new AtomicReference<>();

    @Override
    protected void handleOnNewIntent(Intent intent) {
        if (!Intent.ACTION_SEND.equals(intent.getAction()) ||
            (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;

        pending.set(intent);
        notifyListeners("photoAvailable", new JSObject());
    }

    // Capacitor runs plugin methods on its background handler. Cold launches
    // also call take() once the web app has registered its listener.
    @PluginMethod
    public void take(PluginCall call) {
        Intent intent = pending.getAndSet(null);
        if (intent == null) {
            call.resolve(new JSObject());
            return;
        }

        try {
            Uri uri = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri.class);
            if (uri == null || !"content".equals(uri.getScheme()) ||
                (getContext().getPackageName() + ".fileprovider").equals(uri.getAuthority()) ||
                getContext().checkUriPermission(uri, Process.myPid(), Process.myUid(),
                    Intent.FLAG_GRANT_READ_URI_PERMISSION) != PackageManager.PERMISSION_GRANTED) {
                call.reject("Missing photo permission");
                return;
            }

            var resolver = getContext().getContentResolver();
            String type = resolver.getType(uri);
            if (type == null || !type.startsWith("image/")) {
                call.reject("Expected one image");
                return;
            }

            ByteArrayOutputStream output = new ByteArrayOutputStream();
            try (InputStream input = resolver.openInputStream(uri);
                 Base64OutputStream encoder = new Base64OutputStream(output, Base64.NO_WRAP)) {
                if (input == null) throw new IOException();
                byte[] buffer = new byte[16384];
                int total = 0;
                int count;
                while ((count = input.read(buffer)) != -1) {
                    total += count;
                    if (total > MAX_BYTES) throw new IOException();
                    encoder.write(buffer, 0, count);
                }
                if (total == 0) throw new IOException();
            }
            JSObject result = new JSObject();
            result.put("type", type);
            result.put("data", output.toString("US-ASCII"));
            call.resolve(result);
        } catch (IOException | RuntimeException error) {
            call.reject("Could not read the shared photo");
        }
    }
}
