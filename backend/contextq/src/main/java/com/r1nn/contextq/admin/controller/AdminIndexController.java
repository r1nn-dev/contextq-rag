package com.r1nn.contextq.admin.controller;

import com.r1nn.contextq.admin.dto.IndexStatusResponse;
import com.r1nn.contextq.admin.dto.IngestStartRequest;
import com.r1nn.contextq.admin.dto.IngestStartResponse;
import com.r1nn.contextq.admin.service.IndexIngestService;
import com.r1nn.contextq.admin.service.IndexStatusService;
import com.r1nn.contextq.common.response.ApiResponse;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Admin index dashboard and re-ingest trigger (api-spec §5.1·§5.2). {@code /api/v1/admin/**}
 * requires {@code ROLE_ADMIN} (SecurityConfig): no token → 401, a user token → 403 {@code
 * FORBIDDEN}.
 */
@RestController
@RequestMapping("/api/v1/admin/index")
public class AdminIndexController {

  static final String INGEST_STARTED = "수집이 시작되었습니다. 인덱스 현황 API에서 진행 상태를 확인하세요.";

  private final IndexStatusService indexStatus;
  private final IndexIngestService indexIngest;

  public AdminIndexController(IndexStatusService indexStatus, IndexIngestService indexIngest) {
    this.indexStatus = indexStatus;
    this.indexIngest = indexIngest;
  }

  @GetMapping("/status")
  public ResponseEntity<ApiResponse<IndexStatusResponse>> status() {
    return ResponseEntity.ok(ApiResponse.ok(indexStatus.status()));
  }

  /** Starts collection in ai-server's background; progress shows in {@code status} recentRuns. */
  @PostMapping("/ingest/{sourceKey}")
  public ResponseEntity<ApiResponse<IngestStartResponse>> ingest(
      @PathVariable String sourceKey, @RequestBody(required = false) IngestStartRequest body) {
    boolean acceptDrift = body != null && body.acceptDriftOrDefault();
    long runId = indexIngest.start(sourceKey, acceptDrift);
    return ResponseEntity.status(HttpStatus.ACCEPTED)
        .body(ApiResponse.ok(INGEST_STARTED, new IngestStartResponse(runId)));
  }
}
