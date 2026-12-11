package net.present.app;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Base64;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.webkit.WebViewAssetLoader;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Coque Android de Present.
 *
 * L'app web est embarquée dans les assets et chargée depuis une origine https locale.
 * Le « serveur » (base db.json, coach IA, voix, planificateur) tourne DANS l'app :
 *  - la logique est dans js/engine.js (chargé par la page) ;
 *  - ce fichier fournit ce que la page ne peut pas faire seule : requêtes HTTP sans CORS,
 *    synthèse vocale de l'appareil, fichiers audio servis localement, notifications.
 */
public class MainActivity extends Activity {

    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/index.html";
    private static final int REQ_PICK = 1001;
    private static final int REQ_SAVE = 1002;
    private static final int REQ_NOTIF = 1003;
    private static final String CHANNEL = "coach";

    private WebView web;
    private WebViewAssetLoader loader;
    private ValueCallback<Uri[]> pickCallback;

    /** export en cours : les morceaux arrivent avant le choix du fichier. */
    private final ByteArrayOutputStream saveBytes = new ByteArrayOutputStream();
    private String saveName = "present.txt";
    private String saveMime = "application/octet-stream";
    private Uri saveUri;

    private TextToSpeech tts;
    private int ttsStatus = -2;                                  // -2 = pas encore initialisé
    private final CountDownLatch ttsReady = new CountDownLatch(1);
    private final Map<String, CountDownLatch> ttsWaits = new LinkedHashMap<>();
    private final Map<String, File> ttsFiles = new LinkedHashMap<>();
    private final AtomicInteger seq = new AtomicInteger();

