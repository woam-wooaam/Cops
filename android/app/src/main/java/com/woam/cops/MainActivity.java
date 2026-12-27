package com.woam.cops;

import android.os.Bundle;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.webkit.WebView;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.ServerPath;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LanPlugin.class);
        registerPlugin(UpdaterPlugin.class);
        // jeu téléchargé s'il y en a un plus récent, sinon celui de l'appli (même adresse interne : les sauvegardes suivent)
        WebBundle bundle = WebBundle.get(this);
        bundle.select();
        if (bundle.dir() != null) bridgeBuilder.setServerPath(new ServerPath(ServerPath.PathType.BASE_PATH, bundle.dir().getPath()));
        super.onCreate(savedInstanceState);
        if (BuildConfig.TEST_BUILD) WebView.setWebContentsDebuggingEnabled(true);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        hideSystemBars();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    /*
     * Manette : chaque bouton est lu par le jeu via l'API Gamepad de la WebView.
     * Sans ça, Android applique ses touches de secours aux boutons « non traités »
     * (B -> Retour, Start/Menu -> Accueil...) et le jeu se fermait (retour à l'accueil de la Shield).
     * On envoie donc l'événement directement à la WebView et on le marque traité.
     */
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int src = e.getSource();
        boolean fromPad = (src & InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD
            || (src & InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK;
        int k = e.getKeyCode();
        if (fromPad && (KeyEvent.isGamepadButton(k) || k == KeyEvent.KEYCODE_BACK) && getBridge() != null) {
            getBridge().getWebView().dispatchKeyEvent(e);
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    private void hideSystemBars() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.hide(WindowInsetsCompat.Type.systemBars());
        controller.setSystemBarsBehavior(
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }
}
