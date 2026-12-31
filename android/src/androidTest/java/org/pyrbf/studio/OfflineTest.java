package org.pyrbf.studio;

import android.os.Build;
import android.os.SystemClock;
import android.view.MotionEvent;
import org.json.JSONArray;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.WebView;
import android.view.View;
import android.view.inspector.WindowInspector;
import android.widget.ListView;
import java.util.ArrayList;
import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.Manifest;
import android.content.pm.ActivityInfo;
import android.net.Uri;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;
import static org.junit.Assume.assumeTrue;

@RunWith(AndroidJUnit4.class)
public final class OfflineTest {
    private WebView webView(Activity activity) {
        ViewGroup root = activity.findViewById(android.R.id.content);
        ViewGroup container = (ViewGroup) root.getChildAt(0);
        return (WebView) container.getChildAt(0);
    }

    private String eval(ActivityScenario<StudioActivity> app, String code) throws Exception {
        var result = new CompletableFuture<String>();
        app.onActivity(activity -> {
            webView(activity).evaluateJavascript(code, result::complete);
        });
        return result.get(10, TimeUnit.SECONDS);
    }

    private void until(ActivityScenario<StudioActivity> app, String condition) throws Exception {
        for (int i = 0; i < 200; i++) {
            if ("true".equals(eval(app, condition))) return;
            Thread.sleep(250);
        }
        fail(condition + " failed. Footer " + eval(app, "document.querySelector('footer')?.textContent"));
    }

    private static final String READY = "document.querySelector('#simulate:enabled') !== null && document.documentElement.dataset.engine==='wasm'";

    private ActivityScenario<StudioActivity> fresh() throws Exception {
        var app = ActivityScenario.launch(StudioActivity.class);
        boolean ready = false;
        try {
            until(app, READY);
            eval(app, "window.previousPage = true; localStorage.clear()");
            app.onActivity(activity -> webView(activity).reload());
            until(app, READY + " && !window.previousPage");
            ready = true;
            return app;
        } finally {
            if (!ready) app.close();
        }
    }

    private Path cache(ActivityScenario<StudioActivity> app) {
        var cache = new AtomicReference<Path>();
        app.onActivity(activity -> cache.set(activity.getCacheDir().toPath()));
        return cache.get();
    }

    private Intent picker(ActivityScenario<StudioActivity> app, String action, Path file, String script)
            throws Exception {
        var instrumentation = InstrumentationRegistry.getInstrumentation();
        var launched = new CompletableFuture<Intent>();
        var monitor = new Instrumentation.ActivityMonitor() {
            @Override public Instrumentation.ActivityResult onStartActivity(Intent intent) {
                if (!action.equals(intent.getAction())) return null;
                launched.complete(intent);
                return file == null ? new Instrumentation.ActivityResult(Activity.RESULT_CANCELED, null)
                        : new Instrumentation.ActivityResult(Activity.RESULT_OK,
                                new Intent().setData(Uri.fromFile(file.toFile())));
            }
        };
        instrumentation.addMonitor(monitor);
        try {
            eval(app, script);
            return launched.get(10, TimeUnit.SECONDS);
        } finally {
            instrumentation.removeMonitor(monitor);
        }
    }

    private void footer(ActivityScenario<StudioActivity> app, String key) throws Exception {
        until(app, "!busy && document.querySelector('footer').textContent === t(" + JSONObject.quote(key) + ")");
    }

    @Test public void pickerResultWithoutItsOriginalEditorWarnsAndDoesNotWrite() throws Exception {
        try (var app = fresh()) {
            var target = cache(app).resolve("interrupted.py");
            Files.write(target, new byte[]{42});
            String message = eval(app, "t('pickerInterrupted')");
            app.onActivity(activity -> activity.onActivityResult(StudioActivity.EXPORT, Activity.RESULT_OK,
                    new Intent().setData(Uri.fromFile(target.toFile()))));
            InstrumentationRegistry.getInstrumentation().waitForIdleSync();
            var found = new java.util.concurrent.atomic.AtomicBoolean();
            app.onActivity(activity -> {
                for (var root : WindowInspector.getGlobalWindowViews()) {
                    android.widget.TextView label = root.findViewById(android.R.id.message);
                    if (label != null && JSONObject.quote(label.getText().toString()).equals(message)) {
                        found.set(true);
                        root.findViewById(android.R.id.button1).performClick();
                        break;
                    }
                }
            });
            assertTrue("Missing interrupted picker warning", found.get());
            assertArrayEquals(new byte[]{42}, Files.readAllBytes(target));
        }
    }

