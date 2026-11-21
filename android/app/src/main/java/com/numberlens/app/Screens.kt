package com.numberlens.app

import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import org.json.JSONObject

/**
 * The app's own screens, in Jetpack Compose.
 *
 * Home, the saved-bills list, the camera and the top bar are native. The answer itself, with its
 * countable picture, is the one part shown from the code shared with the web app: the arithmetic,
 * the checks on what the model read and the pictures exist once and are tested once.
 */

// The same paper, ink and cobalt as the web app, so the two halves read as one.
private val Paper = Color(0xFFF7F3EA)
private val Card = Color(0xFFFFFDF8)
private val Ink = Color(0xFF16181D)
private val Ink2 = Color(0xFF454A54)
private val Ink3 = Color(0xFF5B616C)
private val Line = Color(0xFFDDD6C6)
private val LineStrong = Color(0xFFBDB5A2)
private val Go = Color(0xFF1D4ED8)
private val Warn = Color(0xFFB45309)
private val WarnSoft = Color(0xFFFBE9D2)

private val Colors = lightColorScheme(
    primary = Ink, onPrimary = Color.White, secondary = Go, onSecondary = Color.White,
    background = Paper, onBackground = Ink, surface = Card, onSurface = Ink, onSurfaceVariant = Ink2,
    outline = LineStrong, outlineVariant = Line, error = Warn,
)

data class BillRow(val id: String, val label: String, val amount: String, val due: String, val days: Int?)
data class ExampleRow(val kind: String, val title: String, val hint: String)

/** What the shared code last said the native screens should show. */
data class UiState(
    val loaded: Boolean = false,
    val started: Boolean = false,
    val keepOnDevice: Boolean = false,
    val deviceReady: Boolean = false,
    val device: String = "unavailable",
    val download: Float? = null,
    val downloadError: Boolean = false,
    val overlay: Boolean = false,
    val reading: String? = null,
    val failed: String? = null,
    val examples: List<ExampleRow> = emptyList(),
    val bills: List<BillRow> = emptyList(),
) {
    companion object {
        fun parse(json: String): UiState {
            val o = JSONObject(json)
            fun text(key: String) = if (o.isNull(key)) null else o.optString(key).ifBlank { null }
            val examples = o.optJSONArray("examples")
            val bills = o.optJSONArray("bills")
            return UiState(
                loaded = true,
                started = o.optBoolean("started"),
                keepOnDevice = o.optBoolean("keepOnDevice"),
                deviceReady = o.optBoolean("deviceReady"),
                device = o.optString("device", "unavailable"),
                download = if (o.isNull("download")) null else o.optDouble("download").toFloat(),
                downloadError = o.optBoolean("downloadError"),
                overlay = o.optBoolean("overlay"),
                reading = text("reading"),
                failed = text("failed"),
                examples = List(examples?.length() ?: 0) { i -> examples!!.getJSONObject(i).let { ExampleRow(it.optString("kind"), it.optString("title"), it.optString("hint")) } },
                bills = List(bills?.length() ?: 0) { i ->
                    bills!!.getJSONObject(i).let { BillRow(it.optString("id"), it.optString("label"), it.optString("amount"), it.optString("when"), if (it.isNull("days")) null else it.optInt("days")) }
                },
            )
        }
    }
}

/** Everything a tap on a native screen can ask for. */
class Actions(
    val camera: () -> Unit,
    val readText: (String) -> Unit,
    val example: (String) -> Unit,
    val openBill: (String) -> Unit,
    val paidBill: (String) -> Unit,
    val keepOnDevice: (Boolean) -> Unit,
    val download: () -> Unit,
    val how: () -> Unit,
    val home: () -> Unit,
)

@Composable
fun NumberLensApp(state: UiState, showAnswer: Boolean, web: WebView, actions: Actions) {
    MaterialTheme(colorScheme = Colors) {
        Box(Modifier.fillMaxSize().background(Paper).windowInsetsPadding(WindowInsets.safeDrawing)) {
            Column(Modifier.fillMaxSize()) {
                AnswerBar(actions)
                // The answer and its picture. Kept alive under the home screen so a read can start from there.
                AndroidView(
                    // A WebView whose layout says "wrap content" reports a viewport height of zero to the page,
                    // which collapses anything sized in vh (the dialogs). It must be told it fills its parent.
                    factory = { web.apply { layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT) } },
                    modifier = Modifier.fillMaxSize(),
                    // While home is on top, a screen reader must not wander into the page behind it.
                    update = { it.importantForAccessibility = if (showAnswer) View.IMPORTANT_FOR_ACCESSIBILITY_YES else View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS },
                )
            }
            if (!showAnswer) Surface(Modifier.fillMaxSize(), color = Paper) { Home(state, actions) }
        }
    }
}

