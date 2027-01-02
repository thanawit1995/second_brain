package com.thanawit.secondbrain

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.browser.customtabs.CustomTabsIntent

object ExternalLinkRouter {
    private val EXTERNAL_HOSTS = setOf(
        "docs.google.com",
        "drive.google.com",
        "mail.google.com",
        "www.notion.so",
        "notion.so",
        "notebooklm.google.com",
        "gemini.google.com"
    )

    private val AUTH_HOSTS = setOf(
        "accounts.google.com",
        "oauth2.googleapis.com",
        "apis.google.com",
        "www.googleapis.com"
    )

    fun isAuthUrl(uri: Uri, appHost: String): Boolean {
        val host = uri.host?.lowercase() ?: return false
        return host == appHost.lowercase() ||
            host in AUTH_HOSTS ||
            host.endsWith(".firebaseapp.com") ||
            host.endsWith(".web.app") ||
            host.endsWith(".google.com") && uri.path?.startsWith("/o/oauth2") == true
    }

    fun shouldOpenExternally(uri: Uri, appHost: String): Boolean {
        val scheme = uri.scheme?.lowercase() ?: return false
        if (scheme != "http" && scheme != "https") return true
        val host = uri.host?.lowercase() ?: return true
        if (host == appHost.lowercase()) return false
        if (isAuthUrl(uri, appHost)) return false
        return host in EXTERNAL_HOSTS || !host.endsWith(".run.app")
    }

    fun openExternal(context: Context, uri: Uri) {
        try {
            val scheme = uri.scheme?.lowercase()
            if (scheme == "http" || scheme == "https") {
                val customTabs = CustomTabsIntent.Builder().build()
                customTabs.launchUrl(context, uri)
            } else {
                context.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        } catch (_: Exception) {
            try {
                context.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            } catch (_: Exception) {}
        }
    }
}