    @Test public void opensUtf8AndExportsPythonAndCsvThroughAndroid() throws Exception {
        try (var app = fresh()) {
            Path file = Files.createTempFile(cache(app), "student", ".py");
            Path csv = Files.createTempFile(cache(app), "measurement", ".csv");
            try {
                String source = "# spill av lyd på nytt · ü · звук\nrobot.beep(600, 0.15)";
                String open = "$('open').click()";
                Files.write(file, source.getBytes(StandardCharsets.UTF_8));
                Intent intent = picker(app, Intent.ACTION_OPEN_DOCUMENT, file, open);
                assertEquals("*/*", intent.getType());
                assertTrue(intent.hasCategory(Intent.CATEGORY_OPENABLE));
                until(app, "!busy && $('code').value === " + JSONObject.quote(source));
                String name = eval(app, "files.name");
                Files.write(file, ("\uFEFF\n<!DOCTYPE html>" + "a".repeat(90000)).getBytes(StandardCharsets.UTF_8));
                picker(app, Intent.ACTION_OPEN_DOCUMENT, file, open);
                footer(app, "notPython");
                assertEquals(JSONObject.quote(source), eval(app, "$('code').value"));
                assertEquals(name, eval(app, "files.name"));
                for (byte[] invalid : new byte[][]{new byte[]{35, 32, (byte) 0xc3}, "a".repeat(40001).getBytes(StandardCharsets.UTF_8)}) {
                    Files.write(file, invalid);
                    picker(app, Intent.ACTION_OPEN_DOCUMENT, file, open);
                    footer(app, "file");
                    assertEquals(JSONObject.quote(source), eval(app, "$('code').value"));
                    assertEquals(name, eval(app, "files.name"));
                }
                picker(app, Intent.ACTION_OPEN_DOCUMENT, null, open);
                footer(app, "cancelled");

                Files.write(file, source.getBytes(StandardCharsets.UTF_8));
                picker(app, Intent.ACTION_CREATE_DOCUMENT, file, "$('save').click()");
                footer(app, "saveError");
                assertEquals(source, new String(Files.readAllBytes(file), StandardCharsets.UTF_8));
                Files.write(file, new byte[0]);
                Intent python = picker(app, Intent.ACTION_CREATE_DOCUMENT, file, "$('save').click()");
                String type = android.webkit.MimeTypeMap.getSingleton().getMimeTypeFromExtension("py");
                assertEquals(type != null ? type : "application/octet-stream", python.getType());
                assertEquals(name, JSONObject.quote(python.getStringExtra(Intent.EXTRA_TITLE)));
                footer(app, "saved");
                String saved = new String(Files.readAllBytes(file), StandardCharsets.UTF_8);
                assertTrue(saved.contains("@classroom"));
                assertTrue(saved.contains(source.split("\n")[0]));
                assertTrue(saved.contains("robot.beep(600, 0.15)"));
                assertFalse(saved.contains("\r"));

                String rows = "seconds,touch\n0.0,0\n0.1,1\n";
                Files.write(csv, new byte[0]);
                Intent export = picker(app, Intent.ACTION_CREATE_DOCUMENT, csv,
                        "send('exportCsv',{name:'recording.csv',source:" + JSONObject.quote(rows)
                        + "}).then(() => window.csvSaved = true)");
                assertEquals("text/csv", export.getType());
                assertEquals("recording.csv", export.getStringExtra(Intent.EXTRA_TITLE));
                until(app, "window.csvSaved === true");
                assertArrayEquals(rows.getBytes(StandardCharsets.UTF_8), Files.readAllBytes(csv));
                assertEquals(JSONObject.quote(source), eval(app, "$('code').value"));
                assertEquals(name, eval(app, "files.name"));
            } finally {
                Files.deleteIfExists(file);
                Files.deleteIfExists(csv);
            }
        }
    }

