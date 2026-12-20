package com.fitnesshealth.healthconnectplus

import android.content.Context
import android.content.pm.ApplicationInfo
import androidx.activity.ComponentActivity
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.metadata.DataOrigin
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.time.TimeRangeFilter
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.Period
import java.time.ZoneId
import java.util.UUID

class HealthConnectPlusModule : Module() {
  private var pendingPromise: Promise? = null
  private var pendingPermissions: Set<String> = emptySet()
  private val permissionContract = PermissionController.createRequestPermissionResultContract()

  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun isDebuggable(): Boolean {
    return try {
      (context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
    } catch (e: Exception) {
      false
    }
  }

  private fun permissionsToRequest(): Set<String> {
    val permissions = mutableSetOf(HealthPermission.getReadPermission(StepsRecord::class))
    if (isDebuggable()) {
      permissions.add(HealthPermission.getWritePermission(StepsRecord::class))
    }
    return permissions
  }

  private fun client(): HealthConnectClient = HealthConnectClient.getOrCreate(context)

  override fun definition() = ModuleDefinition {
    Name("HealthConnectPlus")

    Function("isAvailable") {
      try {
        HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_AVAILABLE
      } catch (e: Exception) {
        false
      }
    }

    AsyncFunction("hasStepsPermission") { promise: Promise ->
      appContext.backgroundCoroutineScope.launch {
        try {
          val granted = client().permissionController.getGrantedPermissions()
          promise.resolve(granted.contains(HealthPermission.getReadPermission(StepsRecord::class)))
        } catch (e: Exception) {
          promise.resolve(false)
        }
      }
    }

    AsyncFunction("requestStepsPermission") { promise: Promise ->
      if (pendingPromise != null) {
        promise.resolve(false)
        return@AsyncFunction
      }
      val activity = appContext.throwingActivity as? ComponentActivity
      if (activity == null) {
        promise.resolve(false)
        return@AsyncFunction
      }
      pendingPromise = promise
      pendingPermissions = permissionsToRequest()
      appContext.mainQueue.launch {
        try {
          val key = "health-connect-steps-${UUID.randomUUID()}"
          val launcher = activity.activityResultRegistry.register(key, permissionContract) { granted ->
            val pending = pendingPromise
            pendingPromise = null
            pending?.resolve(granted.contains(HealthPermission.getReadPermission(StepsRecord::class)))
          }
          launcher.launch(pendingPermissions)
        } catch (e: Exception) {
          pendingPromise = null
          promise.resolve(false)
        }
      }
    }

    AsyncFunction("readDailySteps") Coroutine { startDate: String, endDate: String, samsungOnly: Boolean ->
      // Aggregate on Health Connect so overlapping phone/watch records are deduplicated
      // using the user's source priorities. Daily buckets stay on local calendar dates.
      // Let failures reject the promise so JS never mistakes a read error for an empty day.
      val result = JSONArray()
      val zone = ZoneId.systemDefault()
      val origins = if (samsungOnly) setOf(DataOrigin("com.sec.android.app.shealth")) else emptySet()
      // A period slicer requires a LocalDateTime range; Instant ranges only work with duration requests.
      val start = LocalDate.parse(startDate).atStartOfDay()
      val end = LocalDate.parse(endDate).plusDays(1).atStartOfDay()
      val buckets = client().aggregateGroupByPeriod(
        AggregateGroupByPeriodRequest(
          metrics = setOf(StepsRecord.COUNT_TOTAL),
          timeRangeFilter = TimeRangeFilter.between(start, end),
          timeRangeSlicer = Period.ofDays(1),
          dataOriginFilter = origins
        )
      )
      for (bucket in buckets) {
        val total = bucket.result[StepsRecord.COUNT_TOTAL] ?: continue
        val date = bucket.startTime.atZone(zone).toLocalDate().toString()
        result.put(JSONObject().put("date", date).put("count", total))
      }
      result.toString()
    }

    AsyncFunction("seedTestSteps") Coroutine { entriesJson: String ->
      if (!isDebuggable()) {
        return@Coroutine false
      }
      try {
        val health = client()
        val array = JSONArray(entriesJson)
        val records = mutableListOf<StepsRecord>()
        val zone = ZoneId.systemDefault()
        for (i in 0 until array.length()) {
          val obj = array.getJSONObject(i)
          val day = LocalDate.parse(obj.getString("date"))
          val count = obj.getLong("count")
          val start = day.atStartOfDay(zone).toInstant()
          val end = day.plusDays(1).atStartOfDay(zone).toInstant()
          val offset = zone.rules.getOffset(start)
          val metadata = Metadata.manualEntryWithId("slopfit-test-${day}")
          records.add(
            StepsRecord(
              count = count,
              startTime = start,
              endTime = end,
              startZoneOffset = offset,
              endZoneOffset = offset,
              metadata = metadata,
            )
          )
        }
        if (records.isNotEmpty()) {
          health.insertRecords(records)
        }
        true
      } catch (e: Exception) {
        false
      }
    }
  }
}
