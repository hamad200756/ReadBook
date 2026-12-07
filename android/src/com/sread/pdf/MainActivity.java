package com.sread.pdf;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Parcelable;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Base64;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.MimeTypeMap;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** يستضيف واجهة s.read_pdf داخل WebView ويقدّم لها خدمات الجهاز. */
public class MainActivity extends Activity {
    static final String HOST = "appassets.androidplatform.net";
    static final String BASE = "https://" + HOST + "/";
    static final int REQ_FILE = 1, REQ_SAVE = 2;

    WebView wv;
    ValueCallback<Uri[]> fileCb;
    Uri cameraUri;
    byte[] pendingSave;
    TextToSpeech tts;
    boolean ttsReady, ttsArabic;
    final Map<String, Uri> incoming = new HashMap<>();
    final List<JSONObject> incomingQueue = new ArrayList<>();
    int incomingSeq = 0;
    boolean pageReady = false;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (Build.VERSION.SDK_INT >= 23) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
        wv = new WebView(this);
        WebSettings s = wv.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setTextZoom(100);
        s.setSupportZoom(false);
        wv.setOverScrollMode(View.OVER_SCROLL_NEVER);
        wv.setBackgroundColor(0xFFF4EFE4);
        wv.addJavascriptInterface(new Bridge(), "NativeApp");
        wv.setWebViewClient(new Client());
        wv.setWebChromeClient(new Chrome());
        setContentView(wv);
        handleIntent(getIntent());
        wv.loadUrl(BASE + "index.html");

