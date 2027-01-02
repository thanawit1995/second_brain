package com.thanawit.secondbrain

import android.Manifest
import android.annotation.SuppressLint
import android.app.Dialog
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Message
import android.provider.Settings
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {

    companion object {
        // Updated automatically to the live Cloud Run URL after deploy.
        const val BASE_URL = "https://second-brain-739609161296.asia-south1.run.app/"
    }

    private lateinit var webView: WebView
    private var appHost: String = Uri.parse(BASE_URL).host ?: ""

    private val notifPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) ClinicReminderScheduler.scheduleAll(this)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Prevent screenshots & hide content in Android recent-apps switcher.
        window.setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        )

        setContentView(R.layout.activity_main)
        webView = findViewById(R.id.webview)

        configureWebView(webView)
        webView.addJavascriptInterface(SecondBrainBridge(), "SecondBrainAndroid")

        requestNotificationPermissionIfNeeded()
        ClinicReminderScheduler.scheduleAll(this)

        val deepLinkHash = intent?.getStringExtra(ClinicReminderScheduler.EXTRA_DEEP_LINK_HASH).orEmpty()
        webView.loadUrl(BASE_URL + deepLinkHash)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val deepLinkHash = intent.getStringExtra(ClinicReminderScheduler.EXTRA_DEEP_LINK_HASH)
        if (!deepLinkHash.isNullOrBlank()) {
            val safeHash = deepLinkHash.replace("'", "")
            webView.evaluateJavascript("window.location.hash = '$safeHash';", null)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView(wv: WebView) {
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(wv, true)

        wv.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            // Remove WebView "; wv" token so Google OAuth signInWithPopup is allowed.
            userAgentString = userAgentString.replace("; wv", "").replace("Version/4.0 ", "")
        }

        wv.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url
                return if (ExternalLinkRouter.shouldOpenExternally(uri, appHost)) {
                    ExternalLinkRouter.openExternal(this@MainActivity, uri)
                    true
                } else {
                    false
                }
            }
        }

        wv.webChromeClient = object : WebChromeClient() {
            override fun onCreateWindow(
                view: WebView,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message
            ): Boolean {
                val popupDialog = Dialog(this@MainActivity, android.R.style.Theme_DeviceDefault_Light_NoActionBar)
                popupDialog.window?.setFlags(
                    WindowManager.LayoutParams.FLAG_SECURE,
                    WindowManager.LayoutParams.FLAG_SECURE
                )
                val popupWebView = WebView(this@MainActivity).apply {
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    settings.allowFileAccess = false
                    settings.allowContentAccess = false
                    settings.userAgentString = view.settings.userAgentString
                    CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
                    webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(pv: WebView, req: WebResourceRequest): Boolean {
                            val uri = req.url
                            return if (ExternalLinkRouter.isAuthUrl(uri, appHost)) {
                                false
                            } else {
                                ExternalLinkRouter.openExternal(this@MainActivity, uri)
                                popupDialog.dismiss()
                                true
                            }
                        }
                    }
                    webChromeClient = object : WebChromeClient() {
                        override fun onCloseWindow(window: WebView?) {
                            popupDialog.dismiss()
                            window?.destroy()
                        }
                    }
                }
                popupDialog.setContentView(popupWebView)
                popupDialog.show()
                val transport = resultMsg.obj as WebView.WebViewTransport
                transport.webView = popupWebView
                resultMsg.sendToTarget()
                return true
            }
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (::webView.isInitialized && webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }

    inner class SecondBrainBridge {
        @JavascriptInterface
        fun openNotificationSettings() {
            val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        }

        @JavascriptInterface
        fun isRemindersEnabled(): Boolean {
            return ClinicReminderScheduler.isEnabled(this@MainActivity)
        }

        @JavascriptInterface
        fun setRemindersEnabled(enabled: Boolean) {
            ClinicReminderScheduler.setEnabled(this@MainActivity, enabled)
        }
    }
}
