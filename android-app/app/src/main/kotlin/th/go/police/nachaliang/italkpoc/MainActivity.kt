package th.go.police.nachaliang.italkpoc

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.view.KeyEvent
import android.view.View
import android.webkit.GeolocationPermissions
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject
import java.io.File

class MainActivity : Activity() {

    private lateinit var webView: WebView
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingCaptureUri: Uri? = null
    private var volumeDownPressed = false

    companion object {
        private const val REQ_PERMISSIONS = 1001
        private const val REQ_FILE_CHOOSER = 1002
        private const val REQ_CAMERA_CAPTURE = 1003
        private const val APP_URL = "https://nachaliang.phetchabun.police.go.th/poc/"
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        requestRequiredPermissions()
        startRadioForegroundService()

        webView = object : WebView(this) {
            override fun onWindowVisibilityChanged(visibility: Int) {
                // Keep WebAudio & WebSocket active even when screen is off or app is in background!
                super.onWindowVisibilityChanged(View.VISIBLE)
            }
        }

        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.allowFileAccess = true
        settings.allowContentAccess = true
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW

        webView.addJavascriptInterface(AndroidBridgeInterface(this), "AndroidBridge")

        webView.webViewClient = object : WebViewClient() {}

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest?) {
                request?.grant(request.resources)
            }

            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback?
            ) {
                callback?.invoke(origin, true, false)
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback
                this@MainActivity.pendingCaptureUri = null

                val isCapture = fileChooserParams?.isCaptureEnabled == true
                val acceptTypes = fileChooserParams?.acceptTypes?.joinToString(",") ?: ""

                if (isCapture) {
                    try {
                        val captureDir = File(cacheDir, "captured").apply { mkdirs() }
                        val isVideo = acceptTypes.contains("video", ignoreCase = true)
                        val fileName = if (isVideo) {
                            "vid_${System.currentTimeMillis()}.mp4"
                        } else {
                            "img_${System.currentTimeMillis()}.jpg"
                        }
                        val outFile = File(captureDir, fileName)
                        val contentUri = Uri.parse("content://${packageName}.fileprovider/captured/$fileName")
                        pendingCaptureUri = contentUri

                        val camIntent = if (isVideo) {
                            Intent(MediaStore.ACTION_VIDEO_CAPTURE).apply {
                                putExtra(MediaStore.EXTRA_DURATION_LIMIT, 15)
                                putExtra(MediaStore.EXTRA_VIDEO_QUALITY, 1)
                                putExtra(MediaStore.EXTRA_OUTPUT, contentUri)
                            }
                        } else {
                            Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                                putExtra(MediaStore.EXTRA_OUTPUT, contentUri)
                            }
                        }
                        camIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
                        startActivityForResult(camIntent, REQ_CAMERA_CAPTURE)
                        return true
                    } catch (_: Exception) {
                        pendingCaptureUri = null
                    }
                }

                return try {
                    val intent = fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                    }
                    startActivityForResult(intent, REQ_FILE_CHOOSER)
                    true
                } catch (_: Exception) {
                    this@MainActivity.filePathCallback = null
                    false
                }
            }
        }

        setContentView(webView)
        webView.loadUrl(APP_URL)
    }

    private fun requestRequiredPermissions() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            val perms = mutableListOf(
                Manifest.permission.RECORD_AUDIO,
                Manifest.permission.CAMERA,
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            )
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                perms.add(Manifest.permission.POST_NOTIFICATIONS)
            }
            val missing = perms.filter { checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
            if (missing.isNotEmpty()) {
                requestPermissions(missing.toTypedArray(), REQ_PERMISSIONS)
            }
        }
    }

    private fun startRadioForegroundService() {
        try {
            val svcIntent = Intent(this, RadioForegroundService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(svcIntent)
            } else {
                startService(svcIntent)
            }
        } catch (_: Exception) {
        }
    }

    // Hardware PTT: Hold Volume Down to talk, Release Volume Down to stop talking
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) {
            if (event.action == KeyEvent.ACTION_DOWN) {
                if (!volumeDownPressed) {
                    volumeDownPressed = true
                    webView.evaluateJavascript("window.__pocHardwarePttDown && window.__pocHardwarePttDown();", null)
                }
                return true
            } else if (event.action == KeyEvent.ACTION_UP) {
                volumeDownPressed = false
                webView.evaluateJavascript("window.__pocHardwarePttUp && window.__pocHardwarePttUp();", null)
                return true
            }
        }
        return super.dispatchKeyEvent(event)
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == REQ_CAMERA_CAPTURE) {
            val callback = filePathCallback
            val captureUri = pendingCaptureUri
            filePathCallback = null
            pendingCaptureUri = null
            if (resultCode == RESULT_OK) {
                val resultUri = data?.data ?: captureUri
                if (resultUri != null) {
                    callback?.onReceiveValue(arrayOf(resultUri))
                    return
                }
            }
            callback?.onReceiveValue(null)
            return
        }
        if (requestCode == REQ_FILE_CHOOSER) {
            val callback = filePathCallback
            filePathCallback = null
            if (resultCode == RESULT_OK && data != null) {
                val uri = data.data
                if (uri != null) {
                    callback?.onReceiveValue(arrayOf(uri))
                    return
                }
            }
            callback?.onReceiveValue(null)
            return
        }
        super.onActivityResult(requestCode, resultCode, data)
    }

    override fun onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack()
        } else {
            moveTaskToBack(true)
        }
    }

    inner class AndroidBridgeInterface(private val context: Context) {
        @JavascriptInterface
        fun getLastLocation(): String? {
            return try {
                val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
                var best: Location? = null
                val providers = lm.getProviders(true)
                for (p in providers) {
                    @SuppressLint("MissingPermission")
                    val loc = lm.getLastKnownLocation(p) ?: continue
                    if (best == null || loc.accuracy < best.accuracy) {
                        best = loc
                    }
                }
                if (best != null) {
                    JSONObject().apply {
                        put("lat", best.latitude)
                        put("lng", best.longitude)
                        put("accuracy", best.accuracy.toDouble())
                    }.toString()
                } else {
                    null
                }
            } catch (_: Exception) {
                null
            }
        }
    }
}
