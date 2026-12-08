package app.kosh.agent

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/**
 * The ongoing notification that tells whoever holds the phone that Kosh is running and who receives
 * its data. It is shown whenever the device is enrolled. Kosh never hides itself.
 */
object StatusNotification {
    private const val CHANNEL = "kosh_status"
    private const val ID = 1

    fun createChannel(context: Context) {
        val ch = NotificationChannel(CHANNEL, context.getString(R.string.channel_status), NotificationManager.IMPORTANCE_LOW)
        ch.setShowBadge(false)
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(ch)
    }

    fun show(context: Context, store: TokenStore) {
        val e = store.load() ?: return cancel(context)
        if (android.os.Build.VERSION.SDK_INT >= 33 &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val shared = store.consents.mapNotNull { LABELS[it] }.joinToString(", ")
        val text = if (store.paused) context.getString(R.string.notif_paused, e.reportsTo)
                   else context.getString(R.string.notif_text, shared, e.reportsTo)
        val open = PendingIntent.getActivity(context, 0, Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val n = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_kosh)
            .setContentTitle(context.getString(R.string.notif_title))
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setOngoing(true)
            .setContentIntent(open)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
        NotificationManagerCompat.from(context).notify(ID, n)
    }

    fun cancel(context: Context) = NotificationManagerCompat.from(context).cancel(ID)

    private val LABELS = mapOf("health" to "device health", "apps" to "app list", "usage" to "app usage time")
}
