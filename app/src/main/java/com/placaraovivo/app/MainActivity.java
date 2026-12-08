package com.placaraovivo.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * O app é uma interface web (assets/www) dentro de um WebView.
 * As chamadas às APIs de esportes passam por um "proxy" nativo
 * (https://appassets.androidplatform.net/proxy?u=...), o que evita
 * problemas de CORS e permite enviar a chave da API-Sports no cabeçalho.
 */
public class MainActivity extends Activity {

    private static final String HOST = "appassets.androidplatform.net";
    private static final String[] ALLOWED_HOSTS = {
            "site.api.espn.com",
            "site.web.api.espn.com",
            "sports.core.api.espn.com",
            "api.jolpi.ca",
            "v3.football.api-sports.io",
            "v1.volleyball.api-sports.io"
    };

    private WebView webView;

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.BLACK);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setTextZoom(100);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setAllowFileAccess(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.addJavascriptInterface(new Bridge(), "AndroidApp");
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null || !HOST.equals(uri.getHost())) {
                    return null; // imagens (escudos, bandeiras) carregam normalmente
                }
                String path = uri.getPath();
                if (path == null || path.equals("/")) path = "/index.html";
                if (path.startsWith("/proxy")) {
                    return proxy(uri);
                }
                return asset(path);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                return uri == null || !HOST.equals(uri.getHost());
            }
        });

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl("https://" + HOST + "/index.html");
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
            webView.evaluateJavascript("window.onAppResume && window.onAppResume()", null);
        }
    }

    @Override
    protected void onPause() {
        if (webView != null) {
            webView.evaluateJavascript("window.onAppPause && window.onAppPause()", null);
            webView.onPause();
        }
        super.onPause();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript("(window.appBack && window.appBack()) ? 'sim' : 'nao'", value -> {
            if (value == null || !value.contains("sim")) {
                finish();
            }
        });
    }

    // ---------- arquivos da interface ----------

    private WebResourceResponse asset(String path) {
        try {
            String clean = path.replace("..", "");
            InputStream in = getAssets().open("www" + clean);
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-cache");
            return new WebResourceResponse(mime(clean), "utf-8", 200, "OK", headers, in);
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                    new HashMap<>(), new ByteArrayInputStream(new byte[0]));
        }
    }

    private static String mime(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "application/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".webp")) return "image/webp";
        return "application/octet-stream";
    }

    // ---------- proxy para as APIs ----------

    private WebResourceResponse proxy(Uri uri) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Cache-Control", "no-store");
        HttpURLConnection conn = null;
        try {
            String target = uri.getQueryParameter("u");
            String key = uri.getQueryParameter("k");
            if (target == null) return error(400, "Bad Request", "sem url", headers);
            URL url = new URL(target);
            if (!"https".equals(url.getProtocol()) || !allowed(url.getHost())) {
                return error(403, "Forbidden", "host nao permitido", headers);
            }
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(25000);
            conn.setRequestMethod("GET");
            conn.setInstanceFollowRedirects(true);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("User-Agent", "ReisPlacar/1.0 (Android)");
            if (key != null && !key.isEmpty() && url.getHost().endsWith("api-sports.io")) {
                conn.setRequestProperty("x-apisports-key", key);
            }
            int code = conn.getResponseCode();
            InputStream body = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
            if (body == null) body = new ByteArrayInputStream(new byte[0]);
            if (code < 200 || (code >= 300 && code < 400) || code > 599) code = 502;
            String reason = conn.getResponseMessage();
            if (reason == null || reason.trim().isEmpty()) reason = code == 200 ? "OK" : "Error";
            String remaining = conn.getHeaderField("x-ratelimit-requests-remaining");
            if (remaining != null) headers.put("X-Requests-Remaining", remaining);
            return new WebResourceResponse("application/json", "utf-8", code, reason, headers, body);
        } catch (Exception e) {
            if (conn != null) conn.disconnect();
            return error(502, "Bad Gateway", String.valueOf(e.getMessage()), headers);
        }
    }

    private static boolean allowed(String host) {
        for (String h : ALLOWED_HOSTS) if (h.equalsIgnoreCase(host)) return true;
        return false;
    }

    private static WebResourceResponse error(int code, String reason, String msg, Map<String, String> headers) {
        String json = "{\"erro\":\"" + msg.replace("\\", " ").replace("\"", "'") + "\"}";
        return new WebResourceResponse("application/json", "utf-8", code, reason, headers,
                new ByteArrayInputStream(json.getBytes(StandardCharsets.UTF_8)));
    }

    // ---------- ponte JS -> Android ----------

    public class Bridge {
        @JavascriptInterface
        public void setBarColor(final String hex, final boolean lightBg) {
            runOnUiThread(() -> {
                try {
                    int c = Color.parseColor(hex);
                    Window w = getWindow();
                    w.setStatusBarColor(c);
                    w.setNavigationBarColor(c);
                    View d = w.getDecorView();
                    int flags = d.getSystemUiVisibility();
                    if (lightBg) {
                        flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                    } else {
                        flags &= ~(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
                    }
                    d.setSystemUiVisibility(flags);
                    webView.setBackgroundColor(c);
                } catch (Exception ignored) {
                }
            });
        }
    }
}
