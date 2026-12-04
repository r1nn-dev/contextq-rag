package com.r1nn.contextq.admin.dto;

/** {@code POST /api/v1/admin/index/ingest/{sourceKey}} 202 data (api-spec §5.2). */
public record IngestStartResponse(long ingestRunId) {}
