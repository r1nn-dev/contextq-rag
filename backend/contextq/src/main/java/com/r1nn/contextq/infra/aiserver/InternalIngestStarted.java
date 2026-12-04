package com.r1nn.contextq.infra.aiserver;

/**
 * Body of ai-server {@code POST /internal/v1/pipeline/ingest} 202 (api-spec §6.4).
 *
 * @param runId the PENDING run ai-server created
 * @param status always {@code PENDING}
 */
public record InternalIngestStarted(long runId, String status) {}