    private void assertSafeBounds(ActivityScenario<StudioActivity> app) {
        if (Build.VERSION.SDK_INT < 35) return;
        app.onActivity(activity -> {
            WebView web = webView(activity);
            var insets = web.getRootWindowInsets();
            assertNotNull(insets);
            var bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            var bounds = activity.getWindowManager().getCurrentWindowMetrics().getBounds();
            int[] position = new int[2];
            web.getLocationOnScreen(position);
            assertTrue("WebView is underneath the Android status bar", position[1] >= bounds.top + bars.top);
            assertTrue("WebView is underneath the Android navigation bar",
                    position[1] + web.getHeight() <= bounds.bottom - bars.bottom);
            assertTrue("WebView is underneath a left inset", position[0] >= bounds.left + bars.left);
            assertTrue("WebView is underneath a right inset",
                    position[0] + web.getWidth() <= bounds.right - bars.right);
        });
    }

    @Test public void upgradeWorkspace() throws Exception {
        String mode = InstrumentationRegistry.getArguments().getString("upgrade");
        assumeTrue(mode != null);
        boolean previous = "previous".equals(mode);
        boolean seed = previous || "seed".equals(mode);
        assertTrue("Expected seed or verify", seed || "verify".equals(mode));
        String ready = previous ? "document.querySelector('#simulate:enabled') !== null" : READY;
        String source = "# Studio upgrade · bokmål\nrobot.beep(677, 0.15)";
        String exact = JSONObject.quote(source);
        try (var app = ActivityScenario.launch(StudioActivity.class)) {
            until(app, ready);
            if (seed) {
                eval(app, "$('code').value = " + exact + "; switchTo(true); persist()");
                until(app, "JSON.parse(localStorage.getItem('lesson-v1')).code === " + exact);
                eval(app, "window.previousPage = true");
                app.onActivity(activity -> webView(activity).reload());
                until(app, ready + " && !window.previousPage");
            }
            until(app, "$('python').getAttribute('aria-pressed') === 'true' && $('code').value === " + exact);
            // Give WebView's batched localStorage writes time to commit before adb replaces the app.
            if (seed) Thread.sleep(6000);
        }
    }

    private void setBluetooth(ActivityScenario<StudioActivity> app, boolean available, boolean allowed,
                              StudioActivity.PairedBrick... devices) {
        app.onActivity(activity -> activity.bluetooth = new StudioActivity.BluetoothAccess() {
            @Override public boolean available() { return available; }
            @Override public boolean allowed() { return allowed; }
            @Override public List<StudioActivity.PairedBrick> paired() { return Arrays.asList(devices); }
        });
    }

    @Test public void missingOrDeniedBluetoothStillAllowsOfflineWork() throws Exception {
        try (var app = fresh()) {
            setBluetooth(app, false, false);
            eval(app, "$('connect').click()");
            footer(app, "pairFirst");
            setBluetooth(app, true, true);
            eval(app, "$('connect').click()");
            footer(app, "pairFirst");
            if (Build.VERSION.SDK_INT >= 31) {
                setBluetooth(app, true, false);
                Intent permission = picker(app, "android.content.pm.action.REQUEST_PERMISSIONS", null,
                        "$('connect').click()");
                assertArrayEquals(new String[]{Manifest.permission.BLUETOOTH_CONNECT},
                        permission.getStringArrayExtra("android.content.pm.extra.REQUEST_PERMISSIONS_NAMES"));
                footer(app, "allow");
            }
            assertEquals("true", eval(app, "connected === null && $('stopRobot').disabled"));
            eval(app, "$('compile').click()");
            until(app, "!busy && document.querySelector('footer').textContent === t('compiled',{size:84})");
        }
    }

    private void choose(ActivityScenario<StudioActivity> app, String name) throws Exception {
        eval(app, "$('connect').click()");
        // Use the actual Android dialog's list. Accessibility action dispatch
        // can report success before the window has received a click.
        for (int attempt = 0; attempt < 80; attempt++) {
            var chosen = new AtomicReference<>(false);
            app.onActivity(activity -> {
                for (var root : WindowInspector.getGlobalWindowViews()) {
                    var matches = new ArrayList<View>();
                    root.findViewsWithText(matches, name, View.FIND_VIEWS_WITH_TEXT);
                    for (var item : matches) {
                        if (!(item.getParent() instanceof ListView list) || !item.isShown()) continue;
                        int row = list.getPositionForView(item);
                        if (row < 0 || !list.getItemAtPosition(row).toString().startsWith(name + "   ·   ")) continue;
                        chosen.set(list.performItemClick(item, row, list.getItemIdAtPosition(row)));
                        return;
                    }
                }
            });
            if (chosen.get()) return;
            Thread.sleep(100);
        }
        fail("Paired device was not selectable");
    }

