package ai.dialwise.sdk

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Dialwise Android Kotlin SDK (v0.1.0 - Local Unpublished Package).
 * Authenticate using short-lived session tokens minted by your own backend.
 */
class DialwiseVoiceClient(
    private val baseUrl: String,
    private val sessionId: String,
    private val sessionToken: String
) {
    suspend fun sendMessage(text: String): String = withContext(Dispatchers.IO) {
        val url = URL("${baseUrl.trimEnd('/')}/api/v1/voice/sessions/$sessionId/message")
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Authorization", "Bearer $sessionToken")
        }
        val payload = JSONObject().put("text", text).toString()
        conn.outputStream.use { it.write(payload.toByteArray(Charsets.UTF_8)) }
        val responseBody = conn.inputStream.bufferedReader().use { it.readText() }
        JSONObject(responseBody).optString("reply", "")
    }
}
