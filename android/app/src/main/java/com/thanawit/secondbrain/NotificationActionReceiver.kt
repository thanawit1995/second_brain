package com.thanawit.secondbrain

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationManagerCompat

class NotificationActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ClinicReminderScheduler.ACTION_NO_OT) return
        val slotId = intent.getIntExtra(ClinicReminderScheduler.EXTRA_SLOT_ID, -1)
        if (slotId != -1) {
            NotificationManagerCompat.from(context).cancel(slotId)
        }
        val launch = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK
            putExtra(ClinicReminderScheduler.EXTRA_DEEP_LINK_HASH, "#clinic?log=today&ot_none=1")
        }
        context.startActivity(launch)
    }
}