    private static class BrickLink implements StudioActivity.BrickSocket {
        private final ByteArrayOutputStream request = new ByteArrayOutputStream();
        private ByteArrayInputStream reply = new ByteArrayInputStream(new byte[0]);
        volatile boolean closed;

        @Override public void connect() {}
        @Override public void close() { closed = true; }

        protected byte[] answer(byte[] frame) throws IOException {
            int size = (frame[5] & 255) | ((frame[6] & 3) << 8);
            byte[] data = new byte[size];
            if (size == 9) data[8] = 37;
            if (size == 16) for (int i = 0; i < size; i += 2) data[i] = 126;
            return response(frame, 2, data);
        }

        @Override public InputStream input() {
            return new InputStream() {
                @Override public int read() { return reply.read(); }
                @Override public int read(byte[] data, int start, int size) { return reply.read(data, start, size); }
            };
        }

        @Override public OutputStream output() {
            return new OutputStream() {
                @Override public void write(int value) { request.write(value); }
                @Override public void write(byte[] bytes, int start, int length) { request.write(bytes, start, length); }
                @Override public void flush() throws IOException {
                    reply = new ByteArrayInputStream(answer(request.toByteArray()));
                    request.reset();
                }
            };
        }
    }

    private static byte[] response(byte[] command, int type, byte... data) {
        byte[] frame = new byte[5 + data.length];
        frame[0] = (byte) (3 + data.length);
        frame[2] = command[2];
        frame[3] = command[3];
        frame[4] = (byte) type;
        System.arraycopy(data, 0, frame, 5, data.length);
        return frame;
    }

    @Test public void wrongPairedDeviceAndDisconnectedSocketClearTheConnection() throws Exception {
        try (var app = fresh()) {
            var wrong = new BrickLink() {
                @Override protected byte[] answer(byte[] frame) throws IOException {
                    byte[] reply = super.answer(frame);
                    reply[2]++;
                    return reply;
                }
            };
            setBluetooth(app, true, true, new StudioActivity.PairedBrick(
                    "Other device", "00:00:00:00:00:01", () -> wrong));
            choose(app, "Other device");
            footer(app, "noBatteryReply");
            assertTrue(wrong.closed);
            assertEquals("true", eval(app, "connected === null && $('scanPorts').disabled"));

            var lost = new BrickLink() {
                int calls;
                @Override protected byte[] answer(byte[] frame) throws IOException {
                    // Battery and ports reply. The very first Run loses the link.
                    if (++calls > 2) return new byte[0];
                    return super.answer(frame);
                }
            };
            var attempts = new java.util.concurrent.atomic.AtomicInteger();
            var restored = new BrickLink();
            setBluetooth(app, true, true, new StudioActivity.PairedBrick(
                    "Test EV3", "00:00:00:00:00:02", () -> switch (attempts.incrementAndGet()) {
                        case 1 -> lost;
                        case 2 -> throw new IOException("Bluetooth unavailable");
                        default -> restored;
                    }));
            choose(app, "Test EV3");
            until(app, "!busy && connected?.battery === 37");
            assertFalse(lost.closed);
            eval(app, "$('play').click()");
            footer(app, "interrupted");
            assertTrue(lost.closed);
            assertEquals(3, lost.calls);
            assertEquals(1, attempts.get());
            assertEquals("true", eval(app, "connected === null && $('stopRobot').disabled && $('physical').hidden"));
            eval(app, "send('stop').catch(e => window.nativeStopError = e.key)");
            until(app, "window.nativeStopError === 'chooseFirst'");
            choose(app, "Test EV3");
            footer(app, "portOpenFailed");
            assertEquals("true", eval(app, "connected === null && $('stopRobot').disabled"));
            choose(app, "Test EV3");
            footer(app, "battery");
            assertEquals(3, attempts.get());
            assertFalse(restored.closed);
        }
    }