@Composable
private fun AnswerBar(actions: Actions) {
    Row(Modifier.fillMaxWidth().height(56.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = actions.home) { Icon(painterResource(R.drawable.ic_back), contentDescription = "Back to the start", tint = Ink) }
        Text("NumberLens", fontWeight = FontWeight.Bold, fontSize = 18.sp, color = Ink, modifier = Modifier.weight(1f))
        TextButton(onClick = actions.how) { Text("How it works", color = Go, fontWeight = FontWeight.SemiBold) }
        IconButton(onClick = actions.camera) { Icon(painterResource(R.drawable.ic_camera), contentDescription = "Take another photo", tint = Ink) }
    }
}

@Composable
private fun Home(state: UiState, actions: Actions) {
    Column(
        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("NumberLens", fontWeight = FontWeight.Bold, fontSize = 18.sp, color = Ink, modifier = Modifier.weight(1f))
            TextButton(onClick = actions.how) { Text("How it works", color = Go, fontWeight = FontWeight.SemiBold) }
        }

        Text(
            "Show me a bill, a receipt or a price tag.",
            fontSize = 32.sp, lineHeight = 36.sp, fontWeight = FontWeight.ExtraBold, color = Ink,
            modifier = Modifier.semantics { heading() },
        )
        Text("I read the numbers and turn the answer into a picture you can count. Every sum is done by plain code, not AI.", fontSize = 18.sp, lineHeight = 26.sp, color = Ink2)

        Button(
            onClick = actions.camera, enabled = state.loaded && state.reading == null,
            modifier = Modifier.fillMaxWidth().height(64.dp), shape = RoundedCornerShape(10.dp),
            colors = ButtonDefaults.buttonColors(containerColor = Ink, contentColor = Color.White),
        ) {
            Icon(painterResource(R.drawable.ic_camera), contentDescription = null, modifier = Modifier.size(24.dp))
            Spacer(Modifier.width(10.dp))
            Text("Show it something", fontSize = 19.sp, fontWeight = FontWeight.Bold)
        }

        if (state.reading != null) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                CircularProgressIndicator(Modifier.size(22.dp), color = Go, strokeWidth = 3.dp)
                Text("${state.reading}…", fontSize = 17.sp, fontWeight = FontWeight.SemiBold, color = Ink)
            }
        }
        if (state.failed != null) {
            Text(state.failed, fontSize = 17.sp, lineHeight = 24.sp, fontWeight = FontWeight.SemiBold, color = Warn,
                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(WarnSoft).padding(14.dp))
        }

        TypeIt(enabled = state.loaded && state.reading == null, onRead = actions.readText)
        Privacy(state, actions)

        if (state.bills.isNotEmpty()) {
            Section("Your bills, kept on this phone only")
            state.bills.forEach { Bill(it, actions) }
        }

        if (state.examples.isNotEmpty()) {
            Section("Or start from an example")
            state.examples.chunked(2).forEach { pair ->
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    pair.forEach { Example(it, Modifier.weight(1f)) { actions.example(it.kind) } }
                    if (pair.size == 1) Spacer(Modifier.weight(1f))
                }
            }
        }

        Text("NumberLens is an aid, not advice. Check important amounts with someone you trust.", fontSize = 14.sp, lineHeight = 20.sp, color = Ink3)
    }
}

@Composable
private fun Section(title: String) {
    Text(title, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Ink2, modifier = Modifier.padding(top = 8.dp).semantics { heading() })
}

@Composable
private fun TypeIt(enabled: Boolean, onRead: (String) -> Unit) {
    var text by rememberSaveable { mutableStateOf("") }
    val keyboard = LocalSoftwareKeyboardController.current
    val send = { if (text.isNotBlank()) { keyboard?.hide(); onRead(text.trim()) } }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedTextField(
            value = text, onValueChange = { text = it }, enabled = enabled, singleLine = true,
            placeholder = { Text("or type it: Gas bill \$61.30 due 5 December", maxLines = 1, overflow = TextOverflow.Ellipsis, color = Ink3) },
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Go), keyboardActions = KeyboardActions(onGo = { send() }),
            shape = RoundedCornerShape(10.dp), modifier = Modifier.weight(1f),
            colors = OutlinedTextFieldDefaults.colors(focusedContainerColor = Card, unfocusedContainerColor = Card, focusedBorderColor = Ink, unfocusedBorderColor = LineStrong),
        )
        OutlinedButton(onClick = send, enabled = enabled && text.isNotBlank(), shape = RoundedCornerShape(10.dp), modifier = Modifier.height(56.dp), border = BorderStroke(1.5.dp, LineStrong)) {
            Text("Read", fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Ink)
        }
    }
}

