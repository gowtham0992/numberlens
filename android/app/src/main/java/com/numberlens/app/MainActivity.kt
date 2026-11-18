package com.numberlens.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.util.Base64
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewAssetLoader
import com.google.firebase.Firebase
import com.google.firebase.ai.DownloadStatus
import com.google.firebase.ai.GenerativeModel
import com.google.firebase.ai.InferenceMode
import com.google.firebase.ai.InferenceSource
import com.google.firebase.ai.OnDeviceConfig
import com.google.firebase.ai.OnDeviceModelOption
import com.google.firebase.ai.OnDeviceModelStatus
import com.google.firebase.ai.ai
import com.google.firebase.ai.type.FirebaseAIOnDeviceNotAvailableException
import com.google.firebase.ai.type.GenerativeBackend
import com.google.firebase.ai.type.PublicPreviewAPI
import com.google.firebase.ai.type.content
import com.google.firebase.ai.type.generationConfig
import com.google.firebase.appcheck.appCheck
import com.google.firebase.appcheck.debug.DebugAppCheckProviderFactory
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory
import com.google.firebase.initialize
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * NumberLens for Android.
 *
 * The screen is the same shared interface as the web app, loaded from this
 * app's own files. Everything that touches a model happens here in Kotlin,
 * through the Firebase AI Logic Android SDK: Gemini Nano on the phone
 * (through AICore) or Gemini in the cloud.
 *
 * The shared code decides WHICH inference mode a read uses (its routing
 * table is the single source of truth, shown to the user as "How it works")
 * and sends it with each request. This class runs that mode faithfully and
 * reports back which path actually served the answer.
 */
@OptIn(PublicPreviewAPI::class)
class MainActivity : ComponentActivity() {

    private lateinit var web: WebView
    private var fileChooser: ValueCallback<Array<Uri>>? = null
    private var pendingCamera: PermissionRequest? = null

    /** Debug builds only: the test photo being read, so its raw model output can be logged for scoring. */
    private var debugPhotoName: String? = null

    /** One model instance per (mode, cloud model): the SDK fixes both when the instance is made. */
    private val models = HashMap<String, GenerativeModel>()

    /**
     * Which on-device model to ask for. PREVIEW is Gemini Nano 4; it needs the phone to be enrolled
     * in the AICore developer preview. If it is not there, STABLE (the phone's released Nano) is used.
     * Settled once, the first time the status is asked for.
     */
    private var modelOption: OnDeviceModelOption? = null

