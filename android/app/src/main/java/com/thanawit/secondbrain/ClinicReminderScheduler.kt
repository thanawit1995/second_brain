package com.thanawit.secondbrain

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import java.util.Calendar

data class ReminderSlot(
    val id: Int,
    val hour: Int,
    val minute: Int,
    val fridayOnly: Boolean,
    val title: String,
    val body: String,
    val deepLinkHash: String,
    val hasNoOtAction: Boolean = false
)

object ClinicReminderScheduler {
    const val CHANNEL_ID = "clinic_reminders"
    const val PREFS_NAME = "sb_reminders_prefs"
    const val KEY_ENABLED = "reminders_enabled"
    const val EXTRA_SLOT_ID = "extra_slot_id"
    const val EXTRA_DEEP_LINK_HASH = "extra_deep_link_hash"
    const val ACTION_NO_OT = "com.thanawit.secondbrain.ACTION_NO_OT"

    val SLOTS = listOf(
        ReminderSlot(
            id = 1001,
            hour = 12,
            minute = 15,
            fridayOnly = false,
            title = "🌅 บันทึกยอดคลินิกช่วงเช้า",
            body = "แตะเพื่อกรอกยอดผู้ป่วยรอบเช้าวันนี้",
            deepLinkHash = "#clinic?log=today&shift=am"
        ),
        ReminderSlot(
            id = 1002,
            hour = 16,
            minute = 30,
            fridayOnly = false,
            title = "🌇 บันทึกยอดคลินิกช่วงบ่าย",
            body = "แตะเพื่อกรอกยอดผู้ป่วยรอบบ่ายวันนี้",
            deepLinkHash = "#clinic?log=today&shift=pm"
        ),
        ReminderSlot(
            id = 1003,
            hour = 20,
            minute = 30,
            fridayOnly = false,
            title = "🌙 บันทึกยอดนอกเวลา (OT)",
            body = "มีคลินิกนอกเวลาวันนี้หรือไม่? แตะกรอกยอดหรือกดไม่มี OT",
            deepLinkHash = "#clinic?log=today&shift=ot",
            hasNoOtAction = true
        ),
        ReminderSlot(
            id = 1004,
            hour = 17,
            minute = 0,
            fridayOnly = true,
            title = "🔵 สรุป Weekly 3x3 ประจำสัปดาห์",
            body = "ทบทวน Bottlenecks, Systems Wins และ Next Actions สัปดาห์นี้",
            deepLinkHash = "#clinic?edit3x3=1"
        )
    )

    fun isEnabled(context: Context): Boolean {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getBoolean(KEY_ENABLED, true)
    }

    fun setEnabled(context: Context, enabled: Boolean) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_ENABLED, enabled)
            .apply()
        if (enabled) scheduleAll(context) else cancelAll(context)
    }

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val channel = NotificationChannel(
                CHANNEL_ID,
                context.getString(R.string.channel_clinic_name),
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = context.getString(R.string.channel_clinic_desc)
            }
            nm.createNotificationChannel(channel)
        }
    }

    fun scheduleAll(context: Context) {
        ensureChannel(context)
        if (!isEnabled(context)) return
        SLOTS.forEach { scheduleSlot(context, it) }
    }

    fun cancelAll(context: Context) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        SLOTS.forEach { slot ->
            val pi = buildReceiverPendingIntent(context, slot)
            am.cancel(pi)
        }
    }

    fun scheduleSlot(context: Context, slot: ReminderSlot) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val triggerAt = nextTriggerTimeMillis(slot)
        val pi = buildReceiverPendingIntent(context, slot)
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
    }

    private fun buildReceiverPendingIntent(context: Context, slot: ReminderSlot): PendingIntent {
        val intent = Intent(context, ClinicReminderReceiver::class.java).apply {
            putExtra(EXTRA_SLOT_ID, slot.id)
        }
        return PendingIntent.getBroadcast(
            context,
            slot.id,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun nextTriggerTimeMillis(slot: ReminderSlot): Long {
        val now = Calendar.getInstance()
        val cal = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, slot.hour)
            set(Calendar.MINUTE, slot.minute)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }
        if (!cal.after(now)) {
            cal.add(Calendar.DAY_OF_YEAR, 1)
        }
        while (true) {
            val dow = cal.get(Calendar.DAY_OF_WEEK)
            val isWeekday = dow in Calendar.MONDAY..Calendar.FRIDAY
            val match = if (slot.fridayOnly) dow == Calendar.FRIDAY else isWeekday
            if (match) break
            cal.add(Calendar.DAY_OF_YEAR, 1)
        }
        return cal.timeInMillis
    }
}
