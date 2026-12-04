package com.r1nn.contextq.infra.aiserver;

import org.springframework.web.reactive.function.client.WebClientResponseException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

/**
 * ai-server answered an internal request with an error (HTTP status + {@code {code, message,
 * request_id, timestamp}}, api-spec §6.1·§6.4).
 */
public class UpstreamRejectedException extends RuntimeException {

  private static final ObjectMapper JSON = JsonMapper.builder().build();

  private final int status;
  private final String code;

  public UpstreamRejectedException(int status, String code, String message) {
    super(message);
    this.status = status;
    this.code = code;
  }

  public int getStatus() {
    return status;
  }

  /** ai-server error code, or {@code null} when the body had none. */
  public String getCode() {
    return code;
  }

  /** Reads the ai-server error body; a non-JSON body keeps {@code code} null (→ AI_UNAVAILABLE). */
  public static UpstreamRejectedException from(WebClientResponseException e) {
    String code = null;
    String message = e.getStatusText();
    try {
      JsonNode node = JSON.readTree(e.getResponseBodyAsString());
      if (node.hasNonNull("code")) {
        code = node.get("code").asString();
      }
      if (node.hasNonNull("message")) {
        message = node.get("message").asString();
      }
    } catch (RuntimeException ignored) {
      // non-JSON body (proxy page, empty 404): the caller maps a null code to AI_UNAVAILABLE
    }
    return new UpstreamRejectedException(e.getStatusCode().value(), code, message);
  }
}