    private val pickPhoto = registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        fileChooser?.onReceiveValue(if (uri != null) arrayOf(uri) else null)
        fileChooser = null
    }

    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        pendingCamera?.let { if (granted) it.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) else it.deny() }
        pendingCamera = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // App Check must be in place before any Firebase AI Logic call.
        Firebase.initialize(context = this)
        Firebase.appCheck.installAppCheckProviderFactory(
            if (BuildConfig.DEBUG) DebugAppCheckProviderFactory.getInstance()
            else PlayIntegrityAppCheckProviderFactory.getInstance()
        )

        // The interface is served from the app's own assets under an https origin,
        // so the camera and other secure-context features work with no server at all.
        val assets = WebViewAssetLoader.Builder()
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        web = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                    assets.shouldInterceptRequest(request.url)

                // Links (the licence, the docs) open in the browser, not inside the app.
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    if (request.url.host == APP_HOST) return false
                    startActivity(Intent(Intent.ACTION_VIEW, request.url))
                    return true
                }

                override fun onPageFinished(view: WebView, url: String) {
                    deliverSharedPhoto(intent)
                }
            }
            webChromeClient = object : WebChromeClient() {
                // In debug builds, the interface's console goes to Logcat, so problems on a phone can be seen from a computer.
                override fun onConsoleMessage(message: android.webkit.ConsoleMessage): Boolean {
                    if (BuildConfig.DEBUG) Log.d(TAG, "console: ${message.message().take(300)}")
                    return true
                }

                // The live viewfinder asks for the camera.
                override fun onPermissionRequest(request: PermissionRequest) {
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE !in request.resources) { request.deny(); return }
                    if (ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
                    } else {
                        pendingCamera = request
                        askCamera.launch(Manifest.permission.CAMERA)
                    }
                }

                // "Choose a photo instead".
                override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                    fileChooser?.onReceiveValue(null)
                    fileChooser = callback
                    pickPhoto.launch("image/*")
                    return true
                }
            }
            addJavascriptInterface(Bridge(), "NumberLensAndroid")
        }
        // Android draws apps edge to edge. Keep the interface clear of the status bar,
        // the gesture bar and the keyboard by padding a frame around it.
        val frame = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#F7F3EA"))
            addView(web)
        }
        ViewCompat.setOnApplyWindowInsetsListener(frame) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        setContentView(frame)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (web.canGoBack()) web.goBack() else finish()
            }
        })

        web.loadUrl("https://$APP_HOST/index.html")
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        deliverSharedPhoto(intent)
    }

    /** A photo shared to the app from the gallery is handed to the interface as if it had just been taken. */
    private fun deliverSharedPhoto(intent: Intent?) {
        // Debug builds only: `--es debugPhoto name.jpg` reads a test photo from the app's own files folder,
        // so on-device photo reading can be exercised from a computer without tapping through the gallery.
        if (BuildConfig.DEBUG) intent?.getStringExtra("debugPhoto")?.let { name ->
            intent.removeExtra("debugPhoto")
            val file = java.io.File(filesDir, java.io.File(name).name)
            if (file.exists()) {
                debugPhotoName = file.name
                val data = Base64.encodeToString(file.readBytes(), Base64.NO_WRAP)
                val mime = if (file.name.endsWith(".png")) "image/png" else "image/jpeg"
                web.evaluateJavascript("window.__numberlens && window.__numberlens.sharedPhoto(${JSONObject.quote(data)}, ${JSONObject.quote(mime)})", null)
            }
            return
        }
        if (intent?.action != Intent.ACTION_SEND || intent.type?.startsWith("image/") != true) return
        @Suppress("DEPRECATION")
        val uri = intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM) ?: return
        intent.action = null // deliver once
        lifecycleScope.launch {
            val bytes = runCatching { contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull() ?: return@launch
            val data = Base64.encodeToString(bytes, Base64.NO_WRAP)
            val mime = contentResolver.getType(uri) ?: "image/jpeg"
            web.evaluateJavascript("window.__numberlens && window.__numberlens.sharedPhoto && window.__numberlens.sharedPhoto(${JSONObject.quote(data)}, ${JSONObject.quote(mime)})", null)
        }
    }

    // ---------- models ----------

    private fun modeOf(name: String): InferenceMode = when (name) {
        "only_on_device" -> InferenceMode.ONLY_ON_DEVICE
        "prefer_in_cloud" -> InferenceMode.PREFER_IN_CLOUD
        "only_in_cloud" -> InferenceMode.ONLY_IN_CLOUD
        else -> InferenceMode.PREFER_ON_DEVICE
    }

    private fun build(mode: InferenceMode, cloudModel: String, option: OnDeviceModelOption): GenerativeModel =
        Firebase.ai(backend = GenerativeBackend.googleAI()).generativeModel(
            modelName = cloudModel,
            // For the cloud model. Low temperature: this is copying figures, not writing.
            generationConfig = generationConfig { temperature = 0f },
            // For the on-device model.
            onDeviceConfig = OnDeviceConfig(mode = mode, temperature = 0f, maxOutputTokens = 512, modelOption = option),
        )

    private fun model(modeName: String, cloudModel: String): GenerativeModel {
        val option = modelOption ?: OnDeviceModelOption.STABLE
        return models.getOrPut("$modeName|$cloudModel|$option") { build(modeOf(modeName), cloudModel, option) }
    }

    /**
     * Ask the phone which on-device model it has. Nano 4 (PREVIEW) is preferred; if the phone
     * does not offer it, fall back to its released model (STABLE).
     */
    private suspend fun deviceStatus(): OnDeviceModelStatus {
        suspend fun statusOf(option: OnDeviceModelOption): OnDeviceModelStatus =
            runCatching { build(InferenceMode.ONLY_ON_DEVICE, DEFAULT_CLOUD_MODEL, option).onDeviceExtension?.checkStatus() }
                .getOrNull() ?: OnDeviceModelStatus.UNAVAILABLE
        modelOption?.let { return statusOf(it) }
        val preview = statusOf(OnDeviceModelOption.PREVIEW)
        if (preview != OnDeviceModelStatus.UNAVAILABLE) {
            modelOption = OnDeviceModelOption.PREVIEW
            return preview
        }
        modelOption = OnDeviceModelOption.STABLE
        return statusOf(OnDeviceModelOption.STABLE)
    }

    private fun statusName(status: OnDeviceModelStatus): String = when (status) {
        OnDeviceModelStatus.AVAILABLE -> "available"
        OnDeviceModelStatus.DOWNLOADABLE -> "downloadable"
        OnDeviceModelStatus.DOWNLOADING -> "downloading"
        else -> "unavailable"
    }

    // ---------- the bridge the shared interface calls ----------

    private fun settle(id: String, value: JSONObject) {
        web.post { web.evaluateJavascript("window.__numberlens.settle(${JSONObject.quote(id)}, $value)", null) }
    }

    private inner class Bridge {

        @JavascriptInterface
        fun status(id: String) {
            lifecycleScope.launch {
                val status = deviceStatus()
                val name = if (status == OnDeviceModelStatus.AVAILABLE) {
                    runCatching { model("only_on_device", DEFAULT_CLOUD_MODEL).onDeviceExtension?.getModelName() }.getOrNull()
                } else null
                Log.i(TAG, "on-device status=${statusName(status)} option=$modelOption model=$name")
                settle(id, JSONObject().put("status", statusName(status)).put("model", name ?: JSONObject.NULL))
            }
        }

        @JavascriptInterface
        fun download(id: String) {
            lifecycleScope.launch {
                deviceStatus()
                val ext = model("only_on_device", DEFAULT_CLOUD_MODEL).onDeviceExtension
                if (ext == null) { settle(id, JSONObject().put("ok", false).put("error", "no on-device model on this phone")); return@launch }
                var total = 0L
                var failed: String? = null
                // Collecting the flow is what starts the download.
                ext.download().collect { step ->
                    when (step) {
                        is DownloadStatus.DownloadStarted -> total = step.bytesToDownload
                        is DownloadStatus.DownloadInProgress -> if (total > 0) {
                            val fraction = (step.totalBytesDownloaded.toDouble() / total).coerceIn(0.0, 1.0)
                            web.post { web.evaluateJavascript("window.__numberlens.progress(${JSONObject.quote(id)}, $fraction)", null) }
                        }
                        is DownloadStatus.DownloadFailed -> failed = step.exception.message ?: "download failed"
                        else -> Unit
                    }
                }
                if (failed == null) runCatching { ext.warmUp() }
                settle(id, JSONObject().put("ok", failed == null).put("error", failed ?: JSONObject.NULL))
            }
        }

        @JavascriptInterface
        fun generate(id: String, requestJson: String) {
            lifecycleScope.launch {
                val reply = JSONObject()
                try {
                    val request = JSONObject(requestJson)
                    val modeName = request.getString("mode")
                    val cloudModel = request.optString("cloudModel").ifBlank { DEFAULT_CLOUD_MODEL }
                    val prompt = request.getString("prompt")
                    val image = request.optString("imageBase64").takeIf { it.isNotBlank() && it != "null" }

                    Log.i(TAG, "read asked mode=$modeName image=${image != null} promptChars=${prompt.length}")
                    // An on-device-only read is a privacy promise. If the phone cannot keep it, say so
                    // before anything is attempted, so nothing can leave by a fallback.
                    if (modeName == "only_on_device" && deviceStatus() != OnDeviceModelStatus.AVAILABLE) {
                        Log.w(TAG, "on-device required but not available; nothing sent")
                        settle(id, reply.put("ok", false).put("error", "device_missing"))
                        return@launch
                    }

                    val bitmap: Bitmap? = image?.let {
                        val bytes = Base64.decode(it, Base64.DEFAULT)
                        BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                    }
                    val response = model(modeName, cloudModel).generateContent(content {
                        // On-device takes one image, and text is required alongside it.
                        if (bitmap != null) image(bitmap)
                        text(prompt)
                    })
                    val onDevice = response.inferenceSource == InferenceSource.ON_DEVICE
                    Log.i(TAG, "read mode=$modeName image=${bitmap != null} served=${if (onDevice) "device" else "cloud"} chars=${response.text.orEmpty().length}")
                    if (BuildConfig.DEBUG && bitmap != null) debugPhotoName?.let {
                        Log.i(TAG, "RAW|$it|${if (onDevice) "device" else "cloud"}|${response.text.orEmpty().replace('\n', ' ')}")
                        debugPhotoName = null
                    }
                    reply.put("ok", true).put("text", response.text.orEmpty()).put("source", if (onDevice) "device" else "cloud")
                } catch (e: FirebaseAIOnDeviceNotAvailableException) {
                    if (BuildConfig.DEBUG) debugPhotoName?.let { Log.i(TAG, "RAW|$it|error|device_missing"); debugPhotoName = null }
                    reply.put("ok", false).put("error", "device_missing")
                } catch (e: Exception) {
                    Log.e(TAG, "read failed", e)
                    if (BuildConfig.DEBUG) debugPhotoName?.let { Log.i(TAG, "RAW|$it|error|${(e.message ?: e.javaClass.simpleName).replace('\n', ' ').take(200)}"); debugPhotoName = null }
                    reply.put("ok", false).put("error", e.message ?: e.javaClass.simpleName)
                }
                settle(id, reply)
            }
        }
    }

    private companion object {
        const val TAG = "NumberLens"
        const val APP_HOST = "appassets.androidplatform.net"
        /** Used only until the shared code sends the Remote Config value with a request. */
        const val DEFAULT_CLOUD_MODEL = "gemini-3.5-flash-lite"
    }
}
