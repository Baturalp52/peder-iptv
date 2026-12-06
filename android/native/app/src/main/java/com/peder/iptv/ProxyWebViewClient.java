package com.peder.iptv;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;

/**
 * IPTV servers don't send CORS headers, so a web page can't read their answers.
 * The app (android/web/android.js) sends its requests to http://localhost/_proxy?url=…, which is
 * the page's own address; here they are fetched natively and handed back to the page.
 * A server that can't be reached answers with status 599, which the app shows as "Cannot reach the server".
 */
public class ProxyWebViewClient extends BridgeWebViewClient {

    private static final int MAX_REDIRECTS = 6;

    public ProxyWebViewClient(Bridge bridge) {
        super(bridge);
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri u = request.getUrl();
        if ("localhost".equals(u.getHost()) && "/_proxy".equals(u.getPath()) && "GET".equals(request.getMethod())) {
            String target = u.getQueryParameter("url");
            String ua = request.getRequestHeaders().get("User-Agent");
            if (target != null) return fetch(target, ua);
        }
        return super.shouldInterceptRequest(view, request);
    }

    private static Map<String, String> headers() {
        Map<String, String> h = new HashMap<>();
        h.put("Access-Control-Allow-Origin", "*");
        h.put("Cache-Control", "no-store");
        return h;
    }

    private static WebResourceResponse fetch(String target, String ua) {
        try {
            HttpURLConnection c = null;
            int code = 0;
            for (int i = 0; i <= MAX_REDIRECTS; i++) {
                c = (HttpURLConnection) new URL(target).openConnection();
                c.setInstanceFollowRedirects(false); // followed below, also from http to https
                c.setConnectTimeout(20000);
                c.setReadTimeout(60000);
                if (ua != null) c.setRequestProperty("User-Agent", ua);
                c.setRequestProperty("Accept", "*/*");
                code = c.getResponseCode();
                if (code >= 300 && code < 400 && c.getHeaderField("Location") != null) {
                    target = new URL(new URL(target), c.getHeaderField("Location")).toString();
                    c.disconnect();
                    continue;
                }
                break;
            }
            InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            if (in == null) in = new ByteArrayInputStream(new byte[0]);

            String mime = "text/plain";
            String charset = "utf-8";
            String ct = c.getContentType();
            if (ct != null) {
                String[] parts = ct.split(";");
                if (!parts[0].trim().isEmpty()) mime = parts[0].trim();
                for (String p : parts) {
                    p = p.trim();
                    if (p.toLowerCase().startsWith("charset=")) charset = p.substring(8).replace("\"", "").trim();
                }
            }
            // WebResourceResponse accepts only 100-299 and 400-599
            if (code < 100 || (code >= 300 && code < 400) || code > 599) code = 502;
            String reason = c.getResponseMessage();
            if (reason == null || reason.trim().isEmpty()) reason = code < 400 ? "OK" : "Error";
            return new WebResourceResponse(mime, charset, code, reason, headers(), in);
        } catch (IOException | RuntimeException e) {
            return new WebResourceResponse("text/plain", "utf-8", 599, "Network error", headers(),
                new ByteArrayInputStream(new byte[0]));
        }
    }
}
