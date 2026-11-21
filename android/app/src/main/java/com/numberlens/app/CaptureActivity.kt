package com.numberlens.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.HapticFeedbackConstants
import android.view.OrientationEventListener
import android.view.Surface
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.CameraState
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.io.File

/**
 * The native camera screen.
 *
 * A full-screen viewfinder with a frame to fill, one large shutter, and a way
 * to pick a photo instead. Tapping the shutter freezes the picture at once
 * (so a shaky hand does not blur it), then saves the full photo and hands it
 * back. The photo is not read here: [MainActivity] turns it upright, shrinks it
 * and passes it to the shared interface, which reads it with Firebase AI Logic.
 *
 * Result: RESULT_OK with [EXTRA_PHOTO_PATH], or [RESULT_CHOOSE] when the person
 * would rather pick a photo, or RESULT_CANCELED.
 */
class CaptureActivity : ComponentActivity() {

    private lateinit var preview: PreviewView
    private lateinit var frozen: ImageView
    private lateinit var shutter: View
    private lateinit var message: TextView
    private lateinit var settings: View
    private var capture: ImageCapture? = null
    private var taking = false
    private var blocked = false

    /** How the phone is held, kept from the moment the screen opens so it is right even before the camera is ready. */
    private var rotation = Surface.ROTATION_0

    /**
     * The screen stays upright, but people turn the phone sideways to photograph a wide receipt or a
     * screen. Follow how the phone is actually held, so the photo is saved the right way up.
     */
    private val tilt by lazy {
        object : OrientationEventListener(this) {
            override fun onOrientationChanged(degrees: Int) {
                if (degrees == ORIENTATION_UNKNOWN) return
                rotation = when (degrees) {
                    in 45 until 135 -> Surface.ROTATION_270
                    in 135 until 225 -> Surface.ROTATION_180
                    in 225 until 315 -> Surface.ROTATION_90
                    else -> Surface.ROTATION_0
                }
                capture?.targetRotation = rotation
            }
        }
    }

    override fun onResume() {
        super.onResume()
        if (tilt.canDetectOrientation()) tilt.enable()
        // Coming back from Settings with the camera now allowed: start it without another tap.
        if (capture == null && blocked && hasCamera()) startCamera()
    }

    private fun hasCamera() = ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

