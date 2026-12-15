package app.trizum.capacitor;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeUpdateEnvironmentPlugin.class);
        registerPlugin(NativeAppOpenAdPlugin.class);
        registerPlugin(PredictiveBackPlugin.class);
        registerPlugin(SharedPhotoPlugin.class);
        if (savedInstanceState != null && Intent.ACTION_SEND.equals(getIntent().getAction())) {
            setIntent(new Intent());
        }
        super.onCreate(savedInstanceState);
    }
}
