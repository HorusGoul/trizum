package app.trizum.capacitor;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeUpdateEnvironmentPlugin.class);
        registerPlugin(NativeAppOpenAdPlugin.class);
        registerPlugin(NativeMediaSharePlugin.class);
        registerPlugin(PredictiveBackPlugin.class);
        registerPlugin(TrizumStoragePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
