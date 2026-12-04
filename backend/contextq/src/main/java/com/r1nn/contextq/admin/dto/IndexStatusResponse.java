package com.r1nn.contextq.admin.dto;

import com.r1nn.contextq.infra.aiserver.InternalIndexStatus;
import java.util.List;

/**
 * {@code GET /api/v1/admin/index/status} body (api-spec §5.1).
 *
 * @param ingestEnabled backend profile is local·staging — the screen hides the re-ingest button
 *     otherwise (§5.2)
 * @param sources ai-server §6.6 sources as they are
 */
public record IndexStatusResponse(
    boolean ingestEnabled,
    List<InternalIndexStatus.SourceStatus> sources,
    UsageSummary usageSummary) {

  public static IndexStatusResponse of(
      boolean ingestEnabled, InternalIndexStatus index, UsageSummary usage) {
    return new IndexStatusResponse(ingestEnabled, index.sources(), usage);
  }
}
