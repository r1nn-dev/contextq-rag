package com.r1nn.contextq.admin.service;

import org.springframework.core.env.Environment;
import org.springframework.core.env.Profiles;
import org.springframework.stereotype.Component;

/**
 * Whether this backend may start a re-ingest: local·staging only (policy §9.1 관리자 재수집 트리거, api-spec
 * §5.1 {@code ingestEnabled}·§5.2). prod and loadtest answer {@code FORBIDDEN_IN_PROFILE}.
 */
@Component
public class IngestProfile {

  private static final Profiles ALLOWED = Profiles.of("local", "staging");

  private final Environment environment;

  public IngestProfile(Environment environment) {
    this.environment = environment;
  }

  public boolean enabled() {
    return environment.acceptsProfiles(ALLOWED);
  }
}
