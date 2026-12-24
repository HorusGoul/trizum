package app.trizum.capacitor;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONObject;

/** Usable from Android components without a Capacitor bridge. */
public final class TrizumStore {
    private static final String SESSION_ALIAS = "app.trizum.session";
    private static final String CIPHER = "AES/GCM/NoPadding";
    private final String path;
    private final AtomicFile session;

    static { System.loadLibrary("trizum_storage"); }
    private static native String execute(String path, String request);

    public TrizumStore(Context context) {
        File directory = context.getNoBackupFilesDir();
        path = new File(directory, "trizum.sqlite").getAbsolutePath();
        session = new AtomicFile(new File(directory, "session"));
    }

    public JSONArray request(String operation, JSONObject options) throws Exception {
        options.put("operation", operation);
        String response = execute(path, options.toString());
        if (response == null) throw new IllegalStateException("Native storage operation failed");
        return new JSONArray(response);
    }

    private SecretKey sessionKey() throws Exception {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        if (keys.containsAlias(SESSION_ALIAS)) return (SecretKey) keys.getKey(SESSION_ALIAS, null);

        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(SESSION_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build());
        return generator.generateKey();
    }

    public String readSession() throws Exception {
        if (!session.getBaseFile().exists()) return null;
        byte[] bytes = session.readFully();
        Cipher cipher = Cipher.getInstance(CIPHER);
        cipher.init(Cipher.DECRYPT_MODE, sessionKey(), new GCMParameterSpec(128, bytes, 0, 12));
        return new String(cipher.doFinal(bytes, 12, bytes.length - 12), StandardCharsets.UTF_8);
    }

    public void writeSession(String token) throws Exception {
        if (token == null) {
            session.delete();
            if (session.getBaseFile().exists()) throw new IllegalStateException("Failed to clear session");
            return;
        }

        Cipher cipher = Cipher.getInstance(CIPHER);
        cipher.init(Cipher.ENCRYPT_MODE, sessionKey());
        byte[] encrypted = cipher.doFinal(token.getBytes(StandardCharsets.UTF_8));
        FileOutputStream stream = session.startWrite();
        try {
            stream.write(cipher.getIV());
            stream.write(encrypted);
            session.finishWrite(stream);
        } catch (Exception error) {
            session.failWrite(stream);
            throw error;
        }
    }
}
