package com.company.fashionpos.mpesa;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/payment-confirmation")
public class MpesaTillCallbackController {
  private final MpesaTillService till;
  private final MpesaProperties properties;
  private final MpesaEvents events;
  private final ObjectMapper json;
  private final MeterRegistry metrics;

  public MpesaTillCallbackController(MpesaTillService till, MpesaProperties properties,
      MpesaEvents events, ObjectMapper json, MeterRegistry metrics) {
    this.till = till;
    this.properties = properties;
    this.events = events;
    this.json = json;
    this.metrics = metrics;
  }

  @PostMapping(value = "/{token}", consumes = "application/json")
  public ResponseEntity<?> confirm(@PathVariable String token, HttpServletRequest request)
      throws java.io.IOException {
    if (!till.validToken(token)) return ResponseEntity.status(403).build();
    byte[] body = request.getInputStream().readNBytes(32769);
    if (body.length > 32768) return ResponseEntity.status(413).build();
    try {
      var payload = json.readTree(body);
      if (payload == null || !payload.isObject()) return ResponseEntity.badRequest().build();
      long started = System.nanoTime();
      boolean accepted;
      try { accepted = till.receive(payload); }
      finally { metrics.timer("mpesa.callback.processing", "flow", "till").record(System.nanoTime() - started, TimeUnit.NANOSECONDS); }
      metrics.counter("mpesa.callback.processed", "flow", "till", "outcome", accepted ? "accepted" : "conflict").increment();
      events.notifyTill(properties.organizationId(), till.configuredBranch());
      if (!accepted) return ResponseEntity.status(409).build();
      return ResponseEntity.ok(Map.of("ResultCode", 0, "ResultDesc", "Accepted"));
    } catch (com.fasterxml.jackson.core.JsonProcessingException | IllegalArgumentException invalid) {
      return ResponseEntity.badRequest().build();
    }
  }
}
