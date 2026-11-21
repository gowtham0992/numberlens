package com.numberlens.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.ContentResolver
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.net.Uri
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.util.Base64
import android.util.Log
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.exifinterface.media.ExifInterface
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
import com.google.firebase.initialize
import com.google.firebase.remoteconfig.remoteConfig
import com.google.firebase.remoteconfig.remoteConfigSettings
import java.io.ByteArrayOutputStream
import java.io.ByteArrayInputStream
import java.io.File
import java.io.InputStream
import java.util.Locale
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.Json
import org.json.JSONObject

/**
 * NumberLens for Android.
 *
 * The screen is the shared interface, loaded from this app's own files.
 * Everything that needs the phone happens here in Kotlin:
 *
 *  - every model call, through the Firebase AI Logic Android SDK: Gemini Nano
 *    on the phone (through AICore) or Gemini in the cloud, with the output
 *    constrained to the schema generated from [Reading];
 *  - App Check (Play Integrity) and Remote Config;
 *  - the on-device model's status and download;
 *  - speech, through Android's own text-to-speech;
 *  - the camera permission, the photo picker, photos shared from other apps,
 *    and the Back button.
 *
 * The shared code decides WHICH inference mode a read uses (its routing
 * table is the single source of truth, shown to the user as "How it works")
 * and sends it with each request. This class runs that mode faithfully and
 * reports back which path actually served the answer.
 */
@OptIn(PublicPreviewAPI::class)
class MainActivity : ComponentActivity() {

    private lateinit var web: WebView

    /** What the shared code last asked the native screens to show. */
    private var ui by mutableStateOf(UiState())

    /** True once the person has asked for something that ends in an answer; Back from the answer clears it. */
    private var wantAnswer by mutableStateOf(false)

    /** "How it works" opened from the home screen: closing it goes back to home, not to an old answer. */
    private var howFromHome = false

    /** A tap on a native screen, passed to the shared code. */
    private fun command(name: String, arg: String = "") {
        web.evaluateJavascript("window.__numberlens && window.__numberlens.command && window.__numberlens.command(${JSONObject.quote(name)}, ${JSONObject.quote(arg)})", null)
    }

    private fun openCameraScreen() = takePhoto.launch(Intent(this, CaptureActivity::class.java))
    private var fileChooser: ValueCallback<Array<Uri>>? = null
    private var pendingCamera: PermissionRequest? = null

    private var tts: TextToSpeech? = null
    private var ttsReady = false

    /** Completes when Remote Config's first fetch has finished or failed. */
    private val configSettled = CompletableDeferred<Unit>()

    /** Set in onDestroy: after this, nothing is posted to the WebView. */
    @Volatile private var destroyed = false

    /** Debug builds only: the test photo being read, so its raw model output can be logged for scoring. */
    private var debugPhotoName: String? = null

    /** One model instance per (mode, cloud model, on-device option): the SDK fixes all three when it is made. */
    private val models = HashMap<String, GenerativeModel>()

    /** The on-device model in use, once one is known to be ready. See [deviceStatus]. */
    private var readyOption: OnDeviceModelOption? = null