/** Where things are read, and the one switch that decides it. */
@Composable
private fun Privacy(state: UiState, actions: Actions) {
    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Card).border(1.5.dp, Line, RoundedCornerShape(12.dp)).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Keep it on this phone", fontSize = 18.sp, fontWeight = FontWeight.Bold, color = Ink, modifier = Modifier.weight(1f))
            Switch(
                checked = state.keepOnDevice, enabled = state.deviceReady, onCheckedChange = actions.keepOnDevice,
                colors = SwitchDefaults.colors(checkedTrackColor = Go, checkedThumbColor = Color.White),
                modifier = Modifier.semantics { contentDescription = "Keep it on this phone" },
            )
        }
        Text(
            when {
                state.keepOnDevice && state.deviceReady -> "Private: what you show is read on this phone and never uploaded."
                state.deviceReady -> "Not private: reads use Google’s cloud, which is faster. Switch this on for bills and bank messages."
                else -> "This phone cannot read by itself. Text is read in Google’s cloud, and you are asked before any photo is sent."
            },
            fontSize = 16.sp, lineHeight = 23.sp, color = Ink2,
        )
        if (state.download != null) {
            Text("Getting the on-device reader. ${(state.download * 100).toInt()} out of 100 done.", fontSize = 16.sp, color = Ink)
            LinearProgressIndicator(progress = { state.download }, modifier = Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp)), color = Go, trackColor = Line)
        } else if (state.device == "downloadable") {
            TextButton(onClick = actions.download) { Text("Get the on-device reader", color = Go, fontWeight = FontWeight.SemiBold, fontSize = 16.sp) }
        }
        if (state.downloadError) Text("The on-device reader could not be downloaded. Check there is free space and a connection, then try again.", fontSize = 16.sp, color = Warn)
    }
}

/** One saved bill: what it is, how much, and the days left as a bar that empties. */
@Composable
private fun Bill(bill: BillRow, actions: Actions) {
    val late = (bill.days ?: 0) < 0
    Row(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(Card).border(1.5.dp, LineStrong, RoundedCornerShape(12.dp)).clickable { actions.openBill(bill.id) }.padding(start = 16.dp, top = 12.dp, bottom = 12.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.Bottom) {
                Text(bill.label, fontSize = 18.sp, fontWeight = FontWeight.Bold, color = Ink, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                Text(bill.amount, fontSize = 20.sp, fontWeight = FontWeight.ExtraBold, color = Ink)
            }
            // A month is a full bar. A late bill is a full bar in the warning colour, with the word beside it.
            val fill = if (bill.days == null) 0f else if (late) 1f else (bill.days / 30f).coerceIn(0.04f, 1f)
            Box(Modifier.fillMaxWidth().height(10.dp).clip(RoundedCornerShape(5.dp)).background(Line)) {
                Box(Modifier.fillMaxWidth(fill).height(10.dp).background(if (late) Warn else Go))
            }
            Text(bill.due.replaceFirstChar { it.uppercase() }, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = if (late) Warn else Ink2)
        }
        TextButton(onClick = { actions.paidBill(bill.id) }, modifier = Modifier.heightIn(min = 48.dp)) { Text("Paid", color = Go, fontWeight = FontWeight.Bold, fontSize = 16.sp) }
    }
}

@Composable
private fun Example(example: ExampleRow, modifier: Modifier, onClick: () -> Unit) {
    Column(
        modifier.heightIn(min = 84.dp).clip(RoundedCornerShape(10.dp)).background(Card).border(1.5.dp, LineStrong, RoundedCornerShape(10.dp)).clickable(onClick = onClick).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(example.title, fontSize = 17.sp, fontWeight = FontWeight.Bold, color = Ink)
        Text(example.hint, fontSize = 15.sp, lineHeight = 20.sp, color = Ink3)
    }
}
