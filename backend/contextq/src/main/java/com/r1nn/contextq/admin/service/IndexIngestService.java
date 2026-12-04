package com.r1nn.contextq.admin.service;

import com.r1nn.contextq.common.error.BusinessException;
import com.r1nn.contextq.common.error.ErrorCode;
import com.r1nn.contextq.infra.aiserver.AiServerIngestClient;
import com.r1nn.contextq.infra.aiserver.AiServerUnavailableException;
import com.r1nn.contextq.infra.aiserver.UpstreamRejectedException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * Admin re-ingest trigger (api-spec §5.2, ADM-02). Not transactional: it only calls ai-server,
 * which creates the run and collects in the background (ADR-005 개정).
 */
@Service
public class IndexIngestService {

  private static final Logger log = LoggerFactory.getLogger(IndexIngestService.class);

  private final IngestProfile profile;
  private final AiServerIngestClient ingestClient;

  public IndexIngestService(IngestProfile profile, AiServerIngestClient ingestClient) {
    this.profile = profile;
    this.ingestClient = ingestClient;
  }

  /**
   * @return the ingest run id ai-server created
   * @throws BusinessException {@code FORBIDDEN_IN_PROFILE} outside local·staging (ai-server is not
   *     called), {@code SOURCE_NOT_FOUND}, {@code INGEST_IN_PROGRESS}, or {@code AI_UNAVAILABLE}
   */
  public long start(String sourceKey, boolean acceptDrift) {
    if (!profile.enabled()) {
      throw new BusinessException(ErrorCode.FORBIDDEN_IN_PROFILE);
    }
    long runId;
    try {
      runId = ingestClient.start(sourceKey, acceptDrift).runId();
    } catch (UpstreamRejectedException e) {
      throw new BusinessException(mapRejected(e));
    } catch (AiServerUnavailableException e) {
      log.warn("admin_ingest_unavailable sourceKey={}", sourceKey, e);
      throw new BusinessException(ErrorCode.AI_UNAVAILABLE);
    }
    log.info(
        "admin_ingest_started sourceKey={} runId={} acceptDrift={}", sourceKey, runId, acceptDrift);
    return runId;
  }

  private static ErrorCode mapRejected(UpstreamRejectedException e) {
    String code = e.getCode();
    if ("SOURCE_NOT_FOUND".equals(code)) {
      return ErrorCode.SOURCE_NOT_FOUND;
    }
    if ("INGEST_IN_PROGRESS".equals(code)) {
      return ErrorCode.INGEST_IN_PROGRESS;
    }
    // a route that is not registered (ingest disabled there), a 400 or a 5xx: ai-server cannot run
    // it
    log.warn("admin_ingest_rejected status={} code={}", e.getStatus(), code);
    return ErrorCode.AI_UNAVAILABLE;
  }
}
