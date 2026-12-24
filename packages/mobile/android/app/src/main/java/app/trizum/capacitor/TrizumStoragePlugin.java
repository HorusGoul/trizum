package app.trizum.capacitor;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "TrizumStorage")
public class TrizumStoragePlugin extends Plugin {
    private TrizumStore store;

    @Override
    public void load() {
        store = new TrizumStore(getContext());
    }

    private void execute(PluginCall call, String operation) {
        try {
            JSObject result = new JSObject();
            result.put("entries", store.request(operation, call.getData()));
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Native storage operation failed", error);
        }
    }

    @PluginMethod
    public void read(PluginCall call) { execute(call, "read"); }

    @PluginMethod
    public void write(PluginCall call) { execute(call, "write"); }

    @PluginMethod
    public void remove(PluginCall call) { execute(call, "remove"); }

    @PluginMethod
    public void readSession(PluginCall call) {
        try {
            JSObject result = new JSObject();
            result.put("token", store.readSession());
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Failed to read session", error);
        }
    }

    @PluginMethod
    public void writeSession(PluginCall call) {
        try {
            store.writeSession(call.getString("token"));
            call.resolve();
        } catch (Exception error) {
            call.reject("Failed to write session", error);
        }
    }
}