        tts = new TextToSpeech(this, new TextToSpeech.OnInitListener() {
            @Override public void onInit(int status) {
                if (status != TextToSpeech.SUCCESS) return;
                ttsReady = true;
                int r = tts.setLanguage(new Locale("ar"));
                ttsArabic = r != TextToSpeech.LANG_MISSING_DATA && r != TextToSpeech.LANG_NOT_SUPPORTED;
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String id) { js("window.__nativeTts&&__nativeTts('start','" + id + "')"); }
                    @Override public void onDone(String id) { js("window.__nativeTts&&__nativeTts('end','" + id + "')"); }
                    @Override public void onError(String id) { js("window.__nativeTts&&__nativeTts('error','" + id + "')"); }
                });
            }
        });
    }

    void js(final String code) {
        runOnUiThread(new Runnable() { @Override public void run() { wv.evaluateJavascript(code, null); } });
    }

    /* ---------- الملفات القادمة من تطبيقات أخرى ---------- */
    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        handleIntent(i);
        if (pageReady) js("window.__nativeIncoming&&__nativeIncoming()");
    }

    void handleIntent(Intent i) {
        if (i == null) return;
        String a = i.getAction();
        List<Uri> uris = new ArrayList<>();
        if (Intent.ACTION_VIEW.equals(a) && i.getData() != null) uris.add(i.getData());
        else if (Intent.ACTION_SEND.equals(a)) {
            Parcelable p = i.getParcelableExtra(Intent.EXTRA_STREAM);
            if (p instanceof Uri) uris.add((Uri) p);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(a)) {
            ArrayList<Parcelable> ps = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (ps != null) for (Parcelable p : ps) if (p instanceof Uri) uris.add((Uri) p);
        }
        for (Uri u : uris) {
            try {
                String key = "f" + (++incomingSeq);
                incoming.put(key, u);
                JSONObject o = new JSONObject();
                o.put("url", BASE + "__incoming/" + key);
                o.put("name", displayName(u));
                String t = getContentResolver().getType(u);
                o.put("type", t == null ? "" : t);
                incomingQueue.add(o);
            } catch (Exception ignored) { }
        }
        i.setAction(null);
    }

    String displayName(Uri u) {
        String name = null;
        if (ContentResolver.SCHEME_CONTENT.equals(u.getScheme())) {
            Cursor c = null;
            try {
                c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
                if (c != null && c.moveToFirst()) name = c.getString(0);
            } catch (Exception ignored) { } finally { if (c != null) c.close(); }
        }
        if (name == null) name = u.getLastPathSegment();
        if (name == null) name = "book";
        String t = getContentResolver().getType(u);
        if (!name.contains(".")) {
            if ("application/pdf".equals(t)) name += ".pdf";
            else if ("application/epub+zip".equals(t)) name += ".epub";
        }
        return name;
    }

    /* ---------- خدمة ملفات الواجهة من assets ---------- */
    class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (!HOST.equals(u.getHost())) return null;
            String path = u.getPath();
            if (path == null || path.equals("/")) path = "/index.html";
            Map<String, String> h = new HashMap<>();
            h.put("Access-Control-Allow-Origin", "*");
            h.put("Cache-Control", "no-cache");
            try {
                if (path.startsWith("/__incoming/")) {
                    Uri src = incoming.get(path.substring("/__incoming/".length()));
                    if (src == null) return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", h, null);
                    String t = getContentResolver().getType(src);
                    InputStream in = getContentResolver().openInputStream(src);
                    return new WebResourceResponse(t == null ? "application/octet-stream" : t, null, 200, "OK", h, in);
                }
                if (path.contains("..")) throw new Exception("bad path");
                InputStream in = getAssets().open("www" + path);
                return new WebResourceResponse(mime(path), mime(path).startsWith("text/") ? "utf-8" : null, 200, "OK", h, in);
            } catch (Exception e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", h, null);
            }
        }

        @SuppressWarnings("deprecation")
        @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
            Uri u = Uri.parse(url);
            if (HOST.equals(u.getHost())) return false;
            try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
            return true;
        }

        @Override public void onPageFinished(WebView view, String url) { pageReady = true; }
    }

    static String mime(String p) {
        String l = p.toLowerCase(Locale.ROOT);
        if (l.endsWith(".html")) return "text/html";
        if (l.endsWith(".js") || l.endsWith(".mjs")) return "text/javascript";
        if (l.endsWith(".css")) return "text/css";
        if (l.endsWith(".svg")) return "image/svg+xml";
        if (l.endsWith(".json") || l.endsWith(".webmanifest")) return "application/json";
        if (l.endsWith(".wasm")) return "application/wasm";
        if (l.endsWith(".woff2")) return "font/woff2";
        if (l.endsWith(".gz")) return "application/gzip";
        if (l.endsWith(".png")) return "image/png";
        return "application/octet-stream";
    }

    /* ---------- اختيار الملفات والكاميرا ---------- */
    class Chrome extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
            if (fileCb != null) fileCb.onReceiveValue(null);
            fileCb = cb;
            cameraUri = null;
            ArrayList<String> types = new ArrayList<>();
            boolean images = false;
            for (String t : params.getAcceptTypes()) {
                for (String part : t.split(",")) {
                    part = part.trim();
                    if (part.isEmpty()) continue;
                    if (part.startsWith(".")) {
                        String m = MimeTypeMap.getSingleton().getMimeTypeFromExtension(part.substring(1));
                        if (part.equals(".epub")) m = "application/epub+zip";
                        if (m != null) types.add(m);
                    } else types.add(part);
                    if (part.startsWith("image")) images = true;
                }
            }
            Intent camera = null;
            if (images) {
                try {
                    File f = new File(SharedFiles.dir(MainActivity.this), "camera-" + System.currentTimeMillis() + ".jpg");
                    f.createNewFile();
                    cameraUri = Uri.parse("content://" + SharedFiles.AUTH + "/" + f.getName());
                    camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                    camera.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
                    camera.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    camera.setClipData(ClipData.newRawUri("", cameraUri));
                } catch (Exception e) { camera = null; }
            }
            try {
                if (params.isCaptureEnabled() && camera != null) {
                    startActivityForResult(camera, REQ_FILE);
                    return true;
                }
                Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                pick.addCategory(Intent.CATEGORY_OPENABLE);
                pick.setType("*/*");
                if (!types.isEmpty()) pick.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
                pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                Intent chooser = Intent.createChooser(pick, "اختر ملفًا");
                if (camera != null) chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{camera});
                startActivityForResult(chooser, REQ_FILE);
            } catch (Exception e) {
                fileCb = null;
                Toast.makeText(MainActivity.this, "تعذّر فتح منتقي الملفات", Toast.LENGTH_SHORT).show();
                return false;
            }
            return true;
        }
    }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_FILE) {
            if (fileCb == null) return;
            Uri[] out = null;
            if (res == RESULT_OK) {
                if (data != null && data.getClipData() != null && data.getData() == null && data.getClipData().getItemCount() > 0
                        && !(cameraUri != null && cameraUri.equals(data.getClipData().getItemAt(0).getUri()))) {
                    ClipData cd = data.getClipData();
                    out = new Uri[cd.getItemCount()];
                    for (int i = 0; i < cd.getItemCount(); i++) out[i] = cd.getItemAt(i).getUri();
                } else if (data != null && data.getData() != null) {
                    out = new Uri[]{data.getData()};
                } else if (cameraUri != null) {
                    File f = new File(SharedFiles.dir(this), cameraUri.getLastPathSegment());
                    if (f.length() > 0) out = new Uri[]{cameraUri};
                }
            }
            fileCb.onReceiveValue(out);
            fileCb = null;
        } else if (req == REQ_SAVE) {
            if (res == RESULT_OK && data != null && data.getData() != null && pendingSave != null) {
                try {
                    OutputStream os = getContentResolver().openOutputStream(data.getData());
                    os.write(pendingSave);
                    os.close();
                    Toast.makeText(this, "حُفظ الملف", Toast.LENGTH_SHORT).show();
                } catch (Exception e) {
                    Toast.makeText(this, "تعذّر الحفظ", Toast.LENGTH_SHORT).show();
                }
            }
            pendingSave = null;
        }
    }

    /* ---------- زر الرجوع ---------- */
    @Override public void onBackPressed() {
        wv.evaluateJavascript("window.__onBack ? window.__onBack() : false", new ValueCallback<String>() {
            @Override public void onReceiveValue(String v) {
                if (!"true".equals(v)) MainActivity.super.onBackPressed();
            }
        });
    }

    @Override protected void onDestroy() {
        if (tts != null) tts.shutdown();
        super.onDestroy();
    }

    /* ---------- الجسر إلى JavaScript ---------- */
    class Bridge {
        @JavascriptInterface public boolean isNative() { return true; }

        @JavascriptInterface public void saveFile(final String name, final String mime, String b64) {
            pendingSave = Base64.decode(b64, Base64.DEFAULT);
            runOnUiThread(new Runnable() { @Override public void run() {
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                i.putExtra(Intent.EXTRA_TITLE, name);
                try { startActivityForResult(i, REQ_SAVE); } catch (Exception e) { pendingSave = null; }
            }});
        }

        @JavascriptInterface public void shareFile(String name, final String mime, String b64, final String text) {
            try {
                String safe = name.replaceAll("[\\\\/:*?\"<>|]", "_");
                File f = new File(SharedFiles.dir(MainActivity.this), safe);
                FileOutputStream fo = new FileOutputStream(f);
                fo.write(Base64.decode(b64, Base64.DEFAULT));
                fo.close();
                final Uri u = Uri.parse("content://" + SharedFiles.AUTH + "/" + Uri.encode(safe));
                runOnUiThread(new Runnable() { @Override public void run() {
                    Intent i = new Intent(Intent.ACTION_SEND);
                    i.setType(mime);
                    i.putExtra(Intent.EXTRA_STREAM, u);
                    if (text != null && !text.isEmpty()) i.putExtra(Intent.EXTRA_TEXT, text);
                    i.setClipData(ClipData.newRawUri("", u));
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(Intent.createChooser(i, "مشاركة"));
                }});
            } catch (Exception e) { }
        }

        @JavascriptInterface public void shareText(final String text) {
            runOnUiThread(new Runnable() { @Override public void run() {
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType("text/plain");
                i.putExtra(Intent.EXTRA_TEXT, text);
                startActivity(Intent.createChooser(i, "مشاركة"));
            }});
        }

        @JavascriptInterface public void copy(final String text) {
            runOnUiThread(new Runnable() { @Override public void run() {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                cm.setPrimaryClip(ClipData.newPlainText("text", text));
            }});
        }

        @JavascriptInterface public void keepAwake(final boolean on) {
            runOnUiThread(new Runnable() { @Override public void run() {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }});
        }

        @JavascriptInterface public boolean ttsHasArabic() { return ttsArabic; }

        @JavascriptInterface public void ttsSpeak(String id, String text, float rate, String lang) {
            if (!ttsReady) { js("window.__nativeTts&&__nativeTts('error','" + id + "')"); return; }
            tts.setSpeechRate(rate);
            Bundle p = new Bundle();
            tts.speak(text, TextToSpeech.QUEUE_ADD, p, id);
        }

        @JavascriptInterface public void ttsStop() { if (tts != null) tts.stop(); }

        @JavascriptInterface public String takeIncoming() {
            JSONArray a = new JSONArray();
            for (JSONObject o : incomingQueue) a.put(o);
            incomingQueue.clear();
            return a.toString();
        }
    }
}
