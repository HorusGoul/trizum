package app.trizum.capacitor;

import static org.junit.Assert.*;

import android.util.Base64;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.security.KeyStore;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class TrizumStoreTest {
    private static final String ALIAS = "app.trizum.storage.test";
    private File directory;
    private TrizumStore store;
    private KeyStore keys;

    @Before
    public void setup() throws Exception {
        File cache = InstrumentationRegistry.getInstrumentation().getTargetContext().getCacheDir();
        directory = new File(cache, "storage-test");
        assertTrue(directory.isDirectory() || directory.mkdirs());
        store = new TrizumStore(directory, ALIAS);
        keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
    }

    @After
    public void cleanup() throws Exception {
        keys.deleteEntry(ALIAS);
        for (File file : directory.listFiles()) assertTrue(file.delete());
        assertTrue(directory.delete());
    }

    @Test
    public void lostKeyDoesNotGenerateAnotherKeyOnRead() throws Exception {
        store.writeSession("first");
        assertEquals("first", store.readSession());
        keys.deleteEntry(ALIAS);
        assertNull(store.readSession());
        assertFalse(keys.containsAlias(ALIAS));
        store.writeSession("second");
        assertEquals("second", store.readSession());
        store.writeSession(null);
        assertNull(store.readSession());
    }

    @Test
    public void invalidTagDoesNotBlockNewSignIn() throws Exception {
        store.writeSession("first");
        try (RandomAccessFile file = new RandomAccessFile(new File(directory, "session"), "rw")) {
            int value = file.read();
            file.seek(0);
            file.write(value ^ 1);
        }
        assertNull(store.readSession());
        store.writeSession("second");
        assertEquals("second", store.readSession());
    }

    @Test
    public void previousRecordCannotAcknowledgeReplacement() throws Exception {
        store.writeSession("first");
        assertThrows(IOException.class, () -> store.verifySession(new byte[32]));
        assertEquals("first", store.readSession());
    }

    @Test
    public void largeRecordsCrossTheNativeBridgeIndividually() throws Exception {
        for (int i = 0; i < 4; i++) {
            JSONObject record = new JSONObject().put("key", "documents/" + i + "/snapshot/one/")
                .put("value", Base64.encodeToString(new byte[5 * 1024 * 1024], Base64.NO_WRAP));
            store.request("write", new JSONObject().put("entries", new JSONArray().put(record)).put("insertOnly", false));
        }
        JSONArray saved = store.request("read", new JSONObject().put("key", "documents/").put("range", true).put("keysOnly", true));
        assertEquals(4, saved.length());
    }
}
