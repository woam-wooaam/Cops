package com.woam.cops;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.webkit.JavascriptInterface;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Mises à jour depuis les releases GitHub (tag build-N, N = versionCode).
 * - fetchWeb() + apply() : prend seulement le jeu dans l'APK signé, sans rien installer (voir WebBundle) ;
 * - download() + install() : installation classique, quand la partie Android a changé (fichier NATIVE).
 * L'adresse de l'APK n'est jamais fournie par la page : elle vient de la release, et la signature est toujours vérifiée.
 * Surveille aussi le démarrage du jeu téléchargé (retour au jeu d'origine) et garde une copie des réglages.
 */
@CapacitorPlugin(name = "Updater")
public class UpdaterPlugin extends Plugin {
    private static final Pattern TAG = Pattern.compile("^build-(\\d+)$");
    private static final long GAP = BuildConfig.TEST_BUILD ? 0 : 60000;   // GitHub limite à 60 demandes par heure et par adresse
    private static final int BOOT_SECONDS = 25;
    private static final int MAX_STORE = 4000000;

    // dernière réponse de GitHub, gardée tant que l'appli tourne
    private static String apkUrl;
    private static long apkSize, checkedAt;
    private static int apkCode;
    private static boolean busy;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private WebBundle web;
    private volatile boolean booted;
    private boolean visible, left, dead;
    private int watch;

    // ------------------------------------------------------------ démarrage et retour arrière

    @Override
    public void load() {
        web = WebBundle.get(getContext());
        // appelé avant le chargement de la page : l'objet existe donc dès le premier script
        getBridge().getWebView().addJavascriptInterface(new Shell(), "CopsShell");
        if (web.downloaded()) watchBoot(++watch, 0);
    }

    /** Le jeu téléchargé doit afficher son menu en moins de 25 s (appli à l'écran), sinon retour au jeu d'origine. */
    private void watchBoot(final int id, final int seconds) {
        ui.postDelayed(() -> {
            if (dead || booted || id != watch || !web.downloaded()) return;
            int s = seconds + (visible ? 1 : 0);
            if (s < BOOT_SECONDS) watchBoot(id, s);
            else goBack();
        }, 1000);
    }

    private void goBack() {
        if (dead || booted || !web.downloaded()) return;
        web.fail();
        loadGame();
    }

    /** Recharge la page avec la bonne version du jeu. */
    private void loadGame() {
        web.select();
        booted = false;
        left = false;
        watch++;
        getBridge().getWebView().clearCache(true);
        File d = web.dir();
        if (d != null) {
            getBridge().setServerBasePath(d.getPath());
            watchBoot(watch, 0);
        } else {
            getBridge().setServerAssetPath("public");
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        visible = true;
        if (left && !booted) web.leave(1);
        left = false;
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        visible = false;
        if (!booted && !left) { left = true; web.leave(-1); }
    }

    @Override
    protected void handleOnDestroy() {
        dead = true;
        super.handleOnDestroy();
    }

    /** Fonctions immédiates offertes à la page (sauvegarde.js), disponibles avant tout le reste. */
    private class Shell {
        /** Le menu s'est affiché sans erreur : cette version est bonne. */
        @JavascriptInterface
        public void bootOk() {
            booted = true;
            web.ok();
        }

        /** Erreur pendant le démarrage : inutile d'attendre les 25 s. */
        @JavascriptInterface
        public void bootFail() {
            ui.post(UpdaterPlugin.this::goBack);
        }

        /** Copie de secours des réglages dans le stockage privé de l'appli. */
        @JavascriptInterface
        public void saveStore(String json) {
            if (json == null || json.length() > MAX_STORE) return;
            synchronized (this) {
                File t = new File(getContext().getFilesDir(), "reglages.tmp");
                try (FileOutputStream o = new FileOutputStream(t)) {
                    o.write(json.getBytes(StandardCharsets.UTF_8));
                    o.getFD().sync();
                } catch (Exception e) {
                    return;
                }
                t.renameTo(new File(getContext().getFilesDir(), "reglages.json"));
            }
        }

        @JavascriptInterface
        public String loadStore() {
            try (InputStream in = new FileInputStream(new File(getContext().getFilesDir(), "reglages.json"))) {
                return WebBundle.text(in);
            } catch (Exception e) {
                return "";
            }
        }
    }

    // ------------------------------------------------------------ vérification

    @PluginMethod
    public void getInfo(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("versionCode", web.code());
        ret.put("versionName", web.version());
        ret.put("apkCode", BuildConfig.VERSION_CODE);
        ret.put("downloaded", web.downloaded());
        call.resolve(ret);
    }

    /** Dernière version publiée. Au plus une demande par minute à GitHub, sinon la réponse gardée. */
    @PluginMethod
    public void check(final PluginCall call) {
        new Thread(() -> {
            try {
                synchronized (UpdaterPlugin.class) {
                    long now = System.currentTimeMillis();
                    if (checkedAt == 0 || now - checkedAt >= GAP || now < checkedAt) {
                        checkedAt = now;
                        askGitHub();
                    }
                    if (apkCode == 0) throw new IOException("GitHub ne répond pas");
                    boolean newer = apkUrl != null && apkCode > web.code();
                    JSObject ret = new JSObject();
                    ret.put("latest", apkCode);
                    ret.put("size", apkSize);
                    ret.put("available", newer);
                    ret.put("ready", newer && web.ready() >= apkCode);
                    ret.put("quick", newer && !web.needsApk(apkCode));   // à confirmer en ouvrant l'APK
                    ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
                    ret.put("metered", cm != null && cm.isActiveNetworkMetered());
                    call.resolve(ret);
                }
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        }, "cops-maj-check").start();
    }

    private static void askGitHub() throws Exception {
        HttpURLConnection c = open(BuildConfig.UPDATE_API, "application/vnd.github+json");
        try {
            JSONObject rel;
            try (InputStream in = c.getInputStream()) { rel = new JSONObject(WebBundle.text(in)); }
            Matcher m = TAG.matcher(rel.optString("tag_name", ""));
            if (!m.find()) throw new IOException("version illisible");
            String url = null;
            long size = 0;
            JSONArray assets = rel.optJSONArray("assets");
            for (int i = 0; assets != null && i < assets.length() && url == null; i++) {
                JSONObject a = assets.getJSONObject(i);
                if (a.optString("name", "").toLowerCase().endsWith(".apk")) {
                    url = a.optString("browser_download_url", null);
                    size = a.optLong("size", 0);
                }
            }
            apkCode = Integer.parseInt(m.group(1));
            apkUrl = url;
            apkSize = size;
        } finally {
            c.disconnect();
        }
    }

    /** Ouvre une adresse en suivant les redirections, https seulement. */
    private static HttpURLConnection open(String url, String accept) throws IOException {
        for (int i = 0; i < 6; i++) {
            if (!url.startsWith("https://") && !BuildConfig.TEST_BUILD) throw new IOException("adresse refusée");
            HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(30000);
            c.setRequestProperty("Accept", accept);
            c.setRequestProperty("User-Agent", "Cops/" + BuildConfig.VERSION_NAME);
            int code = c.getResponseCode();
            if (code == 200) return c;
            String loc = c.getHeaderField("Location");
            c.disconnect();
            if (code < 300 || code >= 400 || loc == null) throw new IOException("HTTP " + code);
            url = loc;
        }
        throw new IOException("trop de redirections");
    }

    // ------------------------------------------------------------ jeu seul, sans installation

    /** Télécharge et range le jeu ; state = « ready », ou « full » s'il faut une installation classique. */
    @PluginMethod
    public void fetchWeb(final PluginCall call) {
        work(call, "jeu.apk", f -> {
            boolean ok = web.install(f);
            f.delete();
            JSObject ret = new JSObject();
            ret.put("state", ok ? "ready" : "full");
            return ret;
        });
    }

    /** Passe tout de suite au jeu téléchargé (la page est rechargée). */
    @PluginMethod
    public void apply(PluginCall call) {
        if (web.ready() == 0) {
            call.reject("Aucune version prête");
            return;
        }
        call.resolve();
        ui.post(this::loadGame);
    }

    // ------------------------------------------------------------ installation classique

    @PluginMethod
    public void download(final PluginCall call) {
        work(call, "cops-update.apk", f -> {
            JSObject ret = new JSObject();
            ret.put("size", f.length());
            return ret;
        });
    }

    @PluginMethod
    public void install(PluginCall call) {
        Context ctx = getContext();
        File file = new File(updatesDir(), "cops-update.apk");
        if (!file.exists()) {
            call.reject("Aucune mise à jour téléchargée");
            return;
        }
        JSObject ret = new JSObject();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.getPackageManager().canRequestPackageInstalls()) {
            Intent settings = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.getPackageName()));
            settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(settings);
            ret.put("status", "permission");
            call.resolve(ret);
            return;
        }
        Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", file);
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        ctx.startActivity(intent);
        ret.put("status", "started");
        call.resolve(ret);
    }

    // ------------------------------------------------------------ téléchargement et signature

    private interface Then {
        JSObject run(File apk) throws Exception;
    }

    private File updatesDir() {
        File dir = new File(getContext().getCacheDir(), "updates");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    /** Télécharge l'APK de la release, le vérifie, puis passe la main. Un fichier refusé est effacé. */
    private void work(final PluginCall call, final String name, final Then then) {
        final String url;
        final int code;
        synchronized (UpdaterPlugin.class) {
            url = apkUrl;
            code = apkCode;
            if (busy || url == null) {
                call.reject(busy ? "Téléchargement déjà en cours" : "Vérifie d'abord les mises à jour");
                return;
            }
            busy = true;
        }
        new Thread(() -> {
            File tmp = new File(updatesDir(), name + ".part"), dest = new File(updatesDir(), name);
            try {
                dest.delete();
                download(url, tmp);
                verify(tmp, code);
                if (!tmp.renameTo(dest)) throw new IOException("écriture du fichier impossible");
                call.resolve(then.run(dest));
            } catch (Exception e) {
                tmp.delete();
                dest.delete();
                call.reject("Mise à jour refusée : " + e.getMessage());
            } finally {
                synchronized (UpdaterPlugin.class) { busy = false; }
            }
        }, "cops-maj-dl").start();
    }

    private void download(String url, File dest) throws IOException {
        HttpURLConnection c = open(url, "application/octet-stream");
        try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(dest)) {
            long total = c.getContentLengthLong(), done = 0;
            byte[] buf = new byte[64 * 1024];
            int n, last = -1;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                done += n;
                int pct = total > 0 ? (int) (done * 100 / total) : -1;
                if (pct != last) {
                    last = pct;
                    JSObject ev = new JSObject();
                    ev.put("percent", pct);
                    notifyListeners("progress", ev);
                }
            }
            if (total > 0 && done != total) throw new IOException("téléchargement incomplet");
        } finally {
            c.disconnect();
        }
    }

    /**
     * L'APK doit être cette appli, la version annoncée, et signé avec la même clé que l'appli installée.
     * À ne jamais sauter : pour une installation Android le vérifie, mais pour le jeu seul c'est à nous.
     * getPackageArchiveInfo contrôle le contenu avant de donner les certificats, et renvoie null si le fichier a été modifié.
     */
    @SuppressWarnings("deprecation")
    private void verify(File apk, int code) throws Exception {
        PackageManager pm = getContext().getPackageManager();
        String me = getContext().getPackageName();
        // Android 9 ne lit les certificats d'un fichier que si GET_SIGNATURES est aussi demandé
        int flags = PackageManager.GET_SIGNATURES | (Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : 0);
        PackageInfo p = pm.getPackageArchiveInfo(apk.getPath(), flags);
        if (p == null) throw new IOException("fichier abîmé ou modifié");
        if (!me.equals(p.packageName)) throw new IOException("ce n'est pas Cops");
        Set<Signature> a = signers(p), b = signers(pm.getPackageInfo(me, flags));
        if (a.isEmpty() || !a.equals(b)) throw new IOException("signature différente");
        long vc = Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode;
        if (vc != code || vc <= BuildConfig.VERSION_CODE) throw new IOException("numéro de version inattendu");
    }

    @SuppressWarnings("deprecation")
    private static Set<Signature> signers(PackageInfo p) {
        Signature[] l = Build.VERSION.SDK_INT >= 28 && p.signingInfo != null ? p.signingInfo.getApkContentsSigners() : p.signatures;
        return l == null ? Collections.<Signature>emptySet() : new HashSet<>(Arrays.asList(l));
    }
}