    private final Handler ui = new Handler(Looper.getMainLooper());

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);

        File ttsDir = new File(getCacheDir(), "tts");
        File netDir = new File(getCacheDir(), "net");
        //noinspection ResultOfMethodCallIgnored
        ttsDir.mkdirs();
        //noinspection ResultOfMethodCallIgnored
        netDir.mkdirs();

        loader = new WebViewAssetLoader.Builder()
                .setDomain(HOST)
                .addPathHandler("/", new WebViewAssetLoader.AssetsPathHandler(this))
                .addPathHandler("/native/", new LocalFilesHandler(ttsDir, netDir))
                .build();

        web = new WebView(this);
        web.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.setBackgroundColor(0xFFF2F2F4);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setTextZoom(100);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) s.setSafeBrowsingEnabled(false);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                return loader.shouldInterceptRequest(req.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (u == null) return false;
                if (HOST.equals(u.getHost())) return false;      // navigation interne (routes #/…)
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u)); // lien externe → navigateur
                } catch (ActivityNotFoundException ignored) {
                }
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (pickCallback != null) pickCallback.onReceiveValue(null);
                pickCallback = cb;
                try {
                    startActivityForResult(params.createIntent(), REQ_PICK);
                    return true;
                } catch (ActivityNotFoundException e) {
                    pickCallback = null;
                    return false;
                }
            }
        });

        web.addJavascriptInterface(new Bridge(), "PresentNative");
        setContentView(web);

        createChannel();
        askNotifications();
        initTts();

        if (Build.VERSION.SDK_INT >= 33) {
            try {
                getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                        android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
            } catch (Throwable ignored) {
            }
        }

        if (state != null) {
            web.restoreState(state);
        }
        if (web.getUrl() == null) {
            web.loadUrl(START_URL);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (tts != null) {
            tts.stop();
            tts.shutdown();
            tts = null;
        }
        if (web != null) {
            web.removeJavascriptInterface("PresentNative");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    /** Bouton retour : une feuille ouverte se ferme, sinon on recule dans l'historique. */
    @SuppressWarnings("deprecation")
    private void handleBack() {
        if (web == null) {
            finish();
            return;
        }
        web.evaluateJavascript(
                "(function(){try{return !!(window.PresentBack&&window.PresentBack());}catch(e){return false;}})()",
                value -> {
                    if (value != null && value.contains("true")) return;
                    if (web != null && web.canGoBack()) web.goBack();
                    else finish();
                });
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (Build.VERSION.SDK_INT >= 33) {
            super.onBackPressed();
            return;
        }
        handleBack();
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        if (req == REQ_PICK) {
            if (pickCallback == null) return;
            Uri[] out = null;
            if (res == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int n = data.getClipData().getItemCount();
                    out = new Uri[n];
                    for (int i = 0; i < n; i++) out[i] = data.getClipData().getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    out = new Uri[]{data.getData()};
                }
            }
            pickCallback.onReceiveValue(out);
            pickCallback = null;
            return;
        }
        if (req == REQ_SAVE) {
            if (res == RESULT_OK && data != null) saveUri = data.getData();
            flushSave();
            return;
        }
        super.onActivityResult(req, res, data);
    }

    private void toast(final String msg) {
        runOnUiThread(() -> Toast.makeText(MainActivity.this, msg, Toast.LENGTH_SHORT).show());
    }

    /* ------------------------------------------------------------------ export de fichiers */

    private void flushSave() {
        if (saveUri == null) return;
        final byte[] bytes = saveBytes.toByteArray();
        saveBytes.reset();
        try (OutputStream os = getContentResolver().openOutputStream(saveUri)) {
            if (os == null) throw new java.io.IOException("no stream");
            os.write(bytes);
            toast("Fichier enregistré");
        } catch (Exception e) {
            toast("Échec de l’enregistrement");
        } finally {
            saveUri = null;
        }
    }

    /* ------------------------------------------------------------------ synthèse vocale */

    private void initTts() {
        if (tts != null) return;
        tts = new TextToSpeech(this, status -> {
            ttsStatus = status;
            if (status == TextToSpeech.SUCCESS && tts != null) {
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override
                    public void onStart(String id) {
                    }

                    @Override
                    public void onDone(String id) {
                        CountDownLatch l = ttsWaits.get(id);
                        if (l != null) l.countDown();
                    }

                    @Override
                    public void onError(String id) {
                        CountDownLatch l = ttsWaits.get(id);
                        if (l != null) l.countDown();
                    }
                });
            }
            ttsReady.countDown();
        });
    }

    private JSONObject voicesJson() throws Exception {
        JSONArray arr = new JSONArray();
        if (tts == null) return new JSONObject().put("voices", arr);
        if (!ttsReady.await(6, TimeUnit.SECONDS)) return new JSONObject().put("voices", arr);
        java.util.Set<Voice> vs = null;
        try {
            vs = tts.getVoices();
        } catch (Throwable ignored) {
        }
        if (vs != null) {
            for (Voice v : vs) {
                if (v == null || v.getLocale() == null) continue;
                String code = v.getLocale().getLanguage();
                if (!"fr".equals(code) && !"en".equals(code)) continue;
                if (v.isNetworkConnectionRequired()) continue;      // voix hors ligne uniquement
                String name = v.getName();
                String label = name.contains("#") ? name.substring(0, name.indexOf('#')) : name;
                if (label.length() > 28) label = label.substring(0, 28);
                arr.put(new JSONObject()
                        .put("id", name)
                        .put("label", label)
                        .put("lang", code)
                        .put("gender", "U")
                        .put("multi", true)
                        .put("note", v.getLocale().getDisplayName(Locale.getDefault())));
            }
        }
        return new JSONObject().put("voices", arr);
    }

    /** Synthétise jusqu'à ~3500 caractères par requête puis recolle les WAV en un seul fichier. */
    private JSONObject synthesize(JSONObject p) throws Exception {
        String text = p.optString("text", "");
        String voiceName = p.optString("voice", "");
        int rate = p.optInt("rate", 0);
        if (text.trim().isEmpty()) return error("Texte vide");
        initTts();
        if (!ttsReady.await(8, TimeUnit.SECONDS) || tts == null) return error("Synthèse vocale indisponible");
        if (ttsStatus != TextToSpeech.SUCCESS) return error("Aucune voix installée sur ce téléphone (Réglages Android → Synthèse vocale)");
        Voice chosen = null;
        try {
            if (!voiceName.isEmpty() && tts.getVoices() != null) {
                for (Voice v : tts.getVoices()) if (voiceName.equals(v.getName())) { chosen = v; break; }
            }
        } catch (Throwable ignored) {
        }
        if (chosen != null) {
            try {
                tts.setVoice(chosen);
                tts.setLanguage(chosen.getLocale());
            } catch (Throwable ignored) {
            }
        } else {
            int st = tts.setLanguage(Locale.FRENCH);
            if (st == TextToSpeech.LANG_MISSING_DATA || st == TextToSpeech.LANG_NOT_SUPPORTED) {
                return error("Langue française absente de la voix de l’appareil");
            }
        }
        tts.setSpeechRate(Math.max(0.5f, Math.min(1.8f, 1f + rate / 100f)));

        List<String> parts = split(text, 3200);
        List<File> files = new ArrayList<>();
        File dir = new File(getCacheDir(), "tts");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        String base = "t" + System.currentTimeMillis() + "_" + seq.incrementAndGet();
        for (int i = 0; i < parts.size(); i++) {
            File f = new File(dir, base + "_" + i + ".wav");
            String utter = base + ":" + i;
            CountDownLatch latch = new CountDownLatch(1);
            ttsWaits.put(utter, latch);
            int r = tts.synthesizeToFile(parts.get(i), new Bundle(), f, utter);
            if (r != TextToSpeech.SUCCESS) {
                ttsWaits.remove(utter);
                return error("Synthèse refusée par le moteur vocal");
            }
            boolean done = latch.await(90, TimeUnit.SECONDS);
            ttsWaits.remove(utter);
            if (!done || !f.exists() || f.length() < 44) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
                return error("La voix de l’appareil n’a rien produit");
            }
            files.add(f);
        }
        File out = new File(dir, base + ".wav");
        if (files.size() == 1) {
            //noinspection ResultOfMethodCallIgnored
            files.get(0).renameTo(out);
            if (!out.exists()) copy(files.get(0), out);
        } else {
            mergeWav(files, out);
        }
        for (File f : files) if (f.exists() && !f.equals(out)) //noinspection ResultOfMethodCallIgnored
            f.delete();
        return new JSONObject()
                .put("file", out.getName())
                .put("url", "https://" + HOST + "/native/" + out.getName())
                .put("dur", wavSeconds(out));
    }

    private static List<String> split(String text, int max) {
        List<String> out = new ArrayList<>();
        String rest = text.trim();
        while (rest.length() > max) {
            int cut = rest.lastIndexOf(". ", max);
            if (cut < max / 2) cut = rest.lastIndexOf(' ', max);
            if (cut < max / 2) cut = max;
            out.add(rest.substring(0, cut + 1).trim());
            rest = rest.substring(cut + 1).trim();
        }
        if (!rest.isEmpty()) out.add(rest);
        return out;
    }

    private static void copy(File from, File to) throws Exception {
        try (InputStream in = new java.io.FileInputStream(from); OutputStream os = new FileOutputStream(to)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
        }
    }

    /** Colle des WAV PCM issus du même moteur : en-tête du premier, puis toutes les données. */
    private static void mergeWav(List<File> files, File out) throws Exception {
        byte[] first = readAll(files.get(0));
        int dataAt = dataOffset(first);
        long pcmTotal = 0;
        for (File f : files) {
            byte[] b = readAll(f);
            int off = dataOffset(b);
            pcmTotal += Math.max(0, b.length - off);
        }
        try (FileOutputStream os = new FileOutputStream(out)) {
            byte[] head = new byte[dataAt];
            System.arraycopy(first, 0, head, 0, dataAt);
            patchInt(head, 4, (int) (dataAt + pcmTotal - 8));      // taille RIFF
            patchInt(head, dataAt - 4, (int) pcmTotal);           // taille du bloc data
            os.write(head);
            for (File f : files) {
                byte[] b = readAll(f);
                int off = dataOffset(b);
                os.write(b, off, Math.max(0, b.length - off));
            }
        }
    }

    private static byte[] readAll(File f) throws Exception {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        try (InputStream in = new java.io.FileInputStream(f)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        }
        return bos.toByteArray();
    }

    private static void patchInt(byte[] b, int at, int v) {
        if (at < 0 || at + 4 > b.length) return;
        b[at] = (byte) (v & 0xff);
        b[at + 1] = (byte) ((v >> 8) & 0xff);
        b[at + 2] = (byte) ((v >> 16) & 0xff);
        b[at + 3] = (byte) ((v >> 24) & 0xff);
    }

    private static int dataOffset(byte[] b) {
        if (b.length < 44) return 0;
        int i = 12;
        while (i + 8 <= b.length) {
            String id = new String(b, i, 4, StandardCharsets.US_ASCII);
            int size = (b[i + 4] & 0xff) | ((b[i + 5] & 0xff) << 8) | ((b[i + 6] & 0xff) << 16) | ((b[i + 7] & 0xff) << 24);
            if ("data".equals(id)) return i + 8;
            i += 8 + size + (size & 1);
        }
        return 44;
    }

    private static double wavSeconds(File f) {
        try (RandomAccessFile raf = new RandomAccessFile(f, "r")) {
            byte[] head = new byte[(int) Math.min(8192, raf.length())];
            raf.readFully(head);
            byte[] all = readAll(f);
            int off = dataOffset(all);
            int i = 12, rate = 0, channels = 1, bits = 16;
            while (i + 8 <= all.length) {
                String id = new String(all, i, 4, StandardCharsets.US_ASCII);
                int size = (all[i + 4] & 0xff) | ((all[i + 5] & 0xff) << 8) | ((all[i + 6] & 0xff) << 16) | ((all[i + 7] & 0xff) << 24);
                if ("fmt ".equals(id) && i + 8 + 16 <= all.length) {
                    channels = (all[i + 10] & 0xff) | ((all[i + 11] & 0xff) << 8);
                    rate = (all[i + 12] & 0xff) | ((all[i + 13] & 0xff) << 8) | ((all[i + 14] & 0xff) << 16) | ((all[i + 15] & 0xff) << 24);
                    bits = (all[i + 22] & 0xff) | ((all[i + 23] & 0xff) << 8);
                    break;
                }
                i += 8 + size + (size & 1);
            }
            int bytesPerSec = rate * Math.max(1, channels) * Math.max(8, bits) / 8;
            if (bytesPerSec <= 0) return 0;
            return Math.round((all.length - off) * 10.0 / bytesPerSec) / 10.0;
        } catch (Exception e) {
            return 0;
        }
    }

    /* ------------------------------------------------------------------ notifications */

    private void createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Coach", NotificationManager.IMPORTANCE_DEFAULT);
        ch.setDescription("Messages du coach");
        nm.createNotificationChannel(ch);
    }

    private void askNotifications() {
        if (Build.VERSION.SDK_INT < 33) return;
        if (checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED) return;
        requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, REQ_NOTIF);
    }

    @SuppressWarnings("deprecation")
    private void showNotification(String title, String body) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm == null) return;
            Intent i = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent pi = PendingIntent.getActivity(this, 0, i,
                    PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0));
            Notification.Builder b;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) b = new Notification.Builder(this, CHANNEL);
            else b = new Notification.Builder(this).setPriority(Notification.PRIORITY_DEFAULT);
            b.setSmallIcon(android.R.drawable.ic_dialog_info)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setStyle(new Notification.BigTextStyle().bigText(body))
                    .setAutoCancel(true)
                    .setContentIntent(pi);
            nm.notify((int) (System.currentTimeMillis() % 100000), b.build());
        } catch (Throwable ignored) {
        }
    }

    /* ------------------------------------------------------------------ réseau */

    private JSONObject http(JSONObject p) throws Exception {
        String url = p.optString("url", "");
        if (!url.matches("https?://.*")) return error("URL invalide");
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(20000);
        c.setReadTimeout(Math.max(15000, p.optInt("timeout", 60000)));
        c.setRequestMethod(p.optString("method", "POST"));
        c.setRequestProperty("Accept", "application/json");
        JSONObject h = p.optJSONObject("headers");
        if (h != null) {
            for (java.util.Iterator<String> it = h.keys(); it.hasNext(); ) {
                String k = it.next();
                c.setRequestProperty(k, h.optString(k));
            }
        }
        String body = p.optString("body", "");
        if (!body.isEmpty()) {
            c.setDoOutput(true);
            try (OutputStream os = c.getOutputStream()) {
                os.write(body.getBytes(StandardCharsets.UTF_8));
            }
        }
        int code = c.getResponseCode();
        InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
        String text = in == null ? "" : new String(readAll(in), StandardCharsets.UTF_8);
        c.disconnect();
        return new JSONObject().put("status", code).put("body", text.length() > 2000000 ? text.substring(0, 2000000) : text);
    }

    private byte[] readAll(InputStream in) throws Exception {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
        in.close();
        return bos.toByteArray();
    }

    /** Télécharge un fichier audio (TTS OpenAI / ElevenLabs) dans le cache, sans passer par le CORS. */
    private JSONObject netfile(JSONObject p) throws Exception {
        String url = p.optString("url", "");
        if (!url.matches("https?://.*")) return error("URL invalide");
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(20000);
        c.setReadTimeout(150000);
        c.setRequestMethod(p.optString("method", "POST"));
        JSONObject h = p.optJSONObject("headers");
        if (h != null) for (java.util.Iterator<String> it = h.keys(); it.hasNext(); ) {
            String k = it.next();
            c.setRequestProperty(k, h.optString(k));
        }
        String body = p.optString("body", "");
        if (!body.isEmpty()) {
            c.setDoOutput(true);
            try (OutputStream os = c.getOutputStream()) {
                os.write(body.getBytes(StandardCharsets.UTF_8));
            }
        }
        int code = c.getResponseCode();
        if (code < 200 || code >= 300) {
            InputStream e = c.getErrorStream();
            String txt = e == null ? "" : new String(readAll(e), StandardCharsets.UTF_8);
            c.disconnect();
            return error("Erreur du fournisseur (" + code + ") " + txt.substring(0, Math.min(160, txt.length())));
        }
        byte[] data = readAll(c.getInputStream());
        c.disconnect();
        if (data.length < 200) return error("Audio vide");
        File dir = new File(getCacheDir(), "net");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        File out = new File(dir, "a" + System.currentTimeMillis() + "_" + seq.incrementAndGet() + ".mp3");
        try (FileOutputStream os = new FileOutputStream(out)) {
            os.write(data);
        }
        return new JSONObject()
                .put("file", out.getName())
                .put("url", "https://" + HOST + "/native/" + out.getName())
                .put("dur", 0);
    }

    /** Télécharge plusieurs mp3 (voix Google, 200 caractères par requête) et les recolle en un seul fichier. */
    private JSONObject mp3join(JSONObject p) throws Exception {
        JSONArray urls = p.optJSONArray("urls");
        if (urls == null || urls.length() == 0) return error("Liste d’URL vide");
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        int n = Math.min(urls.length(), 80);
        for (int i = 0; i < n; i++) {
            String url = urls.optString(i, "");
            if (!url.matches("https?://.*")) return error("URL invalide");
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setConnectTimeout(15000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36");
            int code = c.getResponseCode();
            if (code < 200 || code >= 300) {
                c.disconnect();
                return error("Voix en ligne : erreur " + code);
            }
            all.write(readAll(c.getInputStream()));
            c.disconnect();
        }
        byte[] data = all.toByteArray();
        if (data.length < 500) return error("Audio vide");
        File dir = new File(getCacheDir(), "tts");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        String base = "g" + System.currentTimeMillis() + "_" + seq.incrementAndGet();
        File out = new File(dir, base + ".mp3");
        try (FileOutputStream os = new FileOutputStream(out)) {
            os.write(data);
        }
        return new JSONObject()
                .put("file", out.getName())
                .put("url", "https://" + HOST + "/native/" + out.getName())
                .put("dur", 0);
    }

    private static JSONObject error(String msg) throws Exception {
        return new JSONObject().put("error", msg == null ? "erreur" : msg);
    }

    /* ------------------------------------------------------------------ fichiers locaux (audio) */

    /** Sert les fichiers audio générés par l'app (/native/<fichier>). Aucun accès hors du cache. */
    private static class LocalFilesHandler implements WebViewAssetLoader.PathHandler {
        private final File[] dirs;

        LocalFilesHandler(File... dirs) {
            this.dirs = dirs;
        }

        @Override
        public WebResourceResponse handle(String path) {
            String name = path == null ? "" : path;
            if (name.startsWith("/native/")) name = name.substring(8);
            while (name.startsWith("/")) name = name.substring(1);
            if (name.isEmpty() || name.contains("..") || name.contains("/")) return null;
            for (File dir : dirs) {
                File f = new File(dir, name);
                if (!f.isFile()) continue;
                String mime = name.endsWith(".mp3") ? "audio/mpeg" : name.endsWith(".wav") ? "audio/wav" : "application/octet-stream";
                try {
                    return new WebResourceResponse(mime, null, 200, "OK",
                            java.util.Collections.singletonMap("Cache-Control", "no-store"),
                            new java.io.FileInputStream(f));
                } catch (Exception e) {
                    return null;
                }
            }
            return null;
        }
    }

    /* ------------------------------------------------------------------ pont JS ↔ natif */

    private void reply(final String id, final JSONObject res) {
        final String js = "window.__presentBridge(" + JSONObject.quote(id) + "," + JSONObject.quote(res.toString()) + ");";
        ui.post(() -> {
            if (web != null) web.evaluateJavascript(js, null);
        });
    }

    private class Bridge {

        /** Appel générique de la page : la réponse revient dans window.__presentBridge(id, json). */
        @JavascriptInterface
        public void request(final String id, final String kind, final String payload) {
            final JSONObject p;
            try {
                p = new JSONObject(payload == null || payload.isEmpty() ? "{}" : payload);
            } catch (Exception e) {
                reply(id, new JSONObject());
                return;
            }
            new Thread(() -> {
                JSONObject res;
                try {
                    switch (kind == null ? "" : kind) {
                        case "voices":
                            res = voicesJson();
                            break;
                        case "http":
                            res = http(p);
                            break;
                        case "netfile":
                            res = netfile(p);
                            break;
                        case "mp3join":
                            res = mp3join(p);
                            break;
                        case "tts":
                            res = synthesize(p);
                            break;
                        case "notify":
                            final String t = p.optString("title", "Coach");
                            final String b = p.optString("body", "");
                            ui.post(() -> showNotification(t, b));
                            res = new JSONObject().put("ok", true);
                            break;
                        default:
                            res = error("type inconnu");
                    }
                } catch (Throwable t) {
                    try {
                        res = error(t.toString());
                    } catch (Exception e) {
                        res = new JSONObject();
                    }
                }
                reply(id, res);
            }, "present-bridge").start();
        }

        /** Export de fichier en morceaux (les gros exports ne traversent pas le pont d'un coup). */
        @JavascriptInterface
        public void saveFileBegin(String name, String mime) {
            saveBytes.reset();
            saveUri = null;
            saveName = (name == null || name.isEmpty()) ? "present.txt" : name;
            saveMime = (mime == null || mime.isEmpty()) ? "application/octet-stream" : mime;
        }

        @JavascriptInterface
        public void saveFileChunk(String base64) {
            if (base64 == null || base64.isEmpty()) return;
            try {
                saveBytes.write(Base64.decode(base64, Base64.DEFAULT));
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public void saveFileEnd() {
            runOnUiThread(() -> {
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(saveMime)
                        .putExtra(Intent.EXTRA_TITLE, saveName);
                try {
                    startActivityForResult(i, REQ_SAVE);
                } catch (ActivityNotFoundException e) {
                    saveBytes.reset();
                    toast("Aucune application pour enregistrer ce fichier");
                }
            });
        }
    }
}