    private val pickPhoto = registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        fileChooser?.onReceiveValue(if (uri != null) arrayOf(uri) else null)
        fileChooser = null
    }

    /** The native camera screen. */
    private val takePhoto = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        when (result.resultCode) {
            RESULT_OK -> result.data?.getStringExtra(CaptureActivity.EXTRA_PHOTO_PATH)?.let { path ->
                val file = File(path)
                // The full-size photo is only needed until it has been shrunk.
                deliverPhoto(afterwards = { file.delete() }) { file.inputStream() }
            }
            CaptureActivity.RESULT_CHOOSE -> choosePhoto()
        }
    }

    /** The system photo picker, for "Choose a photo" on the camera screen. */
    private val pickNative = registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) deliverPhoto { contentResolver.openInputStream(uri) }
    }

    private fun choosePhoto() {
        try {
            pickNative.launch("image/*")
        } catch (e: ActivityNotFoundException) {
            Log.w(TAG, "no photo picker on this device")
        }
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
        // The debug provider exists only in debug builds (see src/debug and src/release), so it cannot ship in a release.
        Firebase.appCheck.installAppCheckProviderFactory(appCheckProviderFactory())

        // Remote Config: the same two keys as the web app, so the cloud model and the
        // cloud-photo kill switch can be changed for both platforms without a release.
        Firebase.remoteConfig.apply {
            setConfigSettingsAsync(remoteConfigSettings { minimumFetchIntervalInSeconds = if (BuildConfig.DEBUG) 60 else 3600 })
            setDefaultsAsync(mapOf(KEY_CLOUD_MODEL to DEFAULT_CLOUD_MODEL, KEY_CLOUD_PHOTO to "true"))
            // Whatever happens (fetched, failed, offline), mark it settled so nothing waits on it for long.
            fetchAndActivate().addOnCompleteListener { configSettled.complete(Unit) }
        }

        tts = TextToSpeech(this) { status ->
            val engine = tts
            ttsReady = status == TextToSpeech.SUCCESS && engine != null
            if (engine == null || !ttsReady) return@TextToSpeech
            // Use the phone's language if it has a voice for it, otherwise English.
            val result = engine.setLanguage(Locale.getDefault())
            if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) engine.setLanguage(Locale.US)
            // One listener for every utterance. The utterance id is the bridge call's id.
            engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                override fun onStart(utteranceId: String?) = Unit
                override fun onDone(utteranceId: String?) { utteranceId?.let { settle(it, JSONObject().put("ok", true)) } }
                @Deprecated("Deprecated in Java")
                override fun onError(utteranceId: String?) { utteranceId?.let { settle(it, JSONObject().put("ok", false)) } }
                override fun onStop(utteranceId: String?, interrupted: Boolean) { utteranceId?.let { settle(it, JSONObject().put("ok", false)) } }
            })
        }

        // The interface is served from the app's own assets under an https origin,
        // so the camera and other secure-context features work with no server at all.
        val assets = WebViewAssetLoader.Builder()
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        web = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            // Only this app's own bundled pages are ever shown; nothing may reach files or content providers.
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.safeBrowsingEnabled = true
            settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW

            webViewClient = object : WebViewClient() {
                // Only the app's own bundled files are ever loaded. Inside the app the page makes no network
                // requests of its own (Firebase runs in Kotlin), so anything else is refused outright: no outside
                // page or frame can load here and reach the bridge.
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                    if (request.url.scheme == "https" && request.url.host == APP_HOST) assets.shouldInterceptRequest(request.url)
                    else if (request.url.scheme == "data" || request.url.scheme == "blob") null
                    else WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(ByteArray(0)))

                // The bridge below is only ever exposed to our own pages: anything else opens in the browser instead.
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    if (request.url.scheme == "https" && request.url.host == APP_HOST) return false
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, request.url))
                    } catch (e: ActivityNotFoundException) {
                        Log.w(TAG, "nothing can open ${request.url.scheme} links")
                    }
                    return true
                }

                override fun onPageFinished(view: WebView, url: String) {
                    deliverSharedPhoto(intent)
                }
            }
            webChromeClient = object : WebChromeClient() {
                // In debug builds, the interface's console goes to Logcat, so problems on a phone can be seen from a computer.
                override fun onConsoleMessage(message: ConsoleMessage): Boolean {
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
                    try {
                        pickPhoto.launch("image/*")
                    } catch (e: ActivityNotFoundException) {
                        // No photo picker on this device or profile.
                        fileChooser = null
                        callback.onReceiveValue(null)
                    }
                    return true
                }
            }
            addJavascriptInterface(Bridge(), "NumberLensAndroid")
        }

        // The app's own screens are Compose (Screens.kt). The shared page sits inside them, on the answer screen only.
        setContent {
            NumberLensApp(
                state = ui,
                // The answer screen shows once there is something on it: an answer, or a question the page is asking.
                showAnswer = wantAnswer && (ui.started || ui.overlay),
                web = web,
                // Made once: the screens are not redrawn because a new set of callbacks was handed to them.
                actions = remember {
                    Actions(
                        // Opening the camera is not yet an answer: only a photo that comes back is. Cancel returns to where you were.
                        camera = { openCameraScreen() },
                        readText = { wantAnswer = true; command("readText", it) },
                        example = { wantAnswer = true; command("example", it) },
                        openBill = { wantAnswer = true; command("openBill", it) },
                        paidBill = { command("paidBill", it) },
                        keepOnDevice = { command("keepOnDevice", it.toString()) },
                        download = { command("download") },
                        how = {
                            howFromHome = !(wantAnswer && (ui.started || ui.overlay))
                            wantAnswer = true
                            command("how")
                        },
                        home = { wantAnswer = false },
                    )
                },
            )
        }

        // Back closes whatever is open in the interface first (a dialog, counting aloud), then returns
        // from an answer to the home screen. Only from home does it leave the app.
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                web.evaluateJavascript("(window.__numberlens && window.__numberlens.back) ? window.__numberlens.back() : false") { handled ->
                    when {
                        handled == "true" -> Unit
                        // From an answer, Back goes to the home screen; from home it leaves the app.
                        wantAnswer && (ui.started || ui.overlay) -> wantAnswer = false
                        else -> moveTaskToBack(true)
                    }
                }
            }
        })

        web.loadUrl("https://$APP_HOST/index.html")
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        deliverSharedPhoto(intent)
    }

    override fun onDestroy() {
        destroyed = true
        tts?.shutdown()
        tts = null
        pendingCamera?.deny()
        web.removeJavascriptInterface("NumberLensAndroid")
        web.destroy()
        super.onDestroy()
    }

    // ---------- photos coming in from outside ----------

    /** A photo shared to the app from the gallery is handed to the interface as if it had just been taken. */
    private fun deliverSharedPhoto(intent: Intent?) {
        // Debug builds only: `--es debugPhoto name.jpg` reads a test photo from the app's own files folder,
        // so on-device photo reading can be exercised from a computer without tapping through the gallery.
        val debugName = if (BuildConfig.DEBUG) intent?.getStringExtra("debugPhoto") else null
        val shared = intent?.takeIf { it.action == Intent.ACTION_SEND && it.type?.startsWith("image/") == true }
            ?.let { @Suppress("DEPRECATION") it.getParcelableExtra<Uri>(Intent.EXTRA_STREAM) }
            // Any app can send this intent. Only a photo handed over through another app's content provider is opened:
            // a file path, or an address inside this app's own storage, would be read with this app's own access.
            ?.takeIf { it.scheme == ContentResolver.SCHEME_CONTENT && it.authority?.startsWith(packageName) != true }
        if (debugName == null && shared == null) return
        intent?.removeExtra("debugPhoto")
        intent?.action = null // deliver once

        if (debugName != null) debugPhotoName = File(debugName).name
        deliverPhoto {
            if (debugName != null) File(filesDir, File(debugName).name).inputStream()
            else contentResolver.openInputStream(shared!!)
        }
    }

    /**
     * Hand a photo to the interface to be read, exactly as if it had been taken there.
     * Turning it upright and shrinking it happen here, off the screen's thread.
     */
    private fun deliverPhoto(afterwards: () -> Unit = {}, open: () -> InputStream?) {
        wantAnswer = true
        lifecycleScope.launch {
            val jpeg = withContext(Dispatchers.IO) { runCatching { shrinkToJpeg(open = open) }.getOrNull() }
            if (jpeg == null) {
                Log.w(TAG, "the photo could not be opened")
                web.evaluateJavascript("window.__numberlens && window.__numberlens.photoFailed && window.__numberlens.photoFailed()", null)
            } else {
                // Debug builds only: keep the last photo so a read can be replayed and examined from a computer.
                if (BuildConfig.DEBUG) withContext(Dispatchers.IO) { runCatching { File(filesDir, "last-photo.jpg").writeBytes(jpeg) } }
                val data = withContext(Dispatchers.Default) { Base64.encodeToString(jpeg, Base64.NO_WRAP) }
                web.evaluateJavascript("window.__numberlens && window.__numberlens.sharedPhoto(${JSONObject.quote(data)}, \"image/jpeg\")", null)
            }
            afterwards()
        }
    }

    /**
     * A phone photo can be 50 megapixels. It is never loaded whole: its size is read first, then it is
     * decoded at a fraction of that size straight from the stream, turned the right way up (cameras
     * store the rotation separately), and re-encoded as JPEG.
     */
    private fun shrinkToJpeg(maxSide: Int = 2048, open: () -> InputStream?): ByteArray? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        // With inJustDecodeBounds the decode returns null by design and only fills in the size.
        val stream = open() ?: return null
        stream.use { BitmapFactory.decodeStream(it, null, bounds) }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= maxSide) sample *= 2
        val decoded = open()?.use { BitmapFactory.decodeStream(it, null, BitmapFactory.Options().apply { inSampleSize = sample }) } ?: return null
        val degrees = open()?.use { ExifInterface(it).rotationDegrees } ?: 0
        val upright = if (degrees == 0) decoded else {
            val turned = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, Matrix().apply { postRotate(degrees.toFloat()) }, true)
            decoded.recycle()
            turned
        }
        return ByteArrayOutputStream().use { out ->
            upright.compress(Bitmap.CompressFormat.JPEG, 90, out)
            upright.recycle()
            out.toByteArray()
        }
    }

    // ---------- models ----------

    private fun modeOf(name: String): InferenceMode = when (name) {
        "only_on_device" -> InferenceMode.ONLY_ON_DEVICE
        "prefer_in_cloud" -> InferenceMode.PREFER_IN_CLOUD
        "only_in_cloud" -> InferenceMode.ONLY_IN_CLOUD
        else -> InferenceMode.PREFER_ON_DEVICE
    }

    private fun cloudModel(): String = Firebase.remoteConfig.getString(KEY_CLOUD_MODEL).ifBlank { DEFAULT_CLOUD_MODEL }

    private fun model(modeName: String, option: OnDeviceModelOption): GenerativeModel {
        val cloud = cloudModel()
        return models.getOrPut("$modeName|$cloud|$option") {
            Firebase.ai(backend = GenerativeBackend.googleAI(), useLimitedUseAppCheckTokens = true).generativeModel(
                modelName = cloud,
                // For the cloud model. Low temperature: this is copying figures, not writing.
                generationConfig = generationConfig { temperature = 0f },
                // For the on-device model.
                onDeviceConfig = OnDeviceConfig(mode = modeOf(modeName), temperature = 0f, maxOutputTokens = 512, modelOption = option),
            )
        }
    }

    private suspend fun statusOf(option: OnDeviceModelOption): OnDeviceModelStatus =
        runCatching { model("only_on_device", option).onDeviceExtension?.checkStatus() }.getOrNull() ?: OnDeviceModelStatus.UNAVAILABLE

    /**
     * Which on-device model to use, and whether it is ready.
     *
     * Gemini Nano 4 (PREVIEW) is preferred. But a model that is ready beats one that is not:
     * if Nano 4 still needs downloading and the phone's released model (STABLE) is already there,
     * the released one is used now. The choice is only fixed once the chosen model is ready, so a
     * phone that gains Nano 4 later picks it up on the next start.
     */
    private suspend fun deviceStatus(): Pair<OnDeviceModelOption, OnDeviceModelStatus> {
        readyOption?.let { return it to statusOf(it) }
        val preview = statusOf(OnDeviceModelOption.PREVIEW)
        if (preview == OnDeviceModelStatus.AVAILABLE) {
            readyOption = OnDeviceModelOption.PREVIEW
            return OnDeviceModelOption.PREVIEW to preview
        }
        val stable = statusOf(OnDeviceModelOption.STABLE)
        if (stable == OnDeviceModelStatus.AVAILABLE) {
            readyOption = OnDeviceModelOption.STABLE
            return OnDeviceModelOption.STABLE to stable
        }
        // Neither is ready. Offer the better one that can be had.
        return if (preview != OnDeviceModelStatus.UNAVAILABLE) OnDeviceModelOption.PREVIEW to preview else OnDeviceModelOption.STABLE to stable
    }

    private fun statusName(status: OnDeviceModelStatus): String = when (status) {
        OnDeviceModelStatus.AVAILABLE -> "available"
        OnDeviceModelStatus.DOWNLOADABLE -> "downloadable"
        OnDeviceModelStatus.DOWNLOADING -> "downloading"
        else -> "unavailable"
    }

    /** Turn a failure into a short reason the interface knows how to explain. */
    private fun reason(e: Throwable): String {
        val message = e.message.orEmpty()
        return when {
            e is FirebaseAIOnDeviceNotAvailableException -> "device_missing"
            // AICore only runs for the app on screen (its ErrorCode 30).
            "Background usage" in message || "ErrorCode 30" in message -> "not_foreground"
            "BUSY" in message || "QUOTA" in message -> "busy"
            else -> message.replace('\n', ' ').take(200).ifBlank { e.javaClass.simpleName }
        }
    }

    // ---------- the bridge the shared interface calls ----------

    /** Answer one call from the interface. Always called exactly once per id, so nothing waits forever. */
    private fun settle(id: String, value: JSONObject) {
        if (destroyed) return
        web.post { if (!destroyed) web.evaluateJavascript("window.__numberlens.settle(${JSONObject.quote(id)}, $value)", null) }
    }

    private inner class Bridge {

        /** Open the native camera screen. The photo, if one is taken or chosen, arrives through sharedPhoto. */
        @JavascriptInterface
        fun openCamera() {
            runOnUiThread { openCameraScreen() }
        }

        /** The shared code says what the native screens should show now. */
        @JavascriptInterface
        fun state(json: String) {
            val next = runCatching { UiState.parse(json) }.getOrNull() ?: return
            runOnUiThread {
                if (destroyed) return@runOnUiThread
                // The page has just closed "How it works", and it was opened from home: go back there.
                if (howFromHome && ui.overlay && !next.overlay) { howFromHome = false; wantAnswer = false }
                ui = next
            }
        }

        @JavascriptInterface
        fun config(id: String) {
            lifecycleScope.launch {
                // Give Remote Config a moment on a fresh install; the defaults are used if it is not back in time.
                withTimeoutOrNull(2500) { configSettled.await() }
                settle(id, JSONObject()
                    .put(KEY_CLOUD_MODEL, cloudModel())
                    .put(KEY_CLOUD_PHOTO, Firebase.remoteConfig.getString(KEY_CLOUD_PHOTO).ifBlank { "true" }))
            }
        }

        @JavascriptInterface
        fun status(id: String) {
            lifecycleScope.launch {
                val reply = JSONObject()
                try {
                    val (option, status) = deviceStatus()
                    val name = if (status == OnDeviceModelStatus.AVAILABLE) {
                        runCatching { model("only_on_device", option).onDeviceExtension?.getModelName() }.getOrNull()
                    } else null
                    Log.i(TAG, "on-device status=${statusName(status)} option=$option model=$name")
                    reply.put("status", statusName(status)).put("model", name ?: JSONObject.NULL)
                } catch (e: Exception) {
                    reply.put("status", "unavailable").put("model", JSONObject.NULL)
                }
                settle(id, reply)
            }
        }

        @JavascriptInterface
        fun download(id: String) {
            lifecycleScope.launch {
                var failed: String? = null
                try {
                    val (option, _) = deviceStatus()
                    val ext = model("only_on_device", option).onDeviceExtension ?: throw IllegalStateException("no on-device model on this phone")
                    var total = 0L
                    // Collecting the flow is what starts the download.
                    ext.download().collect { step ->
                        when (step) {
                            is DownloadStatus.DownloadStarted -> total = step.bytesToDownload
                            is DownloadStatus.DownloadInProgress -> if (total > 0) {
                                val fraction = (step.totalBytesDownloaded.toDouble() / total).coerceIn(0.0, 1.0)
                                web.post { web.evaluateJavascript("window.__numberlens.progress(${JSONObject.quote(id)}, $fraction)", null) }
                            }
                            is DownloadStatus.DownloadFailed -> failed = reason(step.exception)
                            else -> Unit
                        }
                    }
                    if (failed == null) runCatching { ext.warmUp() }
                } catch (e: Exception) {
                    Log.e(TAG, "download failed", e)
                    failed = reason(e)
                }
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
                    val prompt = request.getString("prompt")
                    val image = request.optString("imageBase64").takeIf { it.isNotBlank() && it != "null" }
                    Log.i(TAG, "read asked mode=$modeName image=${image != null} promptChars=${prompt.length}")

                    // An on-device-only read is a privacy promise. If the phone cannot keep it, say so
                    // before anything is attempted, so nothing can leave by a fallback.
                    val (option, status) = deviceStatus()
                    if (modeName == "only_on_device" && status != OnDeviceModelStatus.AVAILABLE) {
                        Log.w(TAG, "on-device required but not available; nothing sent")
                        settle(id, reply.put("ok", false).put("error", "device_missing"))
                        return@launch
                    }

                    val bitmap: Bitmap? = image?.let {
                        withContext(Dispatchers.Default) {
                            val bytes = Base64.decode(it, Base64.DEFAULT)
                            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                        }
                    }
                    // A photo was sent but could not be decoded. Never read "the photo" without one.
                    if (image != null && bitmap == null) {
                        settle(id, reply.put("ok", false).put("error", "photo_unreadable"))
                        return@launch
                    }

                    val request2 = content {
                        // On-device takes one image, and text is required alongside it.
                        if (bitmap != null) image(bitmap)
                        text(prompt)
                    }
                    val generative = model(modeName, option)
                    // Constrained to the schema generated from Reading, on-device and in the cloud alike.
                    // If a path cannot take a schema, fall back to plain generation: the shared code
                    // validates every field either way.
                    val (text, source) = try {
                        val structured = generative.generateObject(Reading.firebaseAISchema(), request2)
                        // The typed result is turned back into JSON for the shared code, which checks every field.
                        val json = structured.getObject()?.let { READING_JSON.encodeToString(Reading.serializer(), it) }
                            ?: structured.response.text.orEmpty()
                        if (json.isBlank()) throw IllegalStateException("empty structured result")
                        json to structured.response.inferenceSource
                    } catch (e: FirebaseAIOnDeviceNotAvailableException) {
                        throw e
                    } catch (e: Exception) {
                        // Only an on-device-only read may fall back to plain generation (an older on-device
                        // model may not take a schema). Any read that can reach the cloud keeps its schema or fails.
                        if (modeName != "only_on_device" || reason(e) == "not_foreground" || reason(e) == "busy") throw e
                        Log.w(TAG, "structured output failed on-device (${reason(e)}); retrying unstructured")
                        val plain = generative.generateContent(request2)
                        plain.text.orEmpty() to plain.inferenceSource
                    }
                    val onDevice = source == InferenceSource.ON_DEVICE
                    Log.i(TAG, "read mode=$modeName image=${bitmap != null} served=${if (onDevice) "device" else "cloud"} chars=${text.length}")
                    // Debug builds only: the raw answer goes to Logcat, so a read that went wrong on a phone can be examined.
                    if (BuildConfig.DEBUG) {
                        Log.i(TAG, "RAW|${debugPhotoName ?: "live"}|${if (onDevice) "device" else "cloud"}|${text.replace('\n', ' ')}")
                        debugPhotoName = null
                    }
                    reply.put("ok", true).put("text", text).put("source", if (onDevice) "device" else "cloud")
                } catch (e: Exception) {
                    Log.e(TAG, "read failed", e)
                    if (BuildConfig.DEBUG) debugPhotoName?.let { Log.i(TAG, "RAW|$it|error|${reason(e)}"); debugPhotoName = null }
                    reply.put("ok", false).put("error", reason(e))
                }
                settle(id, reply)
            }
        }

        /** Speak with Android's own voice. Settles when the words have been said (or could not be). */
        @JavascriptInterface
        fun speak(id: String, text: String, rate: Double) {
            val engine = tts
            if (engine == null || !ttsReady) { settle(id, JSONObject().put("ok", false).put("error", "no_voice")); return }
            engine.setSpeechRate(rate.toFloat().coerceIn(0.5f, 1.5f))
            if (engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, id) != TextToSpeech.SUCCESS) settle(id, JSONObject().put("ok", false))
        }

        @JavascriptInterface
        fun stopSpeaking() {
            tts?.stop()
        }
    }

    private companion object {
        const val TAG = "NumberLens"
        /** Fields the model left out stay left out, exactly as on the web. */
        val READING_JSON = Json { encodeDefaults = false; explicitNulls = false }
        const val APP_HOST = "appassets.androidplatform.net"
        const val KEY_CLOUD_MODEL = "cloud_model"
        const val KEY_CLOUD_PHOTO = "cloud_photo_enabled"
        const val DEFAULT_CLOUD_MODEL = "gemini-3.5-flash-lite"
    }
}
