package org.pyrbf.studio;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.webkit.ValueCallback;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.FrameLayout;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.MimeTypeMap;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.chaquo.python.Python;
import com.chaquo.python.android.AndroidPlatform;
import org.json.JSONObject;
import java.io.Closeable;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executors;

public final class StudioActivity extends Activity {
    private static final UUID SERIAL = UUID.fromString("00001101-0000-1000-8000-00805f9b34fb");
    private static final int CONNECT = 1, OPEN = 3;
    static final int EXPORT = 2;
    private final java.util.concurrent.ExecutorService worker = Executors.newSingleThreadExecutor();
    private final java.util.concurrent.ScheduledExecutorService clock =
            Executors.newSingleThreadScheduledExecutor();
    private static final String EDITOR = "file:///android_asset/index.html?android";
    private WebMessagePort editorPort;
    private WebView view;
    // The worker owns the connection. Each queued command captures the exact
    // session, so a later choice of even the same brick cannot inherit a Run.
    private record Session(PairedBrick device, Channel link) {}
    private volatile Session selected;
    private volatile Closeable active;
    private volatile boolean closed;
    private volatile int interruptedRun;
    private static final int BOOK = 4;
    private ValueCallback<Uri[]> chooser;
    private Integer permissionRequest;
    private FileRequest fileRequest;
    private String pickerWarning;
    // Slow document providers must never queue Stop behind a read or write.
    private final java.util.concurrent.ExecutorService files = Executors.newSingleThreadExecutor();
    private JSONObject languages, labels;
    BluetoothAccess bluetooth = new AndroidBluetooth();

    private record FileRequest(int id, int code, String source) {}

    interface BluetoothAccess {
        boolean available();
        boolean allowed();
        List<PairedBrick> paired();
    }

    interface BrickSocket extends Closeable {
        void connect() throws IOException;
        InputStream input() throws IOException;
        OutputStream output() throws IOException;
    }

    interface SocketFactory { BrickSocket open() throws IOException; }

    record PairedBrick(String name, String address, SocketFactory socket) {}

    @SuppressLint("MissingPermission")
    private final class AndroidBluetooth implements BluetoothAccess {
        private BluetoothAdapter adapter() {
            var manager = getSystemService(BluetoothManager.class);
            return manager == null ? null : manager.getAdapter();
        }

        @Override public boolean available() { return adapter() != null; }

        @Override public boolean allowed() {
            return Build.VERSION.SDK_INT < 31 || checkSelfPermission(
                    Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
        }

        @Override public List<PairedBrick> paired() {
            var adapter = adapter();
            var devices = new ArrayList<PairedBrick>();
            if (adapter == null || !adapter.isEnabled()) return devices;
            for (var device : adapter.getBondedDevices()) {
                if (device.getType() == BluetoothDevice.DEVICE_TYPE_LE) continue;
                String name = device.getName();
                devices.add(new PairedBrick(name == null ? "EV3" : name, device.getAddress(), () -> {
                    BluetoothSocket socket = device.createRfcommSocketToServiceRecord(SERIAL);
                    return new BrickSocket() {
                        @Override public void connect() throws IOException { socket.connect(); }
                        @Override public InputStream input() throws IOException { return socket.getInputStream(); }
                        @Override public OutputStream output() throws IOException { return socket.getOutputStream(); }
                        @Override public void close() throws IOException { socket.close(); }
                    };
                }));
            }
            return devices;
        }
    }