    override fun onPause() {
        tilt.disable()
        super.onPause()
    }

    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) startCamera() else showBlocked(DENIED, offerSettings = true)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.BLACK
        window.navigationBarColor = Color.BLACK
        // A photo left behind by a run that was cut short is cleared the next time the camera opens.
        cacheDir.listFiles { f -> f.name.startsWith("capture-") && f.lastModified() < System.currentTimeMillis() - 10 * 60_000 }?.forEach { it.delete() }

        preview = PreviewView(this).apply {
            scaleType = PreviewView.ScaleType.FILL_CENTER
            implementationMode = PreviewView.ImplementationMode.COMPATIBLE // so the frame can be frozen as a bitmap
            contentDescription = "Camera view"
        }
        frozen = ImageView(this).apply { scaleType = ImageView.ScaleType.CENTER_CROP; visibility = View.GONE }

        // The frame to fill: a bright outline with the rest of the view dimmed.
        val guide = View(this).apply {
            background = GradientDrawable().apply {
                setColor(Color.TRANSPARENT)
                setStroke(dp(3), Color.WHITE)
                cornerRadius = dp(16).toFloat()
            }
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        }

        message = TextView(this).apply {
            text = READY
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
            gravity = Gravity.CENTER
            setPadding(dp(24), dp(16), dp(24), dp(16))
            setBackgroundColor(Color.argb(150, 0, 0, 0))
        }

        shutter = FrameLayout(this).apply {
            background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(Color.WHITE); setStroke(dp(5), Color.parseColor("#16181D")) }
            addView(View(context).apply {
                background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(Color.parseColor("#B45309")) }
            }, FrameLayout.LayoutParams(dp(62), dp(62), Gravity.CENTER))
            contentDescription = "Take the photo"
            isClickable = true
            isFocusable = true
            setOnClickListener { takePhoto() }
        }

        val choose = pill("Choose a photo") { setResult(RESULT_CHOOSE); finish() }
        // Shown only when the camera has been refused: Android will not ask again, so this is the way back.
        settings = pill("Open Settings") {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null)))
        }.apply { visibility = View.GONE; setPadding(dp(28), 0, dp(28), 0) }
        val cancel = pill("Cancel") { setResult(RESULT_CANCELED); finish() }

        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(20), dp(20), dp(20), dp(28))
            setBackgroundColor(Color.BLACK)
            addView(choose, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
            addView(shutter, LinearLayout.LayoutParams(dp(86), dp(86)).apply { marginStart = dp(16); marginEnd = dp(16) })
            addView(cancel, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
        }

        val stage = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
            addView(preview, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            addView(frozen, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            addView(guide, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT).apply { setMargins(dp(28), dp(96), dp(28), dp(28)) })
            addView(message, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, Gravity.TOP))
            addView(settings, FrameLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT, Gravity.CENTER))
        }

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.BLACK)
            addView(stage, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))
            addView(bar, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }
        setContentView(root)

        if (hasCamera()) startCamera() else askCamera.launch(Manifest.permission.CAMERA)
    }

    private fun startCamera() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            // The screen may have been closed while the camera was still being found.
            if (isFinishing || isDestroyed) return@addListener
            val provider = runCatching { future.get() }.getOrNull() ?: return@addListener showBlocked(UNAVAILABLE)
            val previewUseCase = Preview.Builder().build().also { it.surfaceProvider = preview.surfaceProvider }
            // Small print on receipts matters more than speed here.
            val captureUseCase = ImageCapture.Builder().setCaptureMode(ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY).setTargetRotation(rotation).build()
            try {
                provider.unbindAll()
                val camera = provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, previewUseCase, captureUseCase)
                capture = captureUseCase
                showReady()
                // Another app holding the camera leaves a black view: say so instead of offering a shutter that cannot work.
                camera.cameraInfo.cameraState.observe(this) { state ->
                    val error = state.error
                    if (error != null) {
                        val inUse = error.code == CameraState.ERROR_CAMERA_IN_USE || error.code == CameraState.ERROR_MAX_CAMERAS_IN_USE
                        showBlocked(if (inUse) IN_USE else UNAVAILABLE)
                    } else if (state.type == CameraState.Type.OPEN && blocked && !taking) {
                        showReady()
                    }
                }
            } catch (e: Exception) {
                showBlocked(UNAVAILABLE)
            }
        }, ContextCompat.getMainExecutor(this))
    }

    private fun takePhoto() {
        val useCase = capture ?: return
        if (taking) return
        taking = true
        // CONFIRM only exists from Android 11; older phones get the ordinary key tap.
        shutter.performHapticFeedback(if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY)
        // Freeze what was on screen the moment the shutter was pressed.
        preview.bitmap?.let { frozen.setImageBitmap(it); frozen.visibility = View.VISIBLE }
        message.text = "Got it. Opening…"
        shutter.isEnabled = false

        val file = File(cacheDir, "capture-${System.currentTimeMillis()}.jpg")
        useCase.takePicture(
            ImageCapture.OutputFileOptions.Builder(file).build(),
            ContextCompat.getMainExecutor(this),
            object : ImageCapture.OnImageSavedCallback {
                override fun onImageSaved(output: ImageCapture.OutputFileResults) {
                    setResult(RESULT_OK, Intent().putExtra(EXTRA_PHOTO_PATH, file.absolutePath))
                    finish()
                }

                override fun onError(e: ImageCaptureException) {
                    taking = false
                    shutter.isEnabled = true
                    frozen.visibility = View.GONE
                    message.text = "The photo could not be taken. Try again, or choose a photo."
                }
            },
        )
    }

    private fun showBlocked(why: String, offerSettings: Boolean = false) {
        blocked = true
        shutter.isEnabled = false
        shutter.alpha = 0.4f
        message.text = why
        settings.visibility = if (offerSettings) View.VISIBLE else View.GONE
    }

    private fun showReady() {
        blocked = false
        shutter.isEnabled = true
        shutter.alpha = 1f
        message.text = READY
        settings.visibility = View.GONE
    }

    private fun pill(label: String, onClick: () -> Unit) = TextView(this).apply {
        text = label
        setTextColor(Color.WHITE)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
        gravity = Gravity.CENTER
        minHeight = dp(52)
        setPadding(dp(12), 0, dp(12), 0)
        background = GradientDrawable().apply { cornerRadius = dp(26).toFloat(); setStroke(dp(2), Color.argb(170, 255, 255, 255)) }
        isClickable = true
        isFocusable = true
        setOnClickListener { onClick() }
    }

    private fun dp(value: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()

    companion object {
        const val EXTRA_PHOTO_PATH = "photoPath"
        const val RESULT_CHOOSE = RESULT_FIRST_USER + 1
        private const val READY = "Fill the frame with one thing: one bill, one receipt, one price tag, or the one line of a departure board you want."
        private const val DENIED = "NumberLens is not allowed to use the camera. You can allow it in Settings, or choose a photo instead."
        private const val IN_USE = "Another app is using the camera. Close it and come back, or choose a photo instead."
        private const val UNAVAILABLE = "The camera is not available. You can choose a photo instead."
    }
}
