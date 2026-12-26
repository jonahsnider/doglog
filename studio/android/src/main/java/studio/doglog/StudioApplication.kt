package studio.doglog

import android.app.Application
import io.sentry.Sentry
import io.sentry.android.core.SentryAndroid
import io.sentry.protocol.User

class StudioApplication : Application() {
    override fun onCreate() {
        super.onCreate()
        if (BuildConfig.DEBUG) return
        SentryAndroid.init(this) { options ->
            options.dsn = "https://cc0e3a691d3ee00a449b2ee4ea3d55f3@o141130.ingest.us.sentry.io/4512455446495232"
            options.environment = "production"
            options.setTag("platform", "android")
            options.setBeforeBreadcrumb { _, _ -> null }
            options.setBeforeSend { event, _ ->
                event.request = null
                event.serverName = null
                event.exceptions?.forEach { it.value = null }
                event
            }
        }
    }
}

fun setCrashIdentity(userId: String?, teamId: String?) {
    Sentry.configureScope { scope ->
        scope.user = userId?.let { User().apply { id = it } }
        if (teamId == null) scope.removeTag("cloud.team_id")
        else scope.setTag("cloud.team_id", teamId)
    }
}
