package studio.doglog

import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester

/** The robot to connect to. A blank value follows the team's default, which changes with the team. */
class RobotTarget(text: String, teamNumber: String) {
    private val team = teamNumber.takeIf { address(it) != null }

    /** What to save, so a team's default isn't copied into the setting */
    val saved = text.trim()
    val host = address(saved.ifEmpty { team.orEmpty() })
    val valid = saved.isEmpty() || host != null
    val placeholder = team ?: "581 or 10.5.81.2"
    val description = run {
        val status =
            when {
                host != null -> "Connect uses $host"
                saved.isEmpty() -> "Team number or IP address of the robot"
                else -> "Enter a team number or an IP address"
            }
        if (saved.isEmpty() || team == null) status else "$status. Clear to use team $team."
    }

    private fun address(value: String) = runCatching { robotAddress(value) }.getOrNull()
}

@Composable
fun RobotTargetField(
    text: String,
    change: (String) -> Unit,
    target: RobotTarget,
    modifier: Modifier = Modifier,
) {
    OutlinedTextField(
        text,
        change,
        modifier,
        singleLine = true,
        isError = !target.valid,
        label = { Text("Team number or IPv4 address") },
        placeholder = { Text(target.placeholder) },
        supportingText = { Text(target.description) },
    )
}

@Composable
fun ConnectDialog(s: Session) {
    var text by remember { mutableStateOf(s.target) }
    val target = RobotTarget(text, s.cloud.optString("teamNumber"))
    val focus = remember { FocusRequester() }
    val dismiss = { s.connecting = false }
    AlertDialog(
        onDismissRequest = dismiss,
        title = { Text(CONNECT) },
        text = {
            RobotTargetField(text, { text = it }, target, Modifier.focusRequester(focus))
            LaunchedEffect(Unit) { focus.requestFocus() }
        },
        confirmButton = {
            TextButton(
                {
                    dismiss()
                    s.saveTarget(target.saved)
                    s.connect(target.host!!)
                },
                ButtonDefaults.shapes(),
                enabled = target.host != null,
            ) {
                Text("Connect")
            }
        },
        dismissButton = { TextButton(dismiss, ButtonDefaults.shapes()) { Text("Cancel") } },
    )
}
