package app.kosh.agent

import android.app.Application

class KoshApp : Application() {
    override fun onCreate() {
        super.onCreate()
        StatusNotification.createChannel(this)
        val store = TokenStore(this)
        if (store.load() != null) {
            TelemetryWorker.schedule(this)
            StatusNotification.show(this, store)
        }
    }
}
