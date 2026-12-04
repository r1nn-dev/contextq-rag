package com.r1nn.contextq.infra.aiserver;

import com.r1nn.contextq.common.web.RequestIdFilter;
import com.r1nn.contextq.global.config.AiServerProperties;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.reactive.function.client.WebClientResponseException;

/**
 * Calls ai-server {@code POST /internal/v1/pipeline/ingest} (api-spec §6.4, ADR-005 개정). ai-server
 * creates the run; backend never writes the {@code ai} schema (policy §9.4). Blocking, outside any
 * DB transaction.
 */
@Component
public class AiServerIngestClient {

  private final WebClient webClient;
  private final AiServerProperties properties;

  public AiServerIngestClient(WebClient aiServerWebClient, AiServerProperties properties) {
    this.webClient = aiServerWebClient;
    this.properties = properties;
  }

  /**
   * @throws UpstreamRejectedException ai-server answered with an error (404, 409, …; a missing
   *     route when ingest is disabled there is a 404 without a code)
   * @throws AiServerUnavailableException connect failure, timeout or empty body
   */
  public InternalIngestStarted start(String sourceKey, boolean acceptDrift) {
    InternalIngestStarted body;
    try {
      body =
          webClient
              .post()
              .uri("/internal/v1/pipeline/ingest")
              .contentType(MediaType.APPLICATION_JSON)
              .accept(MediaType.APPLICATION_JSON)
              .header(RequestIdFilter.HEADER, RequestIdFilter.currentOrNew())
              .bodyValue(Map.of("sourceKey", sourceKey, "acceptDrift", acceptDrift))
              .retrieve()
              .bodyToMono(InternalIngestStarted.class)
              .block(properties.requestTimeout());
    } catch (WebClientResponseException e) {
      throw UpstreamRejectedException.from(e);
    } catch (RuntimeException e) {
      throw new AiServerUnavailableException("ai-server ingest call failed", e);
    }
    if (body == null) {
      throw new AiServerUnavailableException("ai-server ingest answer was empty", null);
    }
    return body;
  }
}
