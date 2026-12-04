package com.r1nn.contextq.admin.dto;

/**
 * Optional body of {@code POST /api/v1/admin/index/ingest/{sourceKey}} (api-spec §5.2).
 *
 * @param acceptDrift allow a chunk-count drift beyond ±30% at the VALIDATING gate; null = false
 */
public record IngestStartRequest(Boolean acceptDrift) {

  public boolean acceptDriftOrDefault() {
    return Boolean.TRUE.equals(acceptDrift);
  }
}
