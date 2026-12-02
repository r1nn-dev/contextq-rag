package com.r1nn.contextq.global.config;

import org.apache.tomcat.util.buf.EncodedSolidusHandling;
import org.springframework.boot.tomcat.TomcatConnectorCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Lets an encoded {@code /} ({@code %2F}) reach the Spring Security firewall instead of being
 * rejected by Tomcat with its HTML error page, so the client gets the common JSON 400 (api-spec
 * §0.3). The firewall still rejects it; nothing decodes it into a path separator.
 */
@Configuration
public class TomcatConfig {

  @Bean
  TomcatConnectorCustomizer encodedSlashToFirewall() {
    return connector ->
        connector.setEncodedSolidusHandling(EncodedSolidusHandling.PASS_THROUGH.getValue());
  }
}
