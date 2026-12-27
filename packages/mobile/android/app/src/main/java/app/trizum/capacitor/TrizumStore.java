package app.trizum.capacitor;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.util.AtomicFile;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.AEADBadTagException;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONArray;
import org.json.JSONObject;

/** Usable from Android components without a Capacitor bridge. */
public final class TrizumStore {
    private final String sessionAlias;
    private static final String CIPHER = "AES/GCM/NoPadding";
    private final String path;
    private final AtomicFile session;

    static { System.loadLibrary("trizum_storage"); }
    private static native String execute(String path, String request);

    public TrizumStore(Context context) {
        this(context.getNoBackupFilesDir(), "app.trizum.session");
    }

    TrizumStore(File directory, String sessionAlias) {
        this.sessionAlias = sessionAlias;
        path = new File(directory, "trizum.sqlite").getAbsolutePath();
        session = new AtomicFile(new File(directory, "session"));
    }

    public JSONArray request(String operation, JSONObject options) throws Exception {
        options.put("operation", operation);
        String response = execute(path, options.toString());
        if (response == null) throw new IllegalStateException("Native storage operation failed");
        return new JSONArray(response);
    }

    private SecretKey sessionKey(boolean create) throws Exception {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        if (keys.containsAlias(sessionAlias)) {
            SecretKey key = (SecretKey) keys.getKey(sessionAlias, null);
            if (key == null) throw new IllegalStateException("Session key unavailable");
            return key;
        }
        if (!create) return null;

        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(sessionAlias,
            KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build());
        return generator.generateKey();
    }

    public String readSession() throws Exception {
        if (!session.getBaseFile().exists()) return null;
        byte[] bytes = session.readFully();
        if (bytes.length < 12 + 16) return null;
        SecretKey key = sessionKey(false);
        if (key == null) return null;

        try {
            Cipher cipher = Cipher.getInstance(CIPHER);
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, bytes, 0, 12));
            return new String(cipher.doFinal(bytes, 12, bytes.length - 12), StandardCharsets.UTF_8);
        } catch (AEADBadTagException | KeyPermanentlyInvalidatedException invalid) {
            // These credentials cannot recover on retry. Propagate transient
            // Keystore and I/O errors so the app retains the offline identity.
            return null;
        }
    }

    public void writeSession(String token) throws Exception {
        if (token == null) {
            session.delete();
            if (session.getBaseFile().exists()) throw new IllegalStateException("Failed to clear session");
            return;
        }

        Cipher cipher = Cipher.getInstance(CIPHER);
        try {
            cipher.init(Cipher.ENCRYPT_MODE, sessionKey(true));
        } catch (KeyPermanentlyInvalidatedException invalid) {
            KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
            keys.load(null);
            keys.deleteEntry(sessionAlias);
            cipher.init(Cipher.ENCRYPT_MODE, sessionKey(true));
        }
        byte[] encrypted = cipher.doFinal(token.getBytes(StandardCharsets.UTF_8));
        byte[] iv = cipher.getIV();
        byte[] record = ByteBuffer.allocate(iv.length + encrypted.length).put(iv).put(encrypted).array();
        FileOutputStream stream = session.startWrite();
        try {
            stream.write(record);
            session.finishWrite(stream);
        } catch (Exception error) {
            session.failWrite(stream);
            throw error;
        }
        // AtomicFile can log a failed rename without throwing. Migration
        // may discard its only other copy once we acknowledge this write.
        verifySession(record);
    }

    void verifySession(byte[] expected) throws IOException {
        if (!Arrays.equals(expected, session.readFully())) {
            throw new IOException("Session replacement failed");
        }
    }
}
