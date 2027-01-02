package com.thanawit.secondbrain

import android.Manifest
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

class ClinicReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val slotId = intent.getIntExtra(ClinicReminderScheduler.EXTRA_SLOT_ID, -1)
        val slot = ClinicReminderScheduler.SLOTS.find { it.id == slotId } ?: return

        // Always reschedule the next occurrence for this slot
        if (ClinicReminderScheduler.isEnabled(context)) {
            ClinicReminderScheduler.scheduleSlot(context, slot)
        } else {
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }

        ClinicReminderScheduler.ensureChannel(context)

        val openIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK
            putExtra(ClinicReminderScheduler.EXTRA_DEEP_LINK_HASH, slot.deepLinkHash)
        }
        val openPending = PendingIntent.getActivity(
            context,
            slot.id,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = NotificationCompat.Builder(context, ClinicReminderScheduler.CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_agenda)
            .setContentTitle(slot.title)
            .setContentText(slot.body)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(openPending)

        if (slot.hasNoOtAction) {
            val noOtIntent = Intent(context, NotificationActionReceiver::class.java).apply {
                action = ClinicReminderScheduler.ACTION_NO_OT
                putExtra(ClinicReminderScheduler.EXTRA_SLOT_ID, slot.id)
            }
            val noOtPending = PendingIntent.getBroadcast(
                context,
                slot.id + 500,
                noOtIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            builder.addAction(0, "ไม่มี OT", noOtPending)
        }

        NotificationManagerCompat.from(context).notify(slot.id, builder.build())
    }
}