    @Override @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (state != null) pickerWarning = state.getString("pickerWarning");
        try (var input = getAssets().open("ui.json")) {
            var reader = new java.io.InputStreamReader(input, StandardCharsets.UTF_8);
            StringBuilder json = new StringBuilder();
            char[] buffer = new char[4096];
            for (int n; (n = reader.read(buffer)) != -1;) json.append(buffer, 0, n);
            languages = new JSONObject(json.toString());
            labels = languages.getJSONObject("en");
        } catch (Exception e) {
            throw new IllegalStateException("Missing bundled languages", e);
        }
        // Size the WebView itself to the safe area. Padding a WebView does
        // not reliably inset the web page painted inside it.
        var content = new FrameLayout(this);
        content.setBackgroundColor(0xff172541);
        view = new WebView(this);
        content.addView(view, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        if (Build.VERSION.SDK_INT >= 35) {
            content.setOnApplyWindowInsetsListener((container, insets) -> {
                var safe = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                container.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(content);
        if (Build.VERSION.SDK_INT >= 35) {
            var controls = getWindow().getInsetsController();
            if (controls != null) {
                controls.setSystemBarsAppearance(0, WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
            }
            content.requestApplyInsets();
        }
        var settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccess(false);
        view.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback,
                                                       FileChooserParams params) {
                if (chooser != null) return false;
                chooser = callback;
                try {
                    startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), BOOK);
                } catch (RuntimeException error) {
                    chooser = null;
                    return false;
                }
                return true;
            }
        });
        view.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView v, String url) {
                if (closed || !EDITOR.equals(url) || !EDITOR.equals(v.getUrl())) return;
                // A JavaScript interface is injected into every frame. Instead give
                // only the verified local top-level page a private message channel.
                if (editorPort != null) editorPort.close();
                WebMessagePort[] channel = v.createWebMessageChannel();
                editorPort = channel[0];
                Bridge bridge = new Bridge();
                editorPort.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                    @Override public void onMessage(WebMessagePort port, WebMessage message) {
                        String text = message.getData();
                        int end = text.indexOf('\n');
                        if (end > 0) bridge.request(Integer.parseInt(text.substring(0, end)), text.substring(end + 1));
                    }
                });
                v.postWebMessage(new WebMessage("studio-port", new WebMessagePort[]{channel[1]}), Uri.parse("*"));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (!r.isForMainFrame()) {
                    return !"file:///android_asset/reader.html".equals(
                        r.getUrl().buildUpon().clearQuery().fragment(null).build().toString());
                }
                // The editor reloads itself to go back to a working copy or to try again.
                if (EDITOR.equals(r.getUrl().toString())) return false;
                // Links such as where to get an AI key open in the browser.
                if (r.hasGesture() && "https".equals(r.getUrl().getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); }
                    catch (RuntimeException ignored) {}
                }
                return true;
            }
        });
        view.loadUrl(EDITOR);
    }

    @Override public void onBackPressed() {
        view.evaluateJavascript("(()=>{const book=document.getElementById('book');" +
                "if(book?.open){book.close();return true}" +
                "const saved=document.getElementById('scenes');if(saved?.open){saved.close();return true}" +
                "if(typeof SimLab!=='undefined'&&SimLab.opened()){document.getElementById('backToCode').click();return true}" +
                "return false})()", handled -> {
            if (!closed && !"true".equals(handled)) super.onBackPressed();
        });
    }

    private void reply(int id, String json) {
        runOnUiThread(() -> {
            if (!closed) view.evaluateJavascript("window.complete(" + id + ","
                    + JSONObject.quote(json) + ")", null);
        });
    }

    private void fail(int id, String message) {
        reply(id, "{\"error\":" + JSONObject.quote(message) + "}");
    }

    private final class Bridge {
        void request(int id, String raw) {
            runOnUiThread(() -> {
                if (closed) return;
                try {
                    JSONObject req = new JSONObject(raw);
                    labels = languages.getJSONObject(req.optString("lang", "en"));
                    switch (req.getString("method")) {
                        case "connect":
                            connect(id);
                            break;
                        case "interrupt":
                            interruptedRun = req.getInt("runId");
                            reply(id, "{}");
                            break;
                        case "stop":
                        case "runs":
                        case "csv":
                        case "ports":
                        case "upload":
                        case "direct":
                        case "play":
                            Session session = selected;
                            if (session == null) {
                                fail(id, "chooseFirst");
                                return;
                            }
                            submit(id, raw, session);
                            break;
                        case "guideLink":
                            Uri target = Uri.parse(req.getString("href"));
                            if (!"https".equals(target.getScheme()) || target.getHost() == null
                                    || target.getUserInfo() != null) throw new IllegalArgumentException("problem");
                            startActivity(new Intent(Intent.ACTION_VIEW, target));
                            reply(id, "{}");
                            break;
                        case "open":
                            pickFile(id, OPEN, null, new Intent(Intent.ACTION_OPEN_DOCUMENT)
                                .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"));
                            break;
                        case "exportCsv":
                        case "export":
                            pickFile(id, EXPORT, req.getString("source"), new Intent(Intent.ACTION_CREATE_DOCUMENT)
                                .addCategory(Intent.CATEGORY_OPENABLE).setType(
                                    "exportCsv".equals(req.getString("method")) ? "text/csv" : pythonMimeType())
                                .putExtra(Intent.EXTRA_TITLE, req.optString("name", "my_lesson.py")));
                            break;
                        default: submit(id, raw, null);
                    }
                } catch (Exception error) { fail(id, "problem"); }
            });
        }
    }

    private void disconnect() {
        selected = null;
        Channel.close(active);
        active = null;
    }

    private void pairingFailed(int id, String message) {
        worker.execute(() -> {
            disconnect();
            fail(id, message);
        });
    }

    private void connect(int id) {
        if (!bluetooth.available()) {
            pairingFailed(id, "pairFirst");
        } else if (bluetooth.allowed()) {
            choose(id);
        } else if (permissionRequest != null) {
            pairingFailed(id, "allow");
        } else {
            permissionRequest = id;
            try {
                requestPermissions(new String[]{Manifest.permission.BLUETOOTH_CONNECT}, CONNECT);
            } catch (RuntimeException error) {
                permissionRequest = null;
                pairingFailed(id, "allow");
            }
        }
    }

    private void choose(int id) {
        try {
            var devices = bluetooth.paired();
            if (devices.isEmpty()) {
                pairingFailed(id, "pairFirst");
                return;
            }
            String[] labels = new String[devices.size()];
            for (int i = 0; i < labels.length; i++) {
                var d = devices.get(i);
                labels[i] = d.name() + "   ·   " + d.address().substring(12);
            }
            var picker = new AlertDialog.Builder(this).setTitle(this.labels.optString("pair"))
                .setItems(labels, (dialog, index) -> worker.execute(() -> probe(id, devices.get(index))))
                .setOnCancelListener(dialog -> fail(id, "cancelled"));
            if (selected != null) {
                picker.setNegativeButton(this.labels.optString("disconnect"), (dialog, which) ->
                    worker.execute(() -> {
                        disconnect();
                        reply(id, "{\"disconnected\":true}");
                    }));
            }
            picker.show();
        } catch (SecurityException e) { pairingFailed(id, "allow"); }
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] grants) {
        super.onRequestPermissionsResult(code, names, grants);
        if (code != CONNECT || permissionRequest == null) return;
        int id = permissionRequest;
        permissionRequest = null;
        if (grants.length > 0 && grants[0] == PackageManager.PERMISSION_GRANTED) choose(id);
        else pairingFailed(id, "allow");
    }

    private static String pythonMimeType() {
        // Document providers may append .txt when given text/plain for a .py file.
        String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension("py");
        return type != null ? type : "application/octet-stream";
    }

    private void pickFile(int id, int code, String source, Intent intent) {
        if (fileRequest != null) {
            fail(id, "problem");
            return;
        }
        fileRequest = new FileRequest(id, code, source);
        try {
            startActivityForResult(intent, code);
        } catch (RuntimeException error) {
            fileRequest = null;
            fail(id, code == OPEN ? "file" : "saveError");
        }
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        // The original WebView callback is gone after recreation. Never restore
        // an old request ID or put a large lesson or CSV into the state bundle.
        state.putString("pickerWarning", fileRequest == null ? pickerWarning
                : labels.optString("pickerInterrupted"));
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code == BOOK && chooser != null) {
            Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
            chooser.onReceiveValue(uri != null && "content".equals(uri.getScheme()) ? new Uri[]{uri} : null);
            chooser = null;
            return;
        }
        FileRequest request = fileRequest;
        if (code != OPEN && code != EXPORT) return;
        if (request == null || code != request.code()) {
            if (result == RESULT_OK) {
                new AlertDialog.Builder(this).setMessage(pickerWarning == null
                        ? labels.optString("pickerInterrupted") : pickerWarning)
                        .setPositiveButton(android.R.string.ok, null).show();
            }
            pickerWarning = null;
            return;
        }
        fileRequest = null;
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        int id = request.id();
        if (uri == null) {
            fail(id, "cancelled");
            return;
        }
        if (code == OPEN) {
            files.execute(() -> {
                try (var input = getContentResolver().openInputStream(uri)) {
                    if (input == null) throw new IOException();
                    String source = LessonFile.read(input);
                    reply(id, "{\"source\":" + JSONObject.quote(source) +
                            ",\"name\":" + JSONObject.quote(displayName(uri)) + "}");
                } catch (LessonFile.NotPython e) { fail(id, "notPython"); }
                catch (IOException | SecurityException e) { fail(id, "file"); }
            });
            return;
        }
        files.execute(() -> {
            try {
                // ACTION_CREATE_DOCUMENT normally returns a new, empty document.
                // Some providers can return an existing one. Never truncate it.
                byte[] bytes = request.source().getBytes(StandardCharsets.UTF_8);
                try (var previous = getContentResolver().openInputStream(uri)) {
                    if (previous == null || previous.read() != -1) throw new IOException();
                }
                try (var stream = getContentResolver().openOutputStream(uri, "wt")) {
                    if (stream == null) throw new IOException();
                    stream.write(bytes);
                }
                reply(id, "{\"name\":" + JSONObject.quote(displayName(uri)) + "}");
            } catch (IOException | SecurityException e) { fail(id, "saveError"); }
        });
    }

    /** The name a person sees in the file picker, or nothing if the provider keeps it to itself. */
    private String displayName(Uri uri) {
        String[] column = {android.provider.OpenableColumns.DISPLAY_NAME};
        try (var row = getContentResolver().query(uri, column, null, null, null)) {
            String name = row != null && row.moveToFirst() ? row.getString(0) : null;
            return name == null ? "" : name;
        } catch (RuntimeException e) { return ""; }
    }

    private com.chaquo.python.PyObject api() {
        synchronized (Python.class) {
            if (!Python.isStarted()) Python.start(new AndroidPlatform(getApplicationContext()));
        }
        return Python.getInstance().getModule("studio.api");
    }

    private JSONObject request(String raw, Channel link) throws Exception {
        int runId = new JSONObject(raw).optInt("runId");
        link.stop = () -> runId != 0 && interruptedRun == runId;
        var result = new JSONObject(api().callAttr("request_json", raw, link).toString());
        if (link.failed() || result.optBoolean("transportError")) throw new IOException("Lost EV3 reply");
        return result;
    }

    private void probe(int id, PairedBrick device) {
        // Only an explicit, read-only Connect can replace a stale socket.
        // Never reconnect and replay a lesson, an upload or a Stop.
        boolean sameTarget = selected != null && selected.device().address().equals(device.address());
        boolean reuse = sameTarget;
        while (!closed) {
            String failure = "portOpenFailed";
            try {
                Channel link;
                if (reuse) {
                    link = selected.link();
                } else {
                    disconnect();
                    BrickSocket socket = device.socket().open();
                    active = socket;
                    if (closed) {
                        disconnect();
                        return;
                    }
                    Channel.timed(clock, socket, 12000, () -> { socket.connect(); return true; });
                    link = new Channel(socket.input(), socket.output(), socket, clock);
                }
                failure = "noBatteryReply";
                var result = request("{\"method\":\"battery\"}", link);
                if (!result.has("battery")) throw new IOException("No battery reading");
                failure = "portScanFailed";
                var ports = request("{\"method\":\"ports\"}", link);
                result.put("ports", ports.getJSONObject("ports"));
                result.put("device", device.name());
                result.put("sameTarget", sameTarget);
                selected = new Session(device, link);
                reply(id, result.toString());
                return;
            } catch (SecurityException denied) {
                disconnect();
                fail(id, "allow");
                return;
            } catch (Exception error) {
                disconnect();
                if (!reuse) {
                    fail(id, failure);
                    return;
                }
                reuse = false;
            }
        }
    }

    private void submit(int id, String raw, Session session) {
        worker.execute(() -> {
            if (closed) return;
            if (session != null && selected != session) {
                fail(id, "interrupted");
                return;
            }
            try {
                if (session == null) {
                    reply(id, api().callAttr("request_json", raw).toString());
                } else {
                    reply(id, request(raw, session.link()).toString());
                }
            } catch (Exception error) {
                if (session != null) disconnect();
                fail(id, session == null ? "problem" : "interrupted");
            }
        });
    }

    @Override protected void onDestroy() {
        closed = true;
        Channel.close(active);
        files.shutdown();
        worker.shutdownNow();
        clock.shutdownNow();
        if (editorPort != null) editorPort.close();
        view.destroy();
        super.onDestroy();
    }
}
