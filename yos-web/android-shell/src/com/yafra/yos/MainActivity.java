package com.yafra.yos;

import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Log;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.webkit.ConsoleMessage;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.IOException;
import java.io.InputStream;
import java.net.URLConnection;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Bundled YOS shell: serves the exported portal from the APK assets through an
 * https://localhost origin so absolute asset paths and localStorage behave like
 * they do in a browser, then talks to the office API over the LAN.
 */
public class MainActivity extends Activity {
    private static final String APP_HOST = "localhost";
    private static final String APP_URL = "https://" + APP_HOST + "/index.html";
    private static final int FILE_PICKER_REQUEST = 4321;
    private static final int CAPTURE_REQUEST = 4322;

    private WebView webView;
    private ValueCallback<Uri[]> fileCallback;
    private Uri captureUri;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WebView.setWebContentsDebuggingEnabled(true);

        FrameLayout root = new FrameLayout(this);
        root.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0f172a"));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        settings.setUserAgentString(settings.getUserAgentString() + " YOSApp/1.0");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                // Only the bundled portal lives on https://localhost. Anything
                // else (an API on http://localhost:3001 included) must reach the
                // real server instead of being answered with the portal HTML.
                if (uri != null
                        && "https".equals(uri.getScheme())
                        && APP_HOST.equals(uri.getHost())) {
                    return assetResponse(uri.getPath());
                }
                return null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && APP_HOST.equals(uri.getHost())) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                    // No app can open the link; keep the portal on screen.
                }
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage message) {
                Log.d("YOSWebView", message.message() + " (" + message.sourceId() + ":" + message.lineNumber() + ")");
                return true;
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                             FileChooserParams params) {
                if (fileCallback != null) {
                    fileCallback.onReceiveValue(null);
                }
                fileCallback = callback;

                if (params != null && params.isCaptureEnabled()) {
                    Intent capture = buildCaptureIntent();
                    if (capture != null) {
                        try {
                            startActivityForResult(capture, CAPTURE_REQUEST);
                            return true;
                        } catch (Exception ignored) {
                            captureUri = null;
                        }
                    }
                }

                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "video/*"});
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    startActivityForResult(Intent.createChooser(intent, "Add photo or video"),
                            FILE_PICKER_REQUEST);
                    return true;
                } catch (Exception error) {
                    fileCallback = null;
                    return false;
                }
            }
        });

        root.addView(webView);
        setContentView(root);

        if (savedInstanceState == null) {
            webView.loadUrl(APP_URL);
        } else {
            webView.restoreState(savedInstanceState);
        }
    }

    private boolean assetExists(String path) {
        try (InputStream stream = getAssets().open(path)) {
            return true;
        } catch (IOException error) {
            return false;
        }
    }

    private WebResourceResponse assetResponse(String path) {
        String clean = path == null ? "" : path;
        while (clean.startsWith("/")) {
            clean = clean.substring(1);
        }
        if (clean.isEmpty()) {
            clean = "index.html";
        }

        String candidate = "www/" + clean;
        if (!assetExists(candidate)) {
            if (assetExists(candidate + ".html")) {
                candidate = candidate + ".html";
            } else if (assetExists(candidate + "/index.html")) {
                candidate = candidate + "/index.html";
            } else if (assetExists("www/index.html")) {
                // Client-side routes such as /?tab=... render from the portal entry.
                candidate = "www/index.html";
            } else {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, null);
            }
        }

        try {
            InputStream stream = getAssets().open(candidate);
            String mimeType = URLConnection.guessContentTypeFromName(candidate);
            if (mimeType == null) {
                if (candidate.endsWith(".js")) {
                    mimeType = "application/javascript";
                } else if (candidate.endsWith(".css")) {
                    mimeType = "text/css";
                } else if (candidate.endsWith(".json") || candidate.endsWith(".map")) {
                    mimeType = "application/json";
                } else if (candidate.endsWith(".svg")) {
                    mimeType = "image/svg+xml";
                } else if (candidate.endsWith(".woff2")) {
                    mimeType = "font/woff2";
                } else if (candidate.endsWith(".woff")) {
                    mimeType = "font/woff";
                } else if (candidate.endsWith(".webmanifest")) {
                    mimeType = "application/manifest+json";
                } else {
                    mimeType = "application/octet-stream";
                }
            }
            WebResourceResponse response = new WebResourceResponse(mimeType, "utf-8", stream);
            Map<String, String> headers = new HashMap<>();
            headers.put("Access-Control-Allow-Origin", "*");
            response.setResponseHeaders(headers);
            return response;
        } catch (IOException error) {
            return new WebResourceResponse("text/plain", "utf-8", 500, "Read Error", null, null);
        }
    }

    private Intent buildCaptureIntent() {
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Images.Media.DISPLAY_NAME,
                    "yos-photo-" + System.currentTimeMillis() + ".jpg");
            values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
            captureUri = getContentResolver()
                    .insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
            if (captureUri == null) {
                return null;
            }
            Intent capture = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            capture.putExtra(MediaStore.EXTRA_OUTPUT, captureUri);
            capture.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                    | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            return capture;
        } catch (Exception error) {
            captureUri = null;
            return null;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode == CAPTURE_REQUEST) {
            if (fileCallback != null) {
                if (resultCode == Activity.RESULT_OK && captureUri != null) {
                    fileCallback.onReceiveValue(new Uri[]{captureUri});
                } else {
                    if (captureUri != null) {
                        try {
                            getContentResolver().delete(captureUri, null, null);
                        } catch (Exception ignored) {
                            // Leaving an unused photo in the gallery is harmless.
                        }
                    }
                    fileCallback.onReceiveValue(null);
                }
                fileCallback = null;
            }
            captureUri = null;
            return;
        }

        if (requestCode != FILE_PICKER_REQUEST) {
            super.onActivityResult(requestCode, resultCode, data);
            return;
        }
        if (fileCallback == null) {
            return;
        }

        Uri[] results = null;
        if (resultCode == Activity.RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int count = data.getClipData().getItemCount();
                List<Uri> uris = new ArrayList<>();
                for (int index = 0; index < count; index++) {
                    uris.add(data.getClipData().getItemAt(index).getUri());
                }
                results = uris.toArray(new Uri[0]);
            } else if (data.getData() != null) {
                results = new Uri[]{data.getData()};
            }
        }
        fileCallback.onReceiveValue(results);
        fileCallback = null;
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && webView != null && webView.canGoBack()) {
            webView.goBack();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) {
            webView.saveState(outState);
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
