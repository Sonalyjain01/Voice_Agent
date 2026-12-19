/// dialwise_flutter (v0.1.0 - Local Unpublished Package)
/// Connects existing Flutter mobile apps to Dialwise AI Voice Agents via short-lived backend tokens.
import 'dart:convert';
import 'package:http/http.dart' as http;

class DialwiseVoiceSession {
  final String baseUrl;
  final String sessionId;
  final String sessionToken;

  DialwiseVoiceSession({
    required this.baseUrl,
    required this.sessionId,
    required this.sessionToken,
  });

  Future<String> sendMessage(String text) async {
    final uri = Uri.parse('${baseUrl.replaceAll(RegExp(r'/$'), '')}/api/v1/voice/sessions/$sessionId/message');
    final resp = await http.post(
      uri,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer $sessionToken',
      },
      body: jsonEncode({'text': text}),
    );
    if (resp.statusCode >= 400) {
      throw Exception('Dialwise voice session error (${resp.statusCode})');
    }
    final decoded = jsonDecode(resp.body) as Map<String, dynamic>;
    return (decoded['reply'] ?? '') as String;
  }
}