    @Test public void keepCheckedSocketUntilExplicitDisconnectOrFailure() throws Exception {
        var first = new BrickLink() {
            int packets;
            volatile boolean stale;
            @Override protected byte[] answer(byte[] frame) throws IOException {
                packets++;
                return stale ? new byte[0] : super.answer(frame);
            }
        };
        var second = new BrickLink();
        var last = new BrickLink();
        try (var app = fresh()) {
            var sockets = List.of(first, second, last).iterator();
            setBluetooth(app, true, true, new StudioActivity.PairedBrick(
                    "Test EV3", "00:00:00:00:00:02", sockets::next));
            choose(app, "Test EV3");
            footer(app, "battery");
            eval(app, "$('readPorts').click()");
            until(app, "!busy && connected?.battery === 37");
            assertEquals(3, first.packets);
            choose(app, "Test EV3");
            footer(app, "battery");
            assertEquals(5, first.packets);
            assertFalse(first.closed);
            first.stale = true;
            choose(app, "Test EV3");
            footer(app, "battery");
            assertTrue(first.closed);
            assertFalse(second.closed);
            eval(app, "$('connect').click()");
            var tapped = new java.util.concurrent.atomic.AtomicBoolean();
            for (int i = 0; i < 60 && !tapped.get(); i++) {
                app.onActivity(activity -> {
                    for (var root : WindowInspector.getGlobalWindowViews()) {
                        View button = root.findViewById(android.R.id.button2);
                        if (button != null && button.isShown() && button.performClick()) {
                            tapped.set(true);
                            return;
                        }
                    }
                });
                Thread.sleep(100);
            }
            assertTrue(tapped.get());
            footer(app, "disconnected");
            assertTrue(second.closed);
            assertEquals("true", eval(app, "connected === null && $('stopRobot').disabled"));
            choose(app, "Test EV3");
            footer(app, "battery");
            assertFalse(last.closed);
        }
        assertTrue(last.closed);
    }

    @Test public void portProbeFailureClosesSocketBeforeSwitching() throws Exception {
        try (var app = fresh()) {
            var badPorts = new BrickLink() {
                @Override protected byte[] answer(byte[] frame) throws IOException {
                    return frame[5] == 16 ? new byte[0] : super.answer(frame);
                }
            };
            var original = new BrickLink();
            setBluetooth(app, true, true,
                    new StudioActivity.PairedBrick("First", "00:00:00:00:00:01", () -> original),
                    new StudioActivity.PairedBrick("Next", "00:00:00:00:00:02", () -> badPorts));
            choose(app, "First");
            footer(app, "battery");
            var namesake = new BrickLink();
            setBluetooth(app, true, true,
                    new StudioActivity.PairedBrick("First", "00:00:00:00:01:01", () -> namesake),
                    new StudioActivity.PairedBrick("Next", "00:00:00:00:00:02", () -> badPorts));
            choose(app, "First");
            until(app, "!busy && connected?.sameTarget === false && " +
                    "document.querySelector('footer').textContent === t('previousBrick') + ' ' + t('battery')");
            assertTrue(original.closed);
            assertFalse(namesake.closed);
            choose(app, "Next");
            until(app, "!busy && document.querySelector('footer').textContent === " +
                    "t('previousBrick') + ' ' + t('portScanFailed')");
            assertTrue(namesake.closed);
            assertTrue(badPorts.closed);
            assertEquals("true", eval(app, "connected === null && $('stopRobot').disabled"));
        }
    }

