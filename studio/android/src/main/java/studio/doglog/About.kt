package studio.doglog

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import org.json.JSONObject

@Composable
fun AboutLinks() {
    val assets = LocalContext.current.assets
    // Generated with the renderer, see `ios/about.ts`
    val about =
        remember(assets) { JSONObject(assets.open("about.json").bufferedReader().use { it.readText() }) }
    val uri = LocalUriHandler.current
    var open by remember { mutableStateOf(false) }
    Section("About")
    Item("About DogLog Studio") { open = true }
    Item("GitHub") { uri.openUri("https://github.com/jonahsnider/doglog") }
    Item("Made by Jonah Snider") { uri.openUri("https://jonahsnider.com") }
    SelectionContainer {
        Text(
            "DogLog Studio ${BuildConfig.VERSION_NAME}" +
                about.optString("commit").let { if (it.isEmpty()) "" else " ($it)" },
            Modifier.padding(16.dp),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
    if (open) AboutSheet(about) { open = false }
}

@Composable
private fun AboutSheet(about: JSONObject, dismiss: () -> Unit) {
    val muted = MaterialTheme.colorScheme.onSurfaceVariant
    EntrySheet(dismiss) {
        SelectionContainer {
            Column(
                Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(bottom = 16.dp)
            ) {
                Column(
                    Modifier.fillMaxWidth().padding(horizontal = 24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Image(
                        painterResource(R.drawable.studio),
                        null,
                        Modifier.size(72.dp).clip(MaterialTheme.shapes.large),
                    )
                    Text("DogLog Studio", style = MaterialTheme.typography.headlineSmall)
                    Text(about.getString("description"), color = muted, textAlign = TextAlign.Center)
                    Text("v${BuildConfig.VERSION_NAME}", color = muted)
                }
                Section("Thanks to")
                for (person in about.rows("thanks")) Item(
                    person.getString("name"),
                    person.getString("reason"),
                    action = null,
                )
                Text(
                    about.getString("copyright"),
                    Modifier.padding(16.dp),
                    style = MaterialTheme.typography.bodySmall,
                    color = muted,
                )
            }
        }
    }
}
