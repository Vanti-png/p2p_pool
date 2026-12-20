package com.cloudfelt.p2ppool;

import android.annotation.SuppressLint;
import android.annotation.TargetApi;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.graphics.Insets;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedDispatcher;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.List;
import java.util.Map;

/** Shows the game from the app's own files. Everything else is in ../app, shared with the browser version. */
public class MainActivity extends Activity {
    // Google keeps this address free for files inside apps. Nothing is ever loaded from it over the network,
    // but being https it gives the page the same features as a real site.
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/index.html";

    private static final Map<String, String> TYPES = Map.of(
            "html", "text/html", "js", "text/javascript", "css", "text/css", "png", "image/png", "webp", "image/webp");

    private WebView web;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.setKeepScreenOn(true); // a sleeping phone would drop the opponent
        web.addJavascriptInterface(new Bridge(), "Android");
        web.setWebViewClient(new Client());
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundResource(R.color.bar);
        root.addView(web);
        if (Build.VERSION.SDK_INT >= 30) root.setOnApplyWindowInsetsListener(MainActivity::keepClearOfBars);
        setContentView(root);

        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
        // Android may have closed the app in the background. The address still holds the code of a joined room.
        String last = saved == null ? null : saved.getString("address");
        web.loadUrl(last == null ? HOME : last);
    }

    /** Leaves room for the system bars, the camera cutout and the keyboard. */
    @TargetApi(30)
    private static WindowInsets keepClearOfBars(View root, WindowInsets insets) {
        Insets i = insets.getInsets(
                WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
        root.setPadding(i.left, i.top, i.right, i.bottom);
        return WindowInsets.CONSUMED;
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString("address", web.getUrl());
    }

    /** Android 12 and older. Newer versions use the callback registered above. */
    @Override
    @SuppressLint("GestureBackNavigation")
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        back();
    }

    /** The game closes its topmost window or asks before quitting. In the main menu it answers false. */
    private void back() {
        web.evaluateJavascript("window.onAndroidBack?.()", (handled) -> {
            if (!"true".equals(handled)) finish();
        });
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }

    private void open(Intent intent) {
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException e) {
            // No app on this phone can open it.
        }
    }

    private final class Bridge {
        /** Opens Android's share sheet. */
        @JavascriptInterface
        public void share(String text) {
            Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
            runOnUiThread(() -> open(Intent.createChooser(send, null)));
        }

        /**
         * Turns the back gesture off at the screen edges next to the cue, y dp down the page; -1 turns it on again.
         * Android allows this for at most 200 dp of an edge.
         */
        @JavascriptInterface
        public void cueAt(int y) {
            if (Build.VERSION.SDK_INT < 29) return;
            float dp = getResources().getDisplayMetrics().density;
            Rect band = new Rect(0, Math.round((y - 100) * dp), 100_000, Math.round((y + 100) * dp));
            runOnUiThread(() -> web.setSystemGestureExclusionRects(y < 0 ? List.of() : List.of(band)));
        }
    }

    private final class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (!HOST.equals(url.getHost())) return null;
            String path = url.getPath() == null ? "" : url.getPath().replaceFirst("^/", "");
            String type = TYPES.get(path.substring(path.lastIndexOf('.') + 1));
            try {
                return new WebResourceResponse(type, "utf-8", getAssets().open(path));
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Map.of(),
                        new ByteArrayInputStream(new byte[0]));
            }
        }

        /** Links to other sites open in the browser. */
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (HOST.equals(request.getUrl().getHost())) return false;
            open(new Intent(Intent.ACTION_VIEW, request.getUrl()));
            return true;
        }

        /** When Android stops the page to free memory, start again instead of crashing. */
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            recreate();
            return true;
        }
    }
}
