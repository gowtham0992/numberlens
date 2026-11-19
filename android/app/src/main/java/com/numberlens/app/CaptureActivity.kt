package com.numberlens.app

import android.Manifest
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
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
    private var capture: ImageCapture? = null
    private var taking = false

    /**
     * The screen stays upright, but people turn the phone sideways to photograph a wide receipt or a
     * screen. Follow how the phone is actually held, so the photo is saved the right way up.
     */
    private val tilt by lazy {
        object : OrientationEventListener(this) {
            override fun onOrientationChanged(degrees: Int) {
                if (degrees == ORIENTATION_UNKNOWN) return
                capture?.targetRotation = when (degrees) {
                    in 45 until 135 -> Surface.ROTATION_270
                    in 135 until 225 -> Surface.ROTATION_180
                    in 225 until 315 -> Surface.ROTATION_90
                    else -> Surface.ROTATION_0
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        if (tilt.canDetectOrientation()) tilt.enable()
    }

    override fun onPause() {
        tilt.disable()
        super.onPause()
    }

    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) startCamera() else showBlocked()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = Color.BLACK
        window.navigationBarColor = Color.BLACK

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
            text = "Fill the frame with one thing: one bill, one receipt, one price tag, or the one line of a departure board you want."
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

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) startCamera()
        else askCamera.launch(Manifest.permission.CAMERA)
    }

    private fun startCamera() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            val provider = runCatching { future.get() }.getOrNull() ?: return@addListener showBlocked()
            val previewUseCase = Preview.Builder().build().also { it.surfaceProvider = preview.surfaceProvider }
            // Small print on receipts matters more than speed here.
            val captureUseCase = ImageCapture.Builder().setCaptureMode(ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY).build()
            try {
                provider.unbindAll()
                provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, previewUseCase, captureUseCase)
                capture = captureUseCase
            } catch (e: Exception) {
                showBlocked()
            }
        }, ContextCompat.getMainExecutor(this))
    }

    private fun takePhoto() {
        val useCase = capture ?: return
        if (taking) return
        taking = true
        shutter.performHapticFeedback(HapticFeedbackConstants.CONFIRM)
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
                    setResult(RESULT_OK, intent.putExtra(EXTRA_PHOTO_PATH, file.absolutePath))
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

    private fun showBlocked() {
        shutter.isEnabled = false
        shutter.alpha = 0.4f
        message.text = "The camera is not available. You can choose a photo instead."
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
    }
}