    @Test public void stopInterruptsTheActiveRunAndChecksIdleOnTheSameSocket() throws Exception {
        try (var app = fresh()) {
            var observed = new CountDownLatch(1);
            var resume = new CountDownLatch(1);
            var stopped = new CountDownLatch(1);
            var run = new BrickLink() {
                int direct, probes;
                byte[] image;
                @Override protected byte[] answer(byte[] frame) throws IOException {
                    if (++probes <= 2) return super.answer(frame);
                    if (frame[4] == 1) {
                        byte op = frame[5];
                        return switch (op & 255) {
                            case 0x99 -> {
                                byte[] list = new String(frame, 8, frame.length - 8, StandardCharsets.UTF_8)
                                        .equals("../prjs\0") ? "PyRBF/\n".getBytes(StandardCharsets.UTF_8) : new byte[0];
                                byte[] result = Arrays.copyOf(new byte[]{op, 8, (byte) list.length, 0, 0, 0, 1},
                                        7 + list.length);
                                System.arraycopy(list, 0, result, 7, list.length);
                                yield response(frame, 3, result);
                            }
                            case 0x92 -> response(frame, 3, op, (byte) 0, (byte) 1);
                            case 0x93 -> {
                                image = Arrays.copyOfRange(frame, 7, frame.length);
                                yield response(frame, 3, op, (byte) 8, (byte) 1);
                            }
                            case 0x94 -> {
                                byte[] result = Arrays.copyOf(new byte[]{op, 8, (byte) image.length, 0, 0, 0, 1},
                                        7 + image.length);
                                System.arraycopy(image, 0, result, 7, image.length);
                                yield response(frame, 3, result);
                            }
                            default -> throw new IOException("Unexpected file command");
                        };
                    }
                    return switch (++direct) {
                        case 1, 2 -> response(frame, 2, (byte) 0x40);
                        case 3 -> response(frame, 2, (byte) 0x10);
                        case 4, 5 -> {
                            if (direct == 4) {
                                observed.countDown();
                                try {
                                    if (!resume.await(4, TimeUnit.SECONDS)) throw new IOException("Stop did not arrive");
                                } catch (InterruptedException error) { throw new IOException(error); }
                            }
                            yield response(frame, 2, new byte[]{0x10, 1, 0, 0, 0x49, 1, 0, 0});
                        }
                        case 6 -> {
                            if (frame[7] != 2) throw new IOException("Expected the EV3 stop opcode");
                            stopped.countDown();
                            yield response(frame, 2);
                        }
                        case 7 -> response(frame, 2, new byte[]{0x40, 0, 0, 0, 0, 0});
                        default -> throw new IOException("Unexpected direct command");
                    };
                }
            };
            var sockets = List.of(run).iterator();
            setBluetooth(app, true, true, new StudioActivity.PairedBrick(
                    "Test EV3", "00:00:00:00:00:03", sockets::next));
            choose(app, "Test EV3");
            until(app, "!busy && connected?.battery === 37");
            eval(app, "$('play').click()");
            try {
                assertTrue("Run did not reach the monitoring step", observed.await(10, TimeUnit.SECONDS));
                eval(app, "$('stopRobot').click()");
                until(app, "activeRun && stopping && requests.size === 1");
            } finally {
                resume.countDown();
            }
            footer(app, "robotStopped");
            assertEquals(0, stopped.getCount());
            assertFalse(run.closed);
            assertEquals("true", eval(app, "connected?.battery === 37 && !$('stopRobot').disabled"));
        }
    }

    @Test public void touchPanelsAndExamples() throws Exception {
        String script;
        try (InputStream file = InstrumentationRegistry.getInstrumentation().getContext()
                .getAssets().open("controls.js")) {
            script = new String(file.readAllBytes(), StandardCharsets.UTF_8);
        }
        try (var app = fresh()) {
            // Rotation has a separate test. Keep this WebView in its original
            // activity while exercising the two layouts with actual touch events.
            for (int width : new int[]{800, 360}) {
                app.onActivity(activity -> {
                    WebView web = webView(activity);
                    var layout = web.getLayoutParams();
                    layout.width = Math.round(width * activity.getResources().getDisplayMetrics().density);
                    web.setLayoutParams(layout);
                });
                until(app, READY + " && !busy && Math.abs(innerWidth-" + width + ")<=2");
                eval(app, "$('scale').click(); $('larger').click(); window.testPointer=true");
                until(app, "window.testPointer && $('scale').textContent==='125%'");
                for (String lang : new String[]{"nb", "ru", "de", "en"}) {
                    eval(app, "$('language').value='" + lang + "'; $('language').dispatchEvent(new Event('change'))");
                    until(app, READY + " && !busy && document.documentElement.lang==='" + lang + "'");
                    eval(app, script);
                    for (int i=0; i<300; i++) {
                        String result = eval(app, "window.controlsResult");
                        if (!"null".equals(result)) break;
                        String point = eval(app, "window.testPoint || null");
                        if (!"null".equals(point)) {
                            JSONArray pos = new JSONArray(point);
                            float x = (float) pos.getDouble(0), y = (float) pos.getDouble(1);
                            // A transient Android overlay can take focus between the JS
                            // hit test and this tap. Leave testPoint pending until ready.
                            int[] screen = new int[2];
                            boolean[] ready = {false};
                            app.onActivity(activity -> {
                                WebView web = webView(activity);
                                if (!web.hasWindowFocus() || !web.isShown() || web.isLayoutRequested()) return;
                                float ratio = web.getWidth() / (float) width;
                                int dx = Math.round(x * ratio), dy = Math.round(y * ratio);
                                android.graphics.Rect visible = new android.graphics.Rect();
                                if (!web.getLocalVisibleRect(visible) || !visible.contains(dx, dy)) return;
                                web.getLocationOnScreen(screen);
                                screen[0] += dx;
                                screen[1] += dy;
                                ready[0] = true;
                            });
                            if (!ready[0]) {
                                Thread.sleep(100);
                                continue;
                            }
                            // Send touchscreen input through Android so WebView receives
                            // a real finger gesture with the correct display and origin.
                            long start = SystemClock.uptimeMillis();
                            var instrumentation = InstrumentationRegistry.getInstrumentation();
                            for (int action : new int[]{MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP}) {
                                MotionEvent tap = MotionEvent.obtain(start, SystemClock.uptimeMillis(),
                                        action, screen[0], screen[1], 0);
                                tap.setSource(android.view.InputDevice.SOURCE_TOUCHSCREEN);
                                try { instrumentation.sendPointerSync(tap); }
                                finally { tap.recycle(); }
                                SystemClock.sleep(80);
                            }
                            eval(app, "window.testPoint=null");
                        }
                        Thread.sleep(100);
                    }
                    assertEquals(lang + " at " + width, JSONObject.quote("passed"), eval(app, "window.controlsResult"));
                }
            }
        }
    }

