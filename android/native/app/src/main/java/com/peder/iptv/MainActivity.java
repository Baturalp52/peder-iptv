package com.peder.iptv;

import android.graphics.Color;
import android.os.Bundle;
import android.util.SparseIntArray;
import android.view.KeyEvent;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import android.view.View;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

/**
 * Hosts the shared web app (../app, copied to www/) full screen.
 * Remote keys are passed to the page with the same key codes the LG TV uses, so the app's
 * navigation works unchanged: BACK = 461, P+/P− = 33/34, ▶⏸ = 179, ⏪⏩ = 412/417, colors = 403–406.
 * Arrow keys and OK reach the page by themselves.
 */
public class MainActivity extends BridgeActivity {

    private static final int JS_BACK = 461;
    private int keyboardPx = 0;
    private static final SparseIntArray KEYS = new SparseIntArray();

    static {
        KEYS.put(KeyEvent.KEYCODE_CHANNEL_UP, 33);
        KEYS.put(KeyEvent.KEYCODE_CHANNEL_DOWN, 34);
        KEYS.put(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, 179);
        KEYS.put(KeyEvent.KEYCODE_MEDIA_PLAY, 415);
        KEYS.put(KeyEvent.KEYCODE_MEDIA_PAUSE, 19);
        KEYS.put(KeyEvent.KEYCODE_MEDIA_STOP, 413);
        KEYS.put(KeyEvent.KEYCODE_MEDIA_FAST_FORWARD, 417);
        KEYS.put(KeyEvent.KEYCODE_MEDIA_REWIND, 412);
        KEYS.put(KeyEvent.KEYCODE_PROG_RED, 403);
        KEYS.put(KeyEvent.KEYCODE_PROG_GREEN, 404);
        KEYS.put(KeyEvent.KEYCODE_PROG_YELLOW, 405);
        KEYS.put(KeyEvent.KEYCODE_PROG_BLUE, 406);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(PederNativePlugin.class);
        super.onCreate(savedInstanceState);

        WebView web = bridge.getWebView();
        web.setBackgroundColor(Color.TRANSPARENT); // ExoPlayer shows through while a video plays
        bridge.setWebViewClient(new ProxyWebViewClient(bridge));

        // BACK goes to the app, which decides (close a dialog, go back a screen, or ask to exit)
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                sendKey(JS_BACK);
            }
        });
        // The page keeps its size when the on-screen keyboard opens; it is told the keyboard's height
        // instead, and slides up so the box being typed in stays visible.
        View root = (View) web.getParent();
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            int ime = insets.isVisible(WindowInsetsCompat.Type.ime()) ? insets.getInsets(WindowInsetsCompat.Type.ime()).bottom : 0;
            if (ime != keyboardPx) {
                keyboardPx = ime;
                float dp = ime / getResources().getDisplayMetrics().density;
                web.evaluateJavascript("window.AndroidApp && window.AndroidApp.keyboard(" + dp + ")", null);
            }
            return insets;
        });
        hideSystemBars();
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int js = KEYS.get(event.getKeyCode(), 0);
        if (js != 0) {
            if (event.getAction() == KeyEvent.ACTION_DOWN) sendKey(js);
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    private void sendKey(int code) {
        if (bridge == null || bridge.getWebView() == null) return;
        bridge.getWebView().evaluateJavascript("window.AndroidApp && window.AndroidApp.key(" + code + ")", null);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    /** Full screen, like a TV: the status and navigation bars appear only when swiped in. */
    private void hideSystemBars() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        c.hide(WindowInsetsCompat.Type.systemBars());
    }
}
