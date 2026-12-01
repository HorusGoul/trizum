package app.trizum.capacitor;

import androidx.activity.BackEventCompat;
import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * PROTOTYPE: forwards the system back gesture to the web app as it happens, so
 * the app can animate with it instead of only hearing about it once committed.
 *
 * While enabled it owns Back. The web app disables it when Back would leave the
 * app, which hands the gesture to the system and its back-to-home preview.
 */
@CapacitorPlugin(name = "PredictiveBack")
public class PredictiveBackPlugin extends Plugin {

    private OnBackPressedCallback callback;

    @PluginMethod
    public void setEnabled(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));

        getActivity().runOnUiThread(() -> {
            if (callback == null) {
                // Registered on first use, after every other plugin, so it is asked first.
                callback = createCallback(enabled);
                getActivity().getOnBackPressedDispatcher().addCallback(getActivity(), callback);
            } else {
                callback.setEnabled(enabled);
            }

            call.resolve();
        });
    }

    private OnBackPressedCallback createCallback(boolean enabled) {
        return new OnBackPressedCallback(enabled) {
            @Override
            public void handleOnBackStarted(@NonNull BackEventCompat event) {
                notifyListeners("backStarted", describe(event));
            }

            @Override
            public void handleOnBackProgressed(@NonNull BackEventCompat event) {
                notifyListeners("backProgressed", describe(event));
            }

            @Override
            public void handleOnBackCancelled() {
                notifyListeners("backCancelled", new JSObject());
            }

            @Override
            public void handleOnBackPressed() {
                notifyListeners("backInvoked", new JSObject());
            }
        };
    }

    private JSObject describe(BackEventCompat event) {
        JSObject data = new JSObject();
        data.put("progress", event.getProgress());
        data.put("swipeEdge", event.getSwipeEdge() == BackEventCompat.EDGE_LEFT ? "left" : "right");
        data.put("touchY", event.getTouchY());

        return data;
    }
}