    @Test public void compactToolbarFitsBelowAndroidSystemBars() throws Exception {
        try (var app = fresh()) {
            app.onActivity(activity -> activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE));
            until(app, "innerWidth > innerHeight");
            assertSafeBounds(app);
            assertLocalizedToolbar(app);
            app.onActivity(activity -> activity.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT));
            until(app, "innerHeight > innerWidth");
            assertSafeBounds(app);
            app.onActivity(activity -> {
                WebView web = webView(activity);
                var layout = web.getLayoutParams();
                layout.width = Math.min(web.getWidth(),
                        Math.round(350 * activity.getResources().getDisplayMetrics().density));
                web.setLayoutParams(layout);
            });
            until(app, "document.documentElement.classList.contains('android-compact')");
            eval(app, "connected={device:'LEGO1',battery:37};renderConnection()");
            assertLocalizedToolbar(app);
            assertEquals("true", eval(app, "document.querySelector('#tools #language') !== null && " +
                    "document.querySelector('#tools .scale') !== null"));
            eval(app, "document.getElementById('menu').click();document.getElementById('larger').click()");
            until(app, "document.getElementById('scale').textContent==='125%' && " +
                    "document.getElementById('menu').getAttribute('aria-expanded')==='true'");
        }
    }

    private void assertLocalizedToolbar(ActivityScenario<StudioActivity> app) throws Exception {
        String[][] locales = {{"en", "Run from tablet"}, {"nb", "Kjør fra nettbrettet"},
                {"de", "Vom Tablet starten"}, {"ru", "Запуск с планшета"}};
        for (String[] locale : locales) {
            String id = JSONObject.quote(locale[0]);
            eval(app, "$('language').value = " + id + "; $('language').dispatchEvent(new Event('change'))");
            until(app, "!busy && document.documentElement.lang === " + id);
            assertEquals(JSONObject.quote(locale[1]), eval(app, "document.querySelector('#direct span').textContent"));
            assertEquals("true", eval(app, "!connected || ($('brickGauge').offsetWidth > 0 && " +
                    "$('connect').getAttribute('aria-label').includes(t('batteryLevel',{level:37})) && " +
                    "$('brickGauge').style.getPropertyValue('--charge') === '37%')"));
            until(app, """
                    (() => {
                        const bar = document.querySelector('header');
                        const buttons = ['menu','blockZoom','connect','play'].map(id => document.getElementById(id));
                        const rects = buttons.map(button => button.getBoundingClientRect());
                        return getComputedStyle(bar).flexWrap === 'nowrap' && bar.scrollWidth <= bar.clientWidth &&
                            rects.every(rect => rect.width > 0 && rect.top < rects[0].bottom &&
                                rect.bottom > rects[0].top);
                    })()
                    """);
        }
    }

    // Going back to a working copy and Try again reload from inside the page.
    @Test public void theEditorCanReloadItself() throws Exception {
        try (var app = fresh()) {
            eval(app, "window.previousPage = true; location.reload()");
            until(app, READY + " && !window.previousPage");
            // The new page has its own channel to Android.
            eval(app, "studioCore.verifyRunner().then(() => window.answered = true)");
            until(app, "window.answered === true");
        }
    }

    @Test public void backLeavesTheScenariosAndTheSimulatorBeforeTheApp() throws Exception {
        try (var app = fresh()) {
            eval(app, "$('openLab').click(); $('simModes').querySelector('[data-mode=field]').click()");
            until(app, "SimLab.opened() && !!document.querySelector('#fieldView .sf-mat')");
            eval(app, "$('saves').click()");
            until(app, "$('scenes').open");
            app.onActivity(StudioActivity::onBackPressed);
            until(app, "!$('scenes').open");
            assertEquals("true", eval(app, "SimLab.opened()"));
            app.onActivity(StudioActivity::onBackPressed);
            until(app, "!SimLab.opened() && " + READY);
            app.onActivity(activity -> assertFalse(activity.isFinishing()));
        }
    }

    @Test public void editorUsesEmbeddedPythonOffline() throws Exception {
        try (var app = fresh()) {
            eval(app, "document.getElementById('scale').click();document.getElementById('larger').click()");
            until(app, "document.getElementById('scale').textContent === '125%' && " +
                    "parseFloat(getComputedStyle(document.querySelector('.blocklyToolboxCategoryLabel')).fontSize) > 18");
            eval(app, "document.getElementById('python').click()");
            until(app, "document.getElementById('code').value.includes('robot.beep(523')");
            eval(app, "document.getElementById('simulate').click()");
            until(app, "document.getElementById('events').textContent.includes('784 Hz')");
            eval(app, "document.getElementById('compile').click()");
            until(app, "document.querySelector('footer').textContent.includes('84 bytes')");
            eval(app, "send('practice',active()).then(result => window.rehearsed = result.size)");
            until(app, "window.rehearsed === 84 && !busy");
            String python = eval(app, "document.getElementById('code').value");
            eval(app, "document.getElementById('language').value='ru';" +
                    "document.getElementById('language').dispatchEvent(new Event('change'))");
            until(app, "document.documentElement.lang === 'ru' && !busy");
            eval(app, "document.getElementById('blocks').click()");
            until(app, "document.getElementById('canvas').textContent.replace(/\u00a0/g,' ')" +
                    ".includes('при запуске программы') && !busy");
            eval(app, "document.getElementById('python').click()");
            // Monaco displays the lesson. The hidden textarea mirrors the exact file contents.
            until(app, "!busy && document.getElementById('python').getAttribute('aria-pressed') === 'true' && " +
                    "document.querySelector('#pythonEditor .monaco-editor .view-line')?.getBoundingClientRect().height > 0 && " +
                    "document.querySelector('#pythonEditor .monaco-editor textarea') !== null");
            assertEquals(python, eval(app, "document.getElementById('code').value"));
        }
    }

    @Test public void guidesStayInTheAppAndBackReturnsToTheLesson() throws Exception {
        var instrumentation = InstrumentationRegistry.getInstrumentation();
        var launched = new CompletableFuture<Intent>();
        var monitor = new Instrumentation.ActivityMonitor() {
            @Override public Instrumentation.ActivityResult onStartActivity(Intent intent) {
                if (!Intent.ACTION_VIEW.equals(intent.getAction())) return null;
                launched.complete(intent);
                return new Instrumentation.ActivityResult(Activity.RESULT_CANCELED, null);
            }
        };
        try (var app = fresh()) {
            instrumentation.addMonitor(monitor);
            eval(app, "document.getElementById('guides').click()");
            until(app, "$('book')?.open && $('book').dataset.ready==='true'");
            assertFalse(launched.isDone());
            assertEquals("true", eval(app, "$('book').querySelector('iframe').sandbox.value==='allow-scripts'"));
            eval(app, "$('manageGuides').click()");
            until(app, "!$('getGuides').hidden && $('getGuides').textContent===t('guideSave')");
            eval(app, "$('closeDownloads').click()");
            app.onActivity(StudioActivity::onBackPressed);
            until(app, "!$('book').open && " + READY);
            eval(app, "$('guides').click()");
            until(app, "$('book').open && $('book').dataset.ready==='true'");
            eval(app, "$('guideEditor').click()");
            assertEquals("false", eval(app, "$('book').open"));
            assertFalse(launched.isDone());
        } finally {
            instrumentation.removeMonitor(monitor);
        }
    }
}
