package com.woam.cops;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Enumeration;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Le jeu (dossier www) mis à jour sans réinstaller l'appli.
 *
 * L'appli contient toujours son jeu d'origine. Une version plus récente peut être rangée dans le stockage privé,
 * dossier « www-N » (N = numéro de build). Elle vient de l'APK officiel, dont UpdaterPlugin a vérifié la signature.
 *
 * Garde-fous : dossier préparé à part puis renommé d'un coup ; version refusée si elle demande une partie Android plus
 * récente (fichier NATIVE) ; si le jeu ne démarre pas, retour au jeu d'origine et cette version n'est plus essayée.
 */
public class WebBundle {

    /** Petites valeurs gardées d'un lancement à l'autre (SharedPreferences dans l'appli). */
    public interface Prefs {
        int get(String key);
        void set(String key, int value);
    }

    private static final String ROOT = "assets/public/";   // dossier où Capacitor range www/
    private static final long MAX_BYTES = 80L * 1024 * 1024;
    private static final int MAX_FILES = 3000;
    static final int MAX_TRIES = 2;

    private final File base;
    private final Prefs prefs;
    private final int apkCode, nativeLevel;
    private final String apkVersion;
    private volatile File dir;        // null : jeu d'origine
    private volatile int code;
    private volatile String version;

    private static WebBundle one;

    /** Un seul exemplaire pour toute l'appli : l'écran peut être recréé pendant un téléchargement. */
    public static synchronized WebBundle get(Context c) {
        if (one == null) {
            final SharedPreferences sp = c.getApplicationContext().getSharedPreferences("maj", Context.MODE_PRIVATE);
            one = new WebBundle(c.getNoBackupFilesDir(), new Prefs() {
                @Override public int get(String k) { return sp.getInt(k, 0); }
                @Override public void set(String k, int v) { sp.edit().putInt(k, v).commit(); }
            }, BuildConfig.VERSION_CODE, BuildConfig.VERSION_NAME, BuildConfig.NATIVE_LEVEL);
        }
        return one;
    }

    WebBundle(File base, Prefs prefs, int apkCode, String apkVersion, int nativeLevel) {
        this.base = base;
        this.prefs = prefs;
        this.apkCode = apkCode;
        this.apkVersion = apkVersion;
        this.nativeLevel = nativeLevel;
        this.code = apkCode;
        this.version = apkVersion;
    }

    /** Choisit le jeu à charger. À appeler une fois au démarrage, ou pour passer à la version prête. */
    public synchronized void select() {
        dir = null;
        code = apkCode;
        version = apkVersion;
        int want = prefs.get("web");
        if (want > apkCode && prefs.get("bad") != want) {
            if (prefs.get("tries") >= MAX_TRIES) {
                markBad(want);
            } else {
                File d = new File(base, "www-" + want);
                try {
                    JSONObject o = info(d);
                    if (o.getInt("code") == want && o.getInt("native") <= nativeLevel && new File(d, "index.html").isFile()) {
                        dir = d;
                        code = want;
                        version = o.getString("version");
                        prefs.set("tries", prefs.get("tries") + 1);
                    }
                } catch (Exception ignored) { }
                if (dir == null) prefs.set("web", 0);   // dossier absent ou abîmé : il sera retéléchargé
            }
        }
        clean();
    }

    /** La page a démarré correctement. */
    public void ok() { if (dir != null) prefs.set("tries", 0); }

    /** Le joueur quitte avant la fin du démarrage (-1), puis revient (+1) : ce n'est pas un démarrage raté. */
    public void leave(int d) { if (dir != null) prefs.set("tries", Math.max(0, prefs.get("tries") + d)); }

    /** Le jeu téléchargé ne démarre pas : on n'y revient plus. */
    public synchronized void fail() { if (dir != null) markBad(code); }

    private void markBad(int c) {
        prefs.set("bad", c);
        prefs.set("web", 0);
        prefs.set("tries", 0);
    }

    public boolean downloaded() { return dir != null; }
    public int code() { return code; }
    public String version() { return version; }

    /** Version déjà prête, plus récente que celle en cours, ou 0. */
    public int ready() { int w = prefs.get("web"); return w > code ? w : 0; }

    /** Cette version ne peut pas passer par ici (partie Android trop ancienne, ou essai raté) : installation classique. */
    public boolean needsApk(int c) { return prefs.get("full") == c || prefs.get("bad") == c; }

    /** Dossier du jeu téléchargé en cours, ou null pour le jeu d'origine. */
    public File dir() { return dir; }

    /**
     * Range le jeu contenu dans un APK dont la signature a été vérifiée.
     * Renvoie false si cette version demande une installation classique.
     */
    public synchronized boolean install(File apk) throws Exception {
        try (ZipFile z = new ZipFile(apk)) {
            ZipEntry e = z.getEntry(ROOT + "bundle.json");
            if (e == null) throw new IOException("jeu introuvable dans la mise à jour");
            JSONObject o;
            try (InputStream in = z.getInputStream(e)) { o = new JSONObject(text(in)); }
            int c = o.getInt("code");
            if (c <= code) throw new IOException("version pas plus récente");
            if (o.getInt("native") > nativeLevel) { prefs.set("full", c); return false; }
            if (prefs.get("bad") == c) return false;
            File tmp = new File(base, "www-tmp"), dest = new File(base, "www-" + c);
            delete(tmp);
            delete(dest);
            String root = tmp.getCanonicalPath() + File.separator;
            long total = 0;
            int files = 0;
            byte[] buf = new byte[32768];
            for (Enumeration<? extends ZipEntry> en = z.entries(); en.hasMoreElements(); ) {
                ZipEntry f = en.nextElement();
                if (f.isDirectory() || !f.getName().startsWith(ROOT)) continue;
                File t = new File(tmp, f.getName().substring(ROOT.length()));
                if (!t.getCanonicalPath().startsWith(root)) throw new IOException("chemin interdit");
                if (++files > MAX_FILES) throw new IOException("trop de fichiers");
                File p = t.getParentFile();
                if (!p.isDirectory() && !p.mkdirs()) throw new IOException("dossier impossible à créer");
                try (InputStream in = z.getInputStream(f); FileOutputStream out = new FileOutputStream(t)) {
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        total += n;
                        if (total > MAX_BYTES) throw new IOException("mise à jour trop grosse");
                        out.write(buf, 0, n);
                    }
                    out.getFD().sync();
                }
            }
            if (!new File(tmp, "index.html").isFile()) throw new IOException("mise à jour incomplète");
            if (!tmp.renameTo(dest)) throw new IOException("enregistrement impossible");
            prefs.set("tries", 0);
            prefs.set("web", c);
            return true;
        } catch (Exception e) {
            delete(new File(base, "www-tmp"));
            throw e;
        }
    }

    // on ne garde que la version en cours et celle qui attend
    private void clean() {
        File[] l = base.listFiles();
        if (l == null) return;
        for (File f : l) {
            if (f.getName().startsWith("www-") && !f.equals(dir) && !f.getName().equals("www-" + ready())) delete(f);
        }
    }

    private static JSONObject info(File d) throws Exception {
        try (InputStream in = new FileInputStream(new File(d, "bundle.json"))) { return new JSONObject(text(in)); }
    }

    private static void delete(File f) {
        File[] l = f.listFiles();
        if (l != null) for (File x : l) delete(x);
        f.delete();
    }

    static String text(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        copy(in, b);
        return new String(b.toByteArray(), StandardCharsets.UTF_8);
    }

    static void copy(InputStream in, OutputStream out) throws IOException {
        byte[] buf = new byte[8192];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
    }
}
